import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { asDeliveryBlocker, classifyDeliveryFailure, deliveryFindingFingerprint } from './deliveryFailure.js';
import { runDeliveryPreflight } from './deliveryPreflight.js';
import { readHarnessCheckpoint, removeHarnessCheckpoint, writeHarnessCheckpoint } from './harnessCheckpointStore.js';

const fault = (code: string, message: string) => Object.assign(new Error(message), { code });

describe('delivery failure policy', () => {
  it('distinguishes fixable game failures from permission, network and provider outages', () => {
    expect(asDeliveryBlocker(new Error('角色权限逻辑写错了'))).toBeNull();
    expect(classifyDeliveryFailure(fault('EACCES', 'workspace denied'))).toMatchObject({ category: 'permission', recovery: 'unblock' });
    expect(classifyDeliveryFailure(fault('ETIMEDOUT', 'service unreachable'))).toMatchObject({ category: 'network', recovery: 'retry' });
    expect(asDeliveryBlocker(new Error('Provider returned HTTP 429'))?.failures[0]).toMatchObject({ category: 'service', recovery: 'retry' });
  });

  it('keeps independent findings stable across reorder and volatile metadata', () => {
    expect(deliveryFindingFingerprint(['WEB_BUILD: missing dist', 'PLAYTEST_EXPERIENCE: 自动试玩评分 12/100。没有反应']))
      .toBe(deliveryFindingFingerprint([' PLAYTEST_EXPERIENCE: 自动试玩评分 19/100。没有反应 ', 'WEB_BUILD: missing dist']));
    expect(deliveryFindingFingerprint(['WEB_BUILD: missing dist']))
      .not.toBe(deliveryFindingFingerprint(['WEB_BUILD: outdated dist']));
  });

  it('collects build executable, workspace permission and browser failures in one preflight', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xiu-preflight-'));
    try {
      await writeFile(join(root, 'package.json'), '{}');
      const noParent = join(root, 'does-not-exist');
      const checkBuildTool = vi.fn(async () => { throw fault('ENOENT', 'spawn npm ENOENT'); });
      const checkPlaytest = vi.fn(async () => { throw fault('EACCES', 'browser sandbox denied'); });
      await expect(runDeliveryPreflight({
        root, engine: 'web', signal: new AbortController().signal, checkBuildTool, checkPlaytest,
      })).rejects.toMatchObject({ failures: [
        { code: 'EXECUTABLE_MISSING', category: 'environment' },
        { code: 'ACCESS_DENIED', category: 'permission' },
      ] });
      await expect(runDeliveryPreflight({
        root: noParent, engine: 'godot', signal: new AbortController().signal, checkBuildTool, checkPlaytest,
      })).rejects.toMatchObject({ failures: [{ code: 'WORKSPACE_WRITE' }, { code: 'ACCESS_DENIED' }] });
      await writeFile(join(root, 'package.json'), '{invalid');
      await expect(runDeliveryPreflight({
        root, engine: 'web', signal: new AbortController().signal, checkBuildTool, checkPlaytest,
      })).rejects.toMatchObject({ failures: [{ code: 'INVALID_PACKAGE_MANIFEST' }, { code: 'ACCESS_DENIED' }] });
      expect(checkBuildTool).toHaveBeenCalledTimes(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('saves a versioned private checkpoint and reloads it after interruption', async () => {
    const root = await mkdtemp(join(tmpdir(), 'xiu-checkpoint-'));
    const turn = { threadId: 'writer', turnId: 'turn', status: 'completed', text: 'implementation' };
    const input = { projectId: 'project-1', prompt: 'Build a game' };
    try {
      await expect(readHarnessCheckpoint(root, input.projectId)).resolves.toBeNull();
      const saved = {
        version: 1 as const, input, completedWriter: {
          context: 'test-context', revision: 'a'.repeat(64),
          checkpoint: { planner: turn, implementation: turn, repairs: [], fingerprintAttempts: {}, categoryAttempts: {} },
        },
      };
      await writeHarnessCheckpoint(root, { version: 1, input });
      await writeHarnessCheckpoint(root, saved);
      await expect(readHarnessCheckpoint(root, input.projectId)).resolves.toEqual(saved);
      await removeHarnessCheckpoint(root, input.projectId);
      await expect(readHarnessCheckpoint(root, input.projectId)).resolves.toBeNull();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});