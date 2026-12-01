import { createHash } from 'node:crypto';

import type { StorySpec } from '../shared/storySpec.js';

/**
 * Canonical JSON: object keys are sorted so the same semantic spec always
 * produces the same hash, regardless of authoring order. Arrays keep their
 * order because node and option order is meaningful.
 */
export function canonicalStoryJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

/** Stable SHA-256 of a StorySpec, used by the runtime probe and the store. */
export function storySpecHash(spec: StorySpec): string {
  return createHash('sha256').update(canonicalStoryJson(spec), 'utf8').digest('hex');
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const item = record[key];
      if (item !== undefined) sorted[key] = canonicalize(item);
    }
    return sorted;
  }
  return value;
}
