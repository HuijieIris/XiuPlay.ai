import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RunProjectInput } from '../shared/contracts.js';
import type { GameHarnessCheckpoint, GameHarnessTurnSummary } from './gameHarness.js';

export interface HarnessCheckpointRecord {
  version: 1;
  input: RunProjectInput;
  completedWriter?: {
    context: string;
    revision: string;
    checkpoint: GameHarnessCheckpoint;
  };
}

const maxBytes = 800_000;

function pathFor(directory: string, id: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(id)) throw new Error('Invalid checkpoint project ID');
  return join(directory, `${id}.json`);
}

export async function readHarnessCheckpoint(directory: string, id: string): Promise<HarnessCheckpointRecord | null> {
  const file = pathFor(directory, id);
  const entry = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!entry) return null;
  if (!entry.isFile() || entry.size > maxBytes) throw new Error('Invalid Harness checkpoint file');
  const value = JSON.parse(await readFile(file, 'utf8')) as HarnessCheckpointRecord;
  if (value?.version !== 1 || value.input?.projectId !== id || typeof value.input.prompt !== 'string'
      || !value.input.prompt.trim() || value.input.prompt.length > 50_000) {
    throw new Error('Invalid Harness checkpoint request');
  }
  const saved = value.completedWriter;
  if (saved && (
    typeof saved.context !== 'string' || !/^[a-f\d]{64}$/u.test(saved.revision)
    || !validTurn(saved.checkpoint?.planner) || !validTurn(saved.checkpoint?.implementation)
    || !Array.isArray(saved.checkpoint.repairs) || saved.checkpoint.repairs.length > 3
    || !saved.checkpoint.repairs.every(validTurn)
    || !validAttempts(saved.checkpoint.fingerprintAttempts) || !validAttempts(saved.checkpoint.categoryAttempts)
  )) throw new Error('Invalid Harness writer checkpoint');
  return value;
}

function validTurn(turn: GameHarnessTurnSummary): boolean {
  return Boolean(turn && typeof turn.threadId === 'string' && typeof turn.turnId === 'string'
    && typeof turn.text === 'string' && turn.status === 'completed');
}

function validAttempts(value: unknown): boolean {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, count]) => /^[a-z\d]{1,64}$/u.test(key)
      && Number.isInteger(count) && count >= 0 && count <= 3));
}

export async function writeHarnessCheckpoint(directory: string, record: HarnessCheckpointRecord): Promise<void> {
  const file = pathFor(directory, record.input.projectId);
  const content = JSON.stringify(record, (_key, value) =>
    typeof value === 'string' ? value.slice(0, 50_000) : value);
  if (Buffer.byteLength(content) > maxBytes) throw new Error('Harness checkpoint exceeds size limit');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

export async function removeHarnessCheckpoint(directory: string, id: string): Promise<void> {
  await rm(pathFor(directory, id), { force: true });
}