import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  MAX_REVIEW_IMAGES,
  readLatestScreenshotCandidates,
  reviewScreenshots,
  selectReviewScreenshots,
  visualFindingsToHostMessages,
} from './visualReview.js';
import type { ChatCompletionRequest, ChatTransport } from './deepseekRuntime.js';

/** Smallest valid PNG header, so mime sniffing and size checks behave. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

class CaptureTransport implements ChatTransport {
  readonly requests: ChatCompletionRequest[] = [];
  #reply: string | (() => never);

  constructor(reply: string | (() => never)) {
    this.#reply = reply;
  }

  async complete(request: ChatCompletionRequest): Promise<{ choices: Array<{ message: { role: 'assistant'; content: string } }> }> {
    this.requests.push(request);
    if (typeof this.#reply === 'function') this.#reply();
    return { choices: [{ message: { role: 'assistant', content: this.#reply as string } }] };
  }
}

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'noobi-visual-'));
  await mkdir(join(root, 'artifacts', 'playtest', 'latest', 'screenshots'), { recursive: true });
  await writeFile(join(root, 'artifacts/playtest/latest/screenshots/01-start.png'), PNG_BYTES);
  await writeFile(join(root, 'artifacts/playtest/latest/screenshots/02-after.png'), PNG_BYTES);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function models(transport: ChatTransport, visionModel: string | null = 'deepseek-flash') {
  return { visionModel, transport, baseUrl: 'https://api.deepseek.com', apiKey: 'k' };
}

describe('screenshot selection', () => {
  it('orders captures before -> idle -> actions -> after, skipping duplicates', () => {
    const picked = selectReviewScreenshots({
      screenshots: {
        before: 'a.png',
        idle: 'a.png',
        after: 'd.png',
        action: ['b.png', 'c.png', 'd.png'],
      },
    });
    expect(picked.map((entry) => entry.relativePath)).toEqual(['a.png', 'b.png', 'c.png', 'd.png']);
  });

  it('caps how many captures are sent to the model', () => {
    const picked = selectReviewScreenshots({
      screenshots: { before: '1', idle: '2', after: '3', action: ['4', '5', '6', '7'] },
    });
    expect(picked).toHaveLength(MAX_REVIEW_IMAGES);
  });

  it('reads the capture list from the latest playtest report', async () => {
    await writeFile(
      join(root, 'artifacts/playtest/latest/report.json'),
      JSON.stringify({
        screenshots: {
          before: 'artifacts/playtest/latest/screenshots/01-start.png',
          idle: null,
          after: 'artifacts/playtest/latest/screenshots/02-after.png',
          action: [],
        },
      }),
    );
    const picked = await readLatestScreenshotCandidates(root);
    expect(picked).toHaveLength(2);
  });

  it('returns nothing when there is no report yet', async () => {
    expect(await readLatestScreenshotCandidates(root)).toEqual([]);
  });
});

describe('visual review', () => {
  it('sends each capture as an inline image part', async () => {
    const transport = new CaptureTransport('{"findings":[]}');
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [
        { relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' },
        { relativePath: 'artifacts/playtest/latest/screenshots/02-after.png' },
      ],
      gameSummary: 'demo',
      models: models(transport),
    });

    expect(result.ok).toBe(true);
    const user = transport.requests[0]!.messages[1]!;
    const parts = user.content as Array<{ type: string; image_url?: { url: string } }>;
    const images = parts.filter((part) => part.type === 'image_url');
    expect(images).toHaveLength(2);
    expect(images[0]?.image_url?.url.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('maps findings back to their screenshot', async () => {
    const transport = new CaptureTransport(JSON.stringify({
      findings: [
        { image: 1, kind: 'render', severity: 'blocker', detail: '画面只有纯色背景，没有渲染出任何角色。' },
      ],
    }));
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [
        { relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' },
        { relativePath: 'artifacts/playtest/latest/screenshots/02-after.png' },
      ],
      gameSummary: 'demo',
      models: models(transport),
    });

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      kind: 'render',
      severity: 'blocker',
      relativePath: 'artifacts/playtest/latest/screenshots/01-start.png',
    });
    expect(visualFindingsToHostMessages(result)[0]).toMatch(/^VISUAL_RENDER\(blocker\):/u);
  });

  it('parses JSON even when the model wraps it in prose or fences', async () => {
    const transport = new CaptureTransport(
      '分析如下：\n```json\n{"findings":[{"image":1,"kind":"layout","severity":"minor","detail":"HUD 遮住了棋盘下沿。"}]}\n```\n以上。',
    );
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [{ relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' }],
      gameSummary: 'demo',
      models: models(transport),
    });
    expect(result.findings[0]?.kind).toBe('layout');
  });

  it('skips the request entirely when the engine has no vision model', async () => {
    const transport = new CaptureTransport('{"findings":[]}');
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [{ relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' }],
      gameSummary: 'demo',
      models: models(transport, null),
    });
    expect(result.ok).toBe(false);
    expect(transport.requests).toHaveLength(0);
  });

  it('never throws when the provider fails', async () => {
    const transport = new CaptureTransport(() => { throw new Error('provider down'); });
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [{ relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' }],
      gameSummary: 'demo',
      models: models(transport),
    });
    expect(result.ok).toBe(false);
    expect(result.skipped).toMatch(/provider down/u);
    expect(visualFindingsToHostMessages(result)).toEqual([]);
  });

  it('ignores a capture path that escapes the project root', async () => {
    const transport = new CaptureTransport('{"findings":[]}');
    await reviewScreenshots({
      projectRoot: root,
      candidates: [{ relativePath: '../../etc/passwd' }],
      gameSummary: 'demo',
      models: models(transport),
    });
    // Nothing readable inside the workspace means no request at all.
    expect(transport.requests).toHaveLength(0);
  });

  it('reports an unparseable reply as skipped rather than clean', async () => {
    const transport = new CaptureTransport('I think it looks fine.');
    const result = await reviewScreenshots({
      projectRoot: root,
      candidates: [{ relativePath: 'artifacts/playtest/latest/screenshots/01-start.png' }],
      gameSummary: 'demo',
      models: models(transport),
    });
    expect(result.ok).toBe(false);
    expect(result.skipped).toBeTruthy();
  });
});
