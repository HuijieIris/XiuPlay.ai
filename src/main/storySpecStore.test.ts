import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import type { StorySpec } from '../shared/storySpec.js';
import { baseStorySpec } from '../shared/storySpecFixtures.js';
import { storySpecHash } from './storySpecHash.js';
import {
  readStorySpec,
  writeStorySpec,
  STORY_SPEC_RELATIVE_PATH,
} from './storySpecStore.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'noobi-story-store-'));
  roots.push(root);
  return root;
}

describe('storySpecStore', () => {
  it('writes and reads a validated spec with a stable hash', async () => {
    const root = await workspace();
    const spec = baseStorySpec();
    const written = await writeStorySpec(root, spec);
    expect(written.relativePath).toBe(STORY_SPEC_RELATIVE_PATH);
    expect(written.hash).toBe(storySpecHash(spec));

    const loaded = await readStorySpec(root);
    expect(loaded.hash).toBe(written.hash);
    expect(loaded.spec).toEqual(written.spec);

    const raw = await readFile(join(root, STORY_SPEC_RELATIVE_PATH), 'utf8');
    expect(raw).toContain('"schemaVersion": 1');
    expect(raw.endsWith('\n')).toBe(true);
  });

  it('rejects an invalid spec without writing a file', async () => {
    const root = await workspace();
    await expect(writeStorySpec(root, { ...baseStorySpec(), start: 'missing' }))
      .rejects.toThrow(/invalid/i);
    await expect(readStorySpec(root)).rejects.toThrow(/not found/i);
  });

  it('rejects malformed JSON and oversized files when reading', async () => {
    const root = await workspace();
    await mkdir(join(root, '.noobi'));
    await writeFile(join(root, STORY_SPEC_RELATIVE_PATH), '{not json');
    await expect(readStorySpec(root)).rejects.toThrow(/not valid JSON/i);

    await writeFile(join(root, STORY_SPEC_RELATIVE_PATH), 'x'.repeat(300 * 1024));
    await expect(readStorySpec(root)).rejects.toThrow(/size limit/i);
  });

  it('refuses a symlinked spec file', async () => {
    const root = await workspace();
    const outside = await workspace();
    await mkdir(join(root, '.noobi'));
    const target = join(outside, 'story.json');
    await writeFile(target, JSON.stringify(baseStorySpec()));
    await symlink(target, join(root, STORY_SPEC_RELATIVE_PATH));
    await expect(readStorySpec(root)).rejects.toThrow(/symbolic link/i);
  });

  it('refuses a symlinked .noobi directory', async () => {
    const root = await workspace();
    const outside = await workspace();
    await symlink(outside, join(root, '.noobi'));
    await expect(writeStorySpec(root, baseStorySpec())).rejects.toThrow(/symbolic link/i);
  });

  it('hashes the same spec identically regardless of key order', async () => {
    const spec = baseStorySpec();
    const reordered: StorySpec = {
      endings: spec.endings,
      nodes: spec.nodes,
      clues: spec.clues,
      variables: spec.variables,
      scenes: spec.scenes,
      cast: spec.cast,
      presentation: spec.presentation,
      meta: spec.meta,
      start: spec.start,
      schemaVersion: spec.schemaVersion,
    };
    expect(storySpecHash(reordered)).toBe(storySpecHash(spec));
  });
});
