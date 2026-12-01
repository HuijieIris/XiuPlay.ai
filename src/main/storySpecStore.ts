import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import {
  STORY_SPEC_LIMITS,
  validateStorySpec,
  type StorySpec,
  type StorySpecIssue,
} from '../shared/storySpec.js';
import { storySpecHash } from './storySpecHash.js';

/**
 * `.noobi/story.json` is host-owned. The agent may read it through the normal
 * workspace tools, but only the host writes it, so the spec that the runtime
 * probe reports can always be traced back to a validated document.
 */

export const STORY_SPEC_DIRECTORY = '.noobi';
export const STORY_SPEC_FILENAME = 'story.json';
export const STORY_SPEC_RELATIVE_PATH = `${STORY_SPEC_DIRECTORY}/${STORY_SPEC_FILENAME}`;

export interface StoredStorySpec {
  spec: StorySpec;
  hash: string;
  relativePath: string;
  absolutePath: string;
}

export async function readStorySpec(projectRoot: string): Promise<StoredStorySpec> {
  const root = await resolveProjectRoot(projectRoot);
  const absolutePath = join(root, STORY_SPEC_DIRECTORY, STORY_SPEC_FILENAME);
  const entry = await lstat(absolutePath).catch(() => null);
  if (!entry) throw new Error(`StorySpec not found: ${STORY_SPEC_RELATIVE_PATH}`);
  if (entry.isSymbolicLink()) throw new Error('StorySpec must not be a symbolic link');
  if (!entry.isFile()) throw new Error('StorySpec must be a regular file');
  const maxBytes = STORY_SPEC_LIMITS.maxSpecBytes * 2;
  if (entry.size > maxBytes) {
    throw new Error(`StorySpec exceeds the size limit (${entry.size} > ${maxBytes} bytes)`);
  }
  const text = await readFile(absolutePath, 'utf8');
  const parsed = parseJson(text);
  const validation = validateStorySpec(parsed);
  if (!validation.ok || !validation.spec) {
    throw new Error(`StorySpec is invalid: ${formatIssues(validation.issues)}`);
  }
  return {
    spec: validation.spec,
    hash: storySpecHash(validation.spec),
    relativePath: STORY_SPEC_RELATIVE_PATH,
    absolutePath,
  };
}

export async function writeStorySpec(
  projectRoot: string,
  spec: StorySpec,
): Promise<StoredStorySpec> {
  const root = await resolveProjectRoot(projectRoot);
  const validation = validateStorySpec(spec);
  if (!validation.ok || !validation.spec) {
    throw new Error(`StorySpec is invalid: ${formatIssues(validation.issues)}`);
  }
  const normalized = validation.spec;
  const directory = await ensureSpecDirectory(root);
  const absolutePath = join(directory, STORY_SPEC_FILENAME);
  const existing = await lstat(absolutePath).catch(() => null);
  if (existing?.isSymbolicLink()) throw new Error('StorySpec must not be a symbolic link');

  const content = `${JSON.stringify(normalized, null, 2)}\n`;
  if (Buffer.byteLength(content, 'utf8') > STORY_SPEC_LIMITS.maxSpecBytes) {
    throw new Error('StorySpec exceeds the size limit');
  }
  const temporaryPath = join(directory, `.${STORY_SPEC_FILENAME}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx', mode: 0o644 });
    await rename(temporaryPath, absolutePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
  return {
    spec: normalized,
    hash: storySpecHash(normalized),
    relativePath: STORY_SPEC_RELATIVE_PATH,
    absolutePath,
  };
}

async function resolveProjectRoot(projectRoot: string): Promise<string> {
  if (typeof projectRoot !== 'string' || projectRoot.trim().length === 0) {
    throw new Error('Project root is required');
  }
  const absolute = resolve(projectRoot);
  if (!isAbsolute(absolute)) throw new Error('Project root must be an absolute path');
  const info = await stat(absolute).catch(() => null);
  if (!info?.isDirectory()) throw new Error('Project root must be an existing directory');
  const canonical = await realpath(absolute);
  return canonical;
}

async function ensureSpecDirectory(root: string): Promise<string> {
  const directory = join(root, STORY_SPEC_DIRECTORY);
  const relativePath = relative(root, directory);
  if (relativePath.startsWith('..') || relativePath.includes(`..${sep}`)) {
    throw new Error('StorySpec directory escapes the project root');
  }
  const existing = await lstat(directory).catch(() => null);
  if (existing) {
    if (existing.isSymbolicLink()) throw new Error('.noobi must not be a symbolic link');
    if (!existing.isDirectory()) throw new Error('.noobi must be a directory');
    return directory;
  }
  try {
    await mkdir(directory, { mode: 0o755 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EEXIST') throw error;
  }
  const created = await lstat(directory);
  if (created.isSymbolicLink() || !created.isDirectory()) {
    throw new Error('.noobi must be a real directory');
  }
  return directory;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`StorySpec is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function formatIssues(issues: readonly StorySpecIssue[]): string {
  if (issues.length === 0) return 'unknown validation error';
  return issues
    .slice(0, 8)
    .map((issue) => `${issue.code} at ${issue.path}: ${issue.message}`)
    .join('; ');
}
