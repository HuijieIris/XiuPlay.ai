/**
 * End-to-end: one prompt -> a playable game, through the real Qwen route.
 *
 * This is the check the README cannot claim yet: it drives the actual harness
 * with the actual provider, shim and image service, then inspects the produced
 * project. It needs a live DashScope key and costs real tokens.
 *
 *   DASHSCOPE_API_KEY=sk-... npx tsx scripts/e2e-qwen-game.ts
 */
import { mkdtemp, readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';

import { AssetStore } from '../src/main/assetStore.js';
import { AssetPlanStore } from '../src/main/assetPlanStore.js';
import { CodexAppServer } from '../src/main/codexAppServer.js';
import { GameHarness } from '../src/main/gameHarness.js';
import { MediaGenerationService } from '../src/main/mediaGenerationService.js';
import { MediaProviderStore } from '../src/main/mediaProviderStore.js';
import { MediaToolBroker, MEDIA_DYNAMIC_TOOLS } from '../src/main/mediaToolBroker.js';
import { startQwenResponsesShim } from '../src/main/qwenResponsesShim.js';
import { createWorkspaceTemplate } from '../src/main/workspaceTemplate.js';
import { verifyWebProductionBuild } from '../src/main/webProductionBuild.js';

const KEY = process.env.DASHSCOPE_API_KEY?.trim();
if (!KEY) {
  process.stderr.write('DASHSCOPE_API_KEY is required\n');
  process.exit(2);
}

const PROMPT = process.argv[2]
  ?? '做一个单文件网页小游戏：方块在底部左右移动，接住下落的小球得分，漏掉三个就结束。用方向键操作。';

const root = await mkdtemp(join(tmpdir(), 'xiuplay-e2e-'));
const codexHome = await mkdtemp(join(tmpdir(), 'xiuplay-e2e-home-'));
const userData = join(homedir(), 'Library/Application Support/Noobi.ai');
const started = Date.now();
const log = (line: string): void => {
  process.stdout.write(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${line}\n`);
};

// --- Workspace -------------------------------------------------------------
await createWorkspaceTemplate(root, {
  name: 'e2e-game',
  idea: PROMPT,
  engine: 'web',
  targetFrameRate: 60,
});

// --- Media service (same wiring Main uses) ---------------------------------
const cipher = {
  isAvailable: () => true,
  seal: (value: string) => `plain:${value}`,
  open: (value: string) => value.replace(/^plain:/u, ''),
};
const mediaStore = new MediaProviderStore(join(root, '.media.json'), cipher);
await mediaStore.init();
const imageProvider = await mediaStore.upsert({
  presetId: 'dashscope-image',
  displayName: 'Qwen-Image',
  endpoint: 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text2image/image-synthesis',
  model: 'wanx2.1-t2i-turbo',
  apiKey: KEY,
  enabled: true,
  setActive: true,
});
await mediaStore.setActive('image', imageProvider.id);

const assetStore = new AssetStore();
const assetPlans = new AssetPlanStore(join(root, '.plans.json'));
await assetPlans.init();
const generation = new MediaGenerationService({ providerStore: mediaStore, assetStore });
const broker = new MediaToolBroker({
  server: { respondToServerRequest() {}, on() {}, removeListener() {} },
  assetStore,
  assetPlanStore: assetPlans,
  generationService: generation,
  resolveProject: async () => ({ id: 'e2e', root }),
});

// --- Runtime ---------------------------------------------------------------
const shim = await startQwenResponsesShim({
  upstream: 'https://dashscope.aliyuncs.com',
  debug: process.env.SHIM_DEBUG === '1',
});
log(`shim listening on ${shim.baseUrl}`);

const runtime = new CodexAppServer({
  codexHome,
  provider: {
    id: 'qwen',
    name: 'Qwen via DashScope',
    baseUrl: `${shim.baseUrl}/compatible-mode/v1`,
    envKey: 'DASHSCOPE_API_KEY',
    apiKey: KEY,
    model: 'qwen-plus',
    wireApi: 'responses',
  },
});

runtime.on('serverRequest', (request) => {
  const method = (request as { method: string }).method;
  const id = (request as { id: string | number }).id;
  if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
    runtime.respondToServerRequest(id, { decision: 'accept' });
    return;
  }
  if (method === 'item/permissions/requestApproval') {
    runtime.respondToServerRequest(id, { scope: 'turn', permissions: {} });
    return;
  }
  if (method === 'item/tool/requestUserInput') {
    runtime.respondToServerRequest(id, { answers: {} });
    return;
  }
  if (method === 'item/tool/call') {
    const params = (request as { params?: Record<string, unknown> }).params ?? {};
    void broker
      .executeInline(String(params.tool), (params.arguments ?? {}) as Record<string, unknown>, {
        cwd: root,
        threadId: String(params.threadId ?? ''),
        turnId: String(params.turnId ?? ''),
      })
      .then((result) => runtime.respondToServerRequest(id, {
        contentItems: [{ type: 'inputText', text: result.content }],
      }));
    return;
  }
  runtime.respondToServerRequest(id, { action: 'decline', content: null });
});

const status = await runtime.start();
log(`runtime ${status.state}, model ${status.models[0]?.model ?? '(none)'}`);

// --- Run -------------------------------------------------------------------
const harness = new GameHarness(runtime);
const events: string[] = [];
harness.on('state', (event: { state: string; phase: string | null }) => {
  const value = `${event.state}:${event.phase ?? 'terminal'}`;
  if (events.at(-1) !== value) {
    events.push(value);
    log(`state ${value}`);
  }
});
harness.on('event', (event: { kind: string; title: string }) => {
  if (event.kind === 'error') log(`!! ${event.title}`);
});

let result: Awaited<ReturnType<typeof harness.run>> | null = null;
try {
  result = await harness.run({
    projectId: 'e2e',
    cwd: root,
    prompt: PROMPT,
    model: 'qwen-plus',
    effort: 'high',
    imageGenerationRoute: 'configured-api',
    imageGenerationRequirement: { state: 'fresh-generation-required' },
    targetFrameRate: 60,
    dynamicTools: MEDIA_DYNAMIC_TOOLS,
  });
  log(`harness finished: ${result.verdict ?? result.state ?? JSON.stringify(result).slice(0, 80)}`);
} catch (error) {
  log(`harness threw: ${error instanceof Error ? error.message : String(error)}`);
}

// --- Inspect ---------------------------------------------------------------
const files = await readdir(root).catch(() => []);
log(`workspace files: ${files.join(', ')}`);
const entry = join(root, 'index.html');
const entryStat = await stat(entry).catch(() => null);
log(`index.html: ${entryStat ? `${entryStat.size} bytes` : 'MISSING'}`);

const images = await readdir(join(root, 'public/assets/images')).catch(() => []);
log(`generated images: ${images.length}${images[0] ? ` (${images[0]})` : ''}`);

const build = await verifyWebProductionBuild(root).catch((error: Error) => ({ ok: false, detail: error.message }));
log(`production build: ${build.ok ? 'ok' : `FAILED ${(build as { detail?: string }).detail ?? ''}`}`);

if (entryStat) {
  const html = await readFile(entry, 'utf8');
  log(`index.html references canvas: ${/canvas/i.test(html)}`);
}

await runtime.stop();
await shim.close();
await mediaStore.dispose?.().catch?.(() => undefined);
log('done');
process.exit(0);
