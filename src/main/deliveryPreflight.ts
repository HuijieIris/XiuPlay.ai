import { randomUUID } from 'node:crypto';
import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { classifyDeliveryFailure, DeliveryBlockedError, type DeliveryFailure } from './deliveryFailure.js';

export interface DeliveryPreflightOptions {
  root: string;
  engine: 'web' | 'godot';
  checkBuildTool: (tool: string, signal: AbortSignal) => Promise<void>;
  checkPlaytest: (signal: AbortSignal) => Promise<void>;
  signal: AbortSignal;
}

export async function runDeliveryPreflight(options: DeliveryPreflightOptions): Promise<void> {
  options.signal.throwIfAborted();
  const checks = [
    probeWorkspace(options.root),
    options.engine === 'web' ? probeWebToolchain(options) : Promise.resolve(),
    options.checkPlaytest(options.signal),
  ];
  const results = await Promise.allSettled(checks);
  options.signal.throwIfAborted();
  const failureCodes = ['WORKSPACE_WRITE', 'WEB_TOOLCHAIN', 'PLAYTEST_BROWSER'] as const;
  const failures: DeliveryFailure[] = [];
  results.forEach((result, index) => {
    if (result.status !== 'rejected') return;
    if (result.reason instanceof DeliveryBlockedError) {
      failures.push(...result.reason.failures);
      return;
    }
    const failure = classifyDeliveryFailure(result.reason, 'environment');
    failures.push({
      ...failure,
      code: failure.recovery === 'repair' ? failureCodes[index]! : failure.code,
      recovery: failure.recovery === 'repair' ? 'unblock' : failure.recovery,
    });
  });
  if (failures.length) throw new DeliveryBlockedError(failures);
}

async function probeWorkspace(root: string): Promise<void> {
  const probe = join(root, `.noobi-preflight-${randomUUID()}.tmp`);
  await writeFile(probe, '', { flag: 'wx', mode: 0o600 });
  await rm(probe);
}

async function probeWebToolchain(options: DeliveryPreflightOptions): Promise<void> {
  const manifestPath = join(options.root, 'package.json');
  const entry = await lstat(manifestPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!entry) return; // Plain static HTML requires no package manager.
  const invalid = () => new DeliveryBlockedError([{
    code: 'INVALID_PACKAGE_MANIFEST', category: 'config', recovery: 'unblock',
    message: 'package.json 必须是有效的普通 JSON 对象，修复后可继续制作。',
  }]);
  if (!entry.isFile() || entry.size > 512 * 1024) throw invalid();
  const text = await readFile(manifestPath, 'utf8');
  let manifest: { packageManager?: unknown };
  try {
    const input: unknown = JSON.parse(text);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
    manifest = input;
  } catch {
    throw invalid();
  }
  const tool = typeof manifest.packageManager === 'string' ? manifest.packageManager.split('@')[0] : 'npm';
  if (!tool || !['npm', 'pnpm', 'yarn', 'bun'].includes(tool)) {
    throw new DeliveryBlockedError([{
      code: 'UNSUPPORTED_PACKAGE_MANAGER', category: 'config', recovery: 'unblock',
      message: 'package.json 的 packageManager 必须是 npm、pnpm、yarn 或 bun。',
    }]);
  }
  await options.checkBuildTool(tool, options.signal);
}