import { readFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

import type { ChatContentPart, ChatMessage, ChatTransport } from './deepseekRuntime.js';

/**
 * Screenshot review: let a vision model actually look at the playtest captures.
 *
 * Everything else in the delivery gate is deterministic — file presence, asset
 * references, console errors. None of it can tell whether the frame is blank,
 * the sprite sheet is torn, or the HUD covers the play area. A vision-capable
 * chat model can, so this module turns the host's screenshots into a bounded
 * list of concrete findings the Reviewer is required to act on.
 *
 * It runs as one stateless request per review. Screenshots are deliberately not
 * appended to the thread: a 700 KB PNG per step would bloat every later turn.
 */

export const MAX_REVIEW_IMAGES = 4;
/** Per-image cap. Larger captures are skipped rather than truncated. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_FINDINGS = 12;
const MAX_FINDING_LENGTH = 400;

/** The subset of the agent runtime this module needs. */
export interface VisualReviewRuntime {
  readonly supportsImages: boolean;
}

export interface VisualReviewModels {
  /** Vision model id, or null when the engine has none. */
  visionModel: string | null;
  /** Transport for the same provider. */
  transport: ChatTransport;
  baseUrl: string;
  apiKey: string;
}

export interface ScreenshotCandidate {
  /** Project-relative path of the capture. */
  relativePath: string;
}

export interface VisualReviewFinding {
  kind: 'render' | 'layout' | 'asset' | 'legibility' | 'content';
  severity: 'blocker' | 'major' | 'minor';
  /** Project-relative screenshot the finding describes. */
  relativePath: string;
  detail: string;
}

export interface VisualReviewResult {
  /** True when the review ran and produced a trustworthy answer. */
  ok: boolean;
  findings: VisualReviewFinding[];
  /** Why the review could not run; present only when `ok` is false. */
  skipped: string | null;
}

/**
 * Findings the Reviewer must treat as authoritative, in the same shape the
 * harness already consumes for deterministic host failures.
 */
export function visualFindingsToHostMessages(result: VisualReviewResult): string[] {
  if (!result.ok) return [];
  return result.findings.map((finding) => {
    const label = finding.kind.toUpperCase();
    return `VISUAL_${label}(${finding.severity}): ${finding.relativePath} — ${finding.detail}`;
  });
}

const REVIEW_INSTRUCTIONS = `You are a screenshot quality gate for a browser or Godot game.
Look at each provided capture and report only defects that are visible in the pixels.
Report a defect when you actually see: a blank or single-colour frame, a missing or broken sprite or texture, a
placeholder or checkerboard image, text that is clipped or unreadable, HUD elements overlapping the play area, a
collapsed layout, or content that clearly does not belong to the described game.
Do not speculate about code, controls, or performance: you cannot see them.
Do not report stylistic preferences, art-direction opinions, or "could be better" suggestions.
If a capture looks correct, report nothing for it.

Reply with exactly one JSON object and no prose:
{"findings":[{"image":1,"kind":"render|layout|asset|legibility|content","severity":"blocker|major|minor","detail":"one concrete sentence naming what is wrong and where"}]}
"image" is the 1-based index of the capture the finding describes.
Return {"findings":[]} when every capture looks correct.`;

/**
 * Ask a vision model to inspect the given screenshots.
 *
 * Never throws: a provider failure degrades to `ok: false` with a reason, so a
 * missing vision model cannot fail an otherwise valid delivery.
 */
export async function reviewScreenshots(input: {
  projectRoot: string;
  candidates: readonly ScreenshotCandidate[];
  gameSummary: string;
  models: VisualReviewModels;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<VisualReviewResult> {
  const { models } = input;
  if (!models.visionModel) {
    return { ok: false, skipped: '当前引擎没有可用的视觉模型', findings: [] };
  }

  const loaded: Array<{ relativePath: string; dataUrl: string }> = [];
  for (const candidate of input.candidates.slice(0, MAX_REVIEW_IMAGES)) {
    const absolute = resolve(input.projectRoot, candidate.relativePath);
    // Only ever read inside the project; a manifest path must not escape it.
    if (!isInside(input.projectRoot, absolute)) continue;
    const bytes = await readFile(absolute).catch(() => null);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) continue;
    loaded.push({
      relativePath: candidate.relativePath,
      dataUrl: `data:${detectImageMime(bytes)};base64,${bytes.toString('base64')}`,
    });
  }
  if (loaded.length === 0) {
    return { ok: false, skipped: '没有可审查的截图', findings: [] };
  }

  const parts: ChatContentPart[] = [{
    type: 'text',
    text: [
      `Game: ${clip(input.gameSummary, 1_200)}`,
      `Captures: ${loaded.length}. Each is labelled with its 1-based index and project-relative path.`,
      ...loaded.map((entry, index) => `image ${index + 1}: ${entry.relativePath}`),
    ].join('\n'),
  }];
  for (const entry of loaded) {
    parts.push({ type: 'image_url', image_url: { url: entry.dataUrl } });
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: REVIEW_INSTRUCTIONS },
    { role: 'user', content: parts },
  ];

  const controller = new AbortController();
  const detach = linkAbort(input.signal, controller);
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 90_000);
  timer.unref?.();

  try {
    const response = await models.transport.complete(
      {
        model: models.visionModel,
        messages,
        temperature: 0,
        // Reasoning models spend most of a small budget on hidden tokens and
        // return empty text, so the ceiling has to cover both phases.
        max_tokens: 2_500,
      },
      controller.signal,
    );
    const raw = response.choices[0]?.message.content;
    const text = typeof raw === 'string' ? raw : '';
    const parsed = parseFindings(text, loaded);
    if (!parsed) {
      return { ok: false, skipped: '视觉模型返回了无法解析的结果', findings: [] };
    }
    return { ok: true, skipped: null, findings: parsed };
  } catch (error) {
    return {
      ok: false,
      skipped: `视觉审查失败：${error instanceof Error ? error.message : String(error)}`.slice(0, 300),
      findings: [],
    };
  } finally {
    clearTimeout(timer);
    detach();
  }
}

function parseFindings(
  text: string,
  loaded: readonly { relativePath: string }[],
): VisualReviewFinding[] | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = asRecord(parsed)?.findings;
  if (!Array.isArray(list)) return null;

  const findings: VisualReviewFinding[] = [];
  for (const entry of list) {
    const record = asRecord(entry);
    if (!record) continue;
    const index = typeof record.image === 'number' ? record.image - 1 : -1;
    const target = loaded[index];
    if (!target) continue;
    const detail = typeof record.detail === 'string' ? record.detail.trim() : '';
    if (!detail) continue;
    findings.push({
      kind: asEnum(record.kind, ['render', 'layout', 'asset', 'legibility', 'content'], 'render'),
      severity: asEnum(record.severity, ['blocker', 'major', 'minor'], 'major'),
      relativePath: target.relativePath,
      detail: clip(detail, MAX_FINDING_LENGTH),
    });
    if (findings.length >= MAX_FINDINGS) break;
  }
  return findings;
}

/**
 * Pick the captures worth reviewing.
 *
 * Playtest reports name the same frames the host already validated, so the
 * "before / after the primary action" pair plus any action captures give the
 * model the states a player actually sees. Duplicates collapse by path.
 */
export function selectReviewScreenshots(input: {
  screenshots: {
    before: string | null;
    idle: string | null;
    after: string | null;
    action: string[];
  };
}): ScreenshotCandidate[] {
  const ordered = [
    input.screenshots.before,
    input.screenshots.idle,
    ...input.screenshots.action,
    input.screenshots.after,
  ].filter((value): value is string => typeof value === 'string' && value.length > 0);

  const seen = new Set<string>();
  const result: ScreenshotCandidate[] = [];
  for (const relativePath of ordered) {
    if (seen.has(relativePath)) continue;
    seen.add(relativePath);
    result.push({ relativePath });
    if (result.length >= MAX_REVIEW_IMAGES) break;
  }
  return result;
}

/** Load the latest playtest report's capture list, when one exists. */
export async function readLatestScreenshotCandidates(
  projectRoot: string,
): Promise<ScreenshotCandidate[]> {
  const reportPath = join(projectRoot, 'artifacts', 'playtest', 'latest', 'report.json');
  let raw: string;
  try {
    raw = await readFile(reportPath, 'utf8');
  } catch {
    return [];
  }
  let report: unknown;
  try {
    report = JSON.parse(raw);
  } catch {
    return [];
  }
  const shots = asRecord(asRecord(report)?.screenshots);
  if (!shots) return [];
  const action = Array.isArray(shots.action)
    ? shots.action.filter((value): value is string => typeof value === 'string')
    : [];
  return selectReviewScreenshots({
    screenshots: {
      before: typeof shots.before === 'string' ? shots.before : null,
      idle: typeof shots.idle === 'string' ? shots.idle : null,
      after: typeof shots.after === 'string' ? shots.after : null,
      action,
    },
  });
}

function detectImageMime(bytes: Buffer): string {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF') return 'image/webp';
  return 'image/png';
}

function isInside(root: string, candidate: string): boolean {
  const base = resolve(root);
  const target = resolve(candidate);
  if (target === base) return false;
  const rel = relative(base, target);
  return Boolean(rel) && !rel.startsWith('..') && !rel.startsWith(`..${sep}`) && !rel.startsWith(sep);
}

function linkAbort(signal: AbortSignal | undefined, controller: AbortController): () => void {
  if (!signal) return () => undefined;
  if (signal.aborted) {
    controller.abort();
    return () => undefined;
  }
  const onAbort = (): void => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function clip(value: string, max: number): string {
  const flat = value.replace(/\s+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
