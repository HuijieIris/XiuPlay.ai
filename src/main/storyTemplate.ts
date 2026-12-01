import { createHash } from 'node:crypto';
import type { TargetFrameRate } from '../shared/contracts.js';
import { storyTemplateAssets, type StoryTemplateAsset } from './storyTemplateAssets.js';

/**
 * The Monogatari story template.
 *
 * ## Why this shape
 *
 * XiuPlay.ai's existing Web pipeline is "Vite project → `dist/` → strict
 * loopback PreviewServer". Monogatari is distributed three ways, and only one
 * of them composes with that pipeline without inventing a second build system:
 *
 * 1. `@monogatari/core/browser` — an IIFE that assigns `window.Monogatari`.
 *    Vite cannot bundle it as an ES module, and it must stay a classic script
 *    for the engine's custom-element registration order.
 * 2. `@monogatari/core` (`lib/monogatari.module.js`) — an ES module build.
 * 3. The upstream `dist/` scaffold — duplicated *inside* every generated game
 *    (8.6 MB of engine plus a second `package.json` with its own Electron and
 *    Bun scripts). That would fight the host's build and playtest contracts.
 *
 * This template takes route (1): the engine and its stylesheet are **copied**
 * from the installed `@monogatari/core` package into `public/engine/core/`, and
 * `index.html` loads them as classic `<script>`/`<link>` tags. Vite then copies
 * `public/` verbatim into `dist/`, so:
 *
 * - the engine bytes stay exactly what upstream published (no re-bundling),
 * - `dist/index.html` references them with root-relative URLs the strict
 *   PreviewServer already serves,
 * - `verifyWebProductionBuild` passes unchanged,
 * - the generated project has no engine dependency of its own: it runs from a
 *   plain static file server.
 *
 * Engine and artwork URLs are root-absolute (`/engine/core/...`, `/assets/...`).
 * That matches Vite's `public/` publishing rules and the host PreviewServer:
 * before `dist/` exists, `/engine/*` and `/assets/*` are read from `public/`.
 */

/** Starter identifier persisted in `.noobi/project.json`. */
export const STORY_TEMPLATE_STARTER = 'noobi-monogatari-story';

/** Engine version this template was written against. */
export const STORY_TEMPLATE_ENGINE = '@monogatari/core';

/** Files copied verbatim from the installed engine package. */
export const STORY_ENGINE_ASSETS = [
  {
    sourcePackagePath: 'dist/engine/core/monogatari.js',
    targetPath: 'public/engine/core/monogatari.js',
  },
  {
    sourcePackagePath: 'dist/engine/core/monogatari.css',
    targetPath: 'public/engine/core/monogatari.css',
  },
] as const;

const PACKAGE_NAME = '@monogatari/core';

export interface StoryTemplateProject {
  id: string;
  name: string;
  idea: string;
  createdAt: string;
  targetFrameRate: TargetFrameRate;
  /** Engine package version recorded in `.noobi/project.json` and README. */
  engineVersion: string;
}

export interface StoryTemplateFile {
  /** Project-relative path. */
  path: string;
  /** Text content, or raw bytes for binary assets. */
  content: string | Uint8Array;
}

/**
 * Builds the managed host-policy block appended to AGENTS.md and the project
 * skill.
 *
 * The workspace template owns the authoritative wording, so it is injected from
 * there rather than duplicated here. This keeps a freshly scaffolded story
 * project byte-identical to what `synchronizeWorkspaceHostPolicy` writes before
 * the next Harness run.
 */
export interface StoryTemplateRuntimePolicy {
  /** Full marker-delimited block, including the managed policy text. */
  block: string;
  /** Whether the target file starts with a `---` YAML front-matter fence. */
  preserveSkillFrontMatter: boolean;
}

export interface StoryTemplateBuildOptions {
  project: StoryTemplateProject;
  runtimePolicy(targetFrameRate: TargetFrameRate): StoryTemplateRuntimePolicy;
}

/**
 * Builds every file of the story-template workspace.
 *
 * `engineVersion` must be an exact published version; callers read it from the
 * installed package so a generated project always records what it shipped.
 */
export function createStoryTemplateFiles(options: StoryTemplateBuildOptions): StoryTemplateFile[] {
  const { project, runtimePolicy } = options;
  if (typeof project.id !== 'string' || project.id.trim().length === 0) {
    throw new Error('Story template requires a project id');
  }
  if (typeof project.engineVersion !== 'string' || !/^\d+\.\d+\.\d+/u.test(project.engineVersion)) {
    throw new Error('Story template requires an exact engine version');
  }

  const title = project.name.trim() || 'XiuPlay 悬疑剧情';
  const agentsPolicy = runtimePolicy(project.targetFrameRate);
  const skillPolicy = runtimePolicy(project.targetFrameRate);
  const assets = storyTemplateAssets();
  const files: StoryTemplateFile[] = [
    { path: 'index.html', content: storyIndexHtml(project, title) },
    { path: 'package.json', content: storyPackageJson(project, title) },
    { path: 'vite.config.js', content: STORY_VITE_CONFIG },
    { path: 'src/main.js', content: storyRuntimeJs(project, title) },
    { path: 'src/style.css', content: STORY_STYLE_CSS },
    { path: 'src/script.js', content: storyScriptJs() },
    { path: 'src/options.js', content: storyOptionsJs(project, title) },
    { path: 'src/characters.js', content: storyCharactersJs() },
    { path: 'src/scenes.js', content: storyScenesJs() },
    { path: 'README.md', content: storyReadme(project, title) },
    { path: 'GAME_DESIGN.md', content: storyDesignDoc(project, title) },
    {
      path: 'AGENTS.md',
      content: placePolicy(agentsPolicy, storyAgents(project, title)),
    },
    {
      path: '.codex/skills/noobi-game-builder/SKILL.md',
      content: placePolicy(skillPolicy, storySkill(project, title)),
    },
    { path: '.noobi/playtest.json', content: storyPlaytestSpec(project) },
    { path: '.noobi/project.json', content: storyProjectMetadata(project) },
    { path: '.gitignore', content: STORY_GITIGNORE },
    { path: 'public/assets/asset-pack.json', content: assetPackManifest(project, assets) },
  ];
  for (const asset of assets) {
    files.push({ path: asset.path, content: asset.data });
  }
  return files;
}

/**
 * Places the authoritative managed block where `placeManagedRuntimePolicy`
 * puts it: above the editable body, and below a YAML front-matter fence.
 */
function placePolicy(policy: StoryTemplateRuntimePolicy, body: string): string {
  if (policy.preserveSkillFrontMatter) {
    const frontMatter = /^(---\r?\n[\s\S]*?\r?\n---)(?:\r?\n|$)/u.exec(body);
    if (frontMatter?.[1]) {
      const rest = body.slice(frontMatter[0].length).replace(/^(?:\r?\n)+/u, '');
      return `${frontMatter[1]}\n\n${policy.block}${rest ? `\n\n${rest}` : '\n'}`;
    }
  }
  const rest = body.replace(/^(?:\r?\n)+/u, '');
  return `${policy.block}${rest ? `\n\n${rest}` : '\n'}`;
}

/** Asset manifest for the bundled demo artwork and music. */
function assetPackManifest(
  project: StoryTemplateProject,
  assets: readonly StoryTemplateAsset[],
): string {
  return `${JSON.stringify(
    {
      version: 1,
      projectId: project.id,
      updatedAt: project.createdAt,
      assets: assets.map((asset) => ({
        id: `story-${asset.subjectId}`,
        name: asset.subjectId,
        kind: asset.role === 'audio' ? 'audio' : 'image',
        source: 'procedural',
        relativePath: asset.path,
        mimeType: asset.contentType,
        size: asset.data.length,
        sha256: createHash('sha256').update(asset.data).digest('hex'),
        createdAt: project.createdAt,
        metadata: {
          role: asset.role,
          subjectId: asset.subjectId,
          origin: 'host-story-template',
        },
      })),
    },
    null,
    2,
  )}\n`;
}

function storyProjectMetadata(project: StoryTemplateProject): string {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      id: project.id,
      name: project.name,
      idea: project.idea,
      createdAt: project.createdAt,
      model: null,
      targetFrameRate: project.targetFrameRate,
      engine: 'web',
      starter: STORY_TEMPLATE_STARTER,
      storyEngine: {
        package: PACKAGE_NAME,
        version: project.engineVersion,
        integration: 'classic-script',
      },
    },
    null,
    2,
  )}\n`;
}

function storyIndexHtml(project: StoryTemplateProject, title: string): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no" />
    <meta name="color-scheme" content="dark" />
    <!--
      XiuPlay.ai's PreviewServer sends its own strict CSP header for every
      document, so the meta CSP that upstream Monogatari ships is deliberately
      omitted here: it cannot loosen the header, and 'unsafe-eval' already comes
      from the host policy the engine needs.
    -->
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/engine/core/monogatari.css" />
    <link rel="stylesheet" href="/src/style.css" />
  </head>
  <body>
    <noscript>
      <div class="middle text--center">
        <h2>需要启用 JavaScript</h2>
        <small>本作由 Monogatari 视觉小说引擎驱动，请在浏览器中启用 JavaScript。</small>
      </div>
    </noscript>

    <!--
      #app is the surface the host playtest already recognizes. The engine
      itself still mounts on #monogatari, matching the official component tree.
    -->
    <main id="app" data-game-root aria-label="${escapeHtml(title)}">
    <div id="monogatari" data-story-project="${escapeHtml(project.id)}">
      <visual-novel>
        <loading-screen></loading-screen>
        <main-screen>
          <main-menu></main-menu>
        </main-screen>
        <game-screen>
          <dialog-log></dialog-log>
          <text-box></text-box>
          <quick-menu></quick-menu>
        </game-screen>
        <gallery-screen></gallery-screen>
        <credits-screen></credits-screen>
        <load-screen></load-screen>
        <save-screen></save-screen>
        <settings-screen></settings-screen>
        <help-screen></help-screen>
      </visual-novel>
    </div>
    </main>

    <!--
      The engine stays a classic script: it assigns window.Monogatari and
      registers custom elements in a fixed order that bundling would break.
      Vite copies it from public/ into dist/ byte-for-byte. The story modules
      are ES modules imported by /src/main.js.
    -->
    <script src="/engine/core/monogatari.js"></script>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`;
}

function storyPackageJson(project: StoryTemplateProject, title: string): string {
  return `${JSON.stringify(
    {
      name: packageSlug(project.name),
      version: '0.1.0',
      private: true,
      type: 'module',
      description: title,
      scripts: {
        dev: 'vite --host 127.0.0.1',
        build: 'vite build',
        preview: 'vite preview --host 127.0.0.1',
      },
      devDependencies: {
        [PACKAGE_NAME]: project.engineVersion,
        vite: '^6.0.7',
      },
    },
    null,
    2,
  )}\n`;
}

/**
 * Vite config for the generated project.
 *
 * `publicDir` keeps Vite's default (`public/`), which is what copies the engine
 * and artwork into `dist/` byte-for-byte.
 */
const STORY_VITE_CONFIG = `import { defineConfig } from 'vite';

export default defineConfig({
  // Root-relative URLs keep Vite's dev server and the XiuPlay.ai PreviewServer
  // identical: both serve the project at '/'. Engine and artwork are copied from
  // public/ and referenced with root-relative paths in index.html.
  base: '/',
  server: { host: '127.0.0.1' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2020',
  },
});
`;

function storyRuntimeJs(project: StoryTemplateProject, title: string): string {
  return `/**
 * Monogatari bootstrap for "${title}".
 *
 * Generated by the XiuPlay.ai story template. Safe to edit: the engine reads
 * settings, characters, scenes and the script from the sibling modules.
 *
 * The engine is a classic script loaded before this module, so window.Monogatari
 * already exists. The sibling modules are imported here, in dependency order,
 * so Vite emits them into a single production bundle.
 */
import './options.js';
import './characters.js';
import './scenes.js';
import './script.js';

const { $_ready } = window.Monogatari;

// Surface a readable failure instead of a blank page if the engine is missing.
if (!window.Monogatari || !window.monogatari) {
  const root = document.getElementById('monogatari');
  if (root) {
    root.innerHTML = '<p style="padding:2rem;color:#f7d9a8">'
      + 'Monogatari 引擎未加载：请检查 public/engine/core/monogatari.js 是否存在，'
      + '并重新执行 npm run build。</p>';
  }
  throw new Error('Monogatari engine failed to load');
}

$_ready(() => {
  window.monogatari.init('#monogatari').then(() => {
    // R returns to the main menu. The engine has no default restart key, and
    // the host playtest contract requires one reversible restart control.
    window.monogatari.keyboardShortcut('r', () => {
      if (window.monogatari.global('playing')) {
        window.monogatari.run('end');
      }
    });
    // Development-only diagnostics. Production verification reads console
    // errors, so this stays quiet unless explicitly enabled.
    if (new URLSearchParams(window.location.search).get('debug') === '1') {
      window.monogatari.debug.level(5);
    }
    window.dispatchEvent(new CustomEvent('noobi:story:ready', {
      detail: { projectId: ${JSON.stringify(project.id)} },
    }));
  }).catch((error) => {
    console.error('Monogatari init failed', error);
  });
});
`;
}

function storyOptionsJs(project: StoryTemplateProject, title: string): string {
  return `/* global monogatari */

/**
 * Engine settings.
 *
 * Two deliberate deviations from the upstream defaults, both required by the
 * XiuPlay.ai delivery contract:
 *
 * - \`ServiceWorkers: false\` — a cached shell would let the strict production
 *   build silently serve stale bytes to the host playtest.
 * - \`Storage.Adapter: 'LocalStorage'\` — the default IndexedDB adapter is
 *   asynchronous and can be blocked in the hidden playtest window; the save and
 *   load screens must complete deterministically for automatic verification.
 */
monogatari.settings({
  Name: ${JSON.stringify(title)},
  Version: '0.1.0',
  Label: 'Start',
  Slots: 6,
  MultiLanguage: false,
  LanguageSelectionScreen: false,
  MainScreenMusic: 'suspense',
  SaveLabel: 'Save',
  AutoSaveLabel: 'AutoSave',
  ShowMainScreen: true,
  Preload: true,
  AutoSave: 0,
  ServiceWorkers: false,
  AspectRatio: '16:9',
  ForceAspectRatio: 'None',
  TypeAnimation: true,
  InstantText: true,
  NVLTypeAnimation: true,
  NarratorTypeAnimation: true,
  CenteredTypeAnimation: true,
  Orientation: 'landscape',
  Skip: 0,
  AssetsPath: {
    root: 'assets',
    characters: 'images',
    icons: 'images',
    images: 'images',
    music: 'audio',
    scenes: 'images',
    sounds: 'audio',
    ui: 'images',
    videos: '',
    voices: '',
    gallery: 'images',
  },
  SplashScreenLabel: '',
  Storage: {
    Adapter: 'LocalStorage',
    Store: 'GameData',
    Endpoint: '',
  },
  AllowRollback: true,
  ExperimentalFeatures: false,
  Screenshots: false,
});

monogatari.preferences({
  Language: '简体中文',
  Volume: { Music: 0.6, Voice: 1, Sound: 0.8, Video: 1 },
  Resolution: '960x540',
  TextSpeed: 28,
  AutoPlaySpeed: 5,
});
`;
}

function storyCharactersJs(): string {
  return `/* global monogatari */

/**
 * Three characters. Portrait files live under public/assets/images.
 * AssetsPath.characters is already "images", so these entries do not set
 * directory; doing so would request assets/images/images/<file>.
 */
monogatari.characters({
  l: {
    name: '林晚晴',
    color: '#7ea9d6',
    sprites: {
      normal: 'lin-wanqing.png',
      worried: 'lin-wanqing.png',
    },
  },
  s: {
    name: '沈牧',
    color: '#e2a860',
    sprites: {
      normal: 'shen-mu.png',
      cold: 'shen-mu.png',
    },
  },
  z: {
    name: '周叙白',
    color: '#96c4a0',
    sprites: {
      normal: 'zhou-xubai.png',
      nervous: 'zhou-xubai.png',
    },
  },
});
`;
}

function storyScenesJs(): string {
  return `/* global monogatari */

/** Two scenes plus the shipped ambient loop. */
monogatari.assets('scenes', {
  archive: 'archive-reading-room.png',
  lighthouse: 'lighthouse-night.png',
});

monogatari.assets('music', {
  suspense: 'suspense-theme.wav',
});

monogatari.assets('images', {
  dialogOverlay: 'dialog-overlay.png',
});

monogatari.assets('sounds', {});
monogatari.assets('voices', {});
monogatari.assets('videos', {});
monogatari.assets('gallery', {});
`;
}

/**
 * The demo script.
 *
 * Requirements mapped to labels:
 * - 3 characters: 林晚晴 `l`, 沈牧 `s`, 周叙白 `z`
 * - 2 scenes: `archive` and `lighthouse`
 * - branch A (信任沈牧), branch B (独自查证), and a shared terminal branch
 * - BGM starts in the opening label and continues across both scenes
 * - saving is reachable from the quick menu (engine-provided save screen)
 */
function storyScriptJs(): string {
  return `/* global monogatari, $_ */

/**
 * ===========================================================================
 * 剧情脚本 ·《灯塔关灯之前》
 * ---------------------------------------------------------------------------
 * 分支结构：
 *   Start ──> 档案室（林晚晴 / 沈牧）
 *      ├─ 选择「记录交给你」  ──> TrustShen  ──> 灯塔
 *      └─ 选择「我自己去查」  ──> DoubtShen  ──> 灯塔
 *   灯塔（周叙白登场，两个分支在此汇合）
 *      └─ 终局：<user_input> 的选择决定两句不同的收尾台词
 * ===========================================================================
 */

// 角色名解析：Monogatari 用正则把 <l> 这样的标记替换为 characters 中的名字。
// 脚本里只写代号，便于后续本地化与改名。

monogatari.script({
  Start: [
    'play music suspense with loop with volume 45',
    'show scene archive with fadeIn',
    { Function: { Apply: function () { this.storage({ player: { name: '访客' } }); return true; }, Revert: function () { this.storage({ player: { name: '' } }); } } },
    'show character l normal at center with fadeIn',
    'l 灯灭了四十分钟，档案室却没有一个人报警。',
    'l 你是今晚唯一进来的外人，{{player.name}}。所以我先问你一句：你为什么在这里？',
    'l 我等的人不是你。',
    'show character s normal at right with fadeIn',
    's 晚晴，你不该把他叫进来。',
    's 十九点最后一班渡船已经停航，灯塔的备用钥匙只有三把。我、你，还有周叙白。',
    'l 所以你承认钥匙在你手上。',
    's 我承认钥匙在我手上，不承认灯是我关的。',
    'hide character l with fadeOut',
    's 档案室的门禁记录显示，十九点十二分有人用值班卡刷开了地下室。',
    's 那张卡属于一个已经离职三年的人。',
    {
      Choice: {
        Dialog: 's 现在，你想先看记录，还是先去看灯塔？',
        A: { Text: '把记录交给我，我们一起查', Do: 'jump TrustShen' },
        B: { Text: '我自己去灯塔看现场', Do: 'jump DoubtShen' },
      },
    },
  ],

  TrustShen: [
    'show character l normal at center with fadeIn',
    'l 你选了他。那我把我知道的说清楚。',
    'l 三天前，沈牧在值班表上把周叙白的名字划掉了。',
    's 因为他的手在抖。连续两晚，他连消防记录都写不完。',
    's 我划掉他的名字，不是要他背锅，是怕他再把灯关一次。',
    'l 「再」？',
    's 上个月也灭过一次，十六分钟。那次没人上报。',
    'hide character l with fadeOut',
    's 走吧，灯塔的备用电源只剩四小时。',
    'jump Lighthouse',
  ],

  DoubtShen: [
    'show character s normal at right with fadeIn',
    's 一个人去？你连灯塔的门朝哪边都不清楚。',
    's 出去第二个路口左转，沿海堤走到底。别碰配电箱。',
    'hide character s with fadeOut',
    'show character l normal at center with fadeIn',
    'l 他提醒你别碰配电箱。',
    'l 这不是威胁，这是他知道那箱子会咬人。',
    'hide character l with fadeOut',
    'jump Lighthouse',
  ],

  Lighthouse: [
    'stop music suspense with fade 1',
    'show scene lighthouse with fadeIn',
    'play music suspense with loop with volume 30',
    'show character z nervous at center with fadeIn',
    'z 你来得正好。灯是我关的，但不是为了害人。',
    'z 十九点十二分，地下室的门是从里面被推开的。',
    'z 我关灯，是因为光会把海面照成一面镜子，而那艘船要的是黑暗。',
    'show character s normal at right with fadeIn',
    's 周叙白，你知道这句话在笔录里叫什么吗？叫自认。',
    'z 我知道。我也知道那张离职三年的值班卡，现在挂在你的钥匙串上。',
    's ……',
    'show character l normal at left with fadeIn',
    'l {{player.name}}，现在只剩最后一句要写进记录。',
    'l 你信谁？',
    {
      Choice: {
        Dialog: 'l 记录只能写一个人的名字。',
        Trust: { Text: '写周叙白：他自认关灯', Do: 'jump EndingBlameZhou' },
        Doubt: { Text: '写沈牧：钥匙串在他手里', Do: 'jump EndingBlameShen' },
      },
    },
  ],

  EndingBlameZhou: [
    'z 好。至少这一次，有人把话写全了。',
    'l 灯在三分钟后会重新亮起。海面会恢复成镜子。',
    'l 而那艘船，会知道有人在看着它。',
    's 记录我签。名字你写对了吗？',
    'end',
  ],

  EndingBlameShen: [
    's 你想清楚了？',
    'l 记录一旦签名，就不能改。',
    'z 我替他把灯打开。这是他欠这条海岸的。',
    'l 灯亮之后，海上那面镜子会把我们都照出来。',
    'l 包括你，{{player.name}}。',
    'end',
  ],
});
`;
}

const STORY_STYLE_CSS = `/**
 * Presentation layer for the story template.
 *
 * The engine ships its own component styles; this file only sets the art
 * direction (cold night palette, serif narration) and keeps the dialog surface
 * legible over both scenes. Class names are documented Monogatari component
 * selectors.
 */
:root {
  --story-ink: #f4efe4;
  --story-ink-dim: #c8c1b2;
  --story-gold: #d8b06a;
  --story-shadow: rgba(6, 8, 14, 0.82);
}

html,
body,
#app {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: #070910;
  color: var(--story-ink);
  font-family: 'Songti SC', 'Noto Serif SC', 'Source Han Serif SC', Georgia, serif;
  overflow: hidden;
}

#monogatari {
  width: 100vw;
  height: 100vh;
}

#monogatari visual-novel {
  background: #070910;
}

/* Narration and dialog text. */
#monogatari game-screen text-box text-box-container,
#monogatari game-screen text-box type-writer,
#monogatari game-screen text-box .text {
  color: var(--story-ink);
  font-size: 1.15rem;
  line-height: 1.85;
  letter-spacing: 0.02em;
}

#monogatari game-screen text-box {
  background-image: linear-gradient(
    to top,
    rgba(6, 8, 14, 0.94),
    rgba(6, 8, 14, 0.72) 62%,
    rgba(6, 8, 14, 0.35)
  );
  border-top: 2px solid rgba(216, 176, 106, 0.55);
}

/* Speaker name plate. */
#monogatari game-screen text-box .text--name,
#monogatari game-screen text-box [data-ui='name'] {
  color: var(--story-gold);
  letter-spacing: 0.14em;
  font-weight: 600;
}

/* Choices read as case-file options. */
#monogatari game-screen choice-container button {
  background: rgba(14, 18, 28, 0.92);
  border: 1px solid rgba(216, 176, 106, 0.5);
  border-radius: 2px;
  color: var(--story-ink);
  font-family: inherit;
  letter-spacing: 0.04em;
  padding: 0.85rem 1.4rem;
  transition: background 160ms ease, border-color 160ms ease, transform 160ms ease;
}

#monogatari game-screen choice-container button:hover,
#monogatari game-screen choice-container button:focus-visible {
  background: rgba(38, 30, 20, 0.95);
  border-color: var(--story-gold);
  transform: translateX(4px);
  outline: none;
}

/* Quick menu: keep save/load reachable and quiet. */
#monogatari quick-menu {
  background: rgba(6, 8, 14, 0.75);
  border-radius: 2px;
}

#monogatari quick-menu button {
  font-family: 'Press Start 2P', 'Songti SC', serif;
  color: var(--story-ink-dim);
  font-size: 0.7rem;
  letter-spacing: 0.06em;
}

#monogatari quick-menu button:hover,
#monogatari quick-menu button:focus-visible {
  color: var(--story-gold);
}

/* Main menu and save/load screens. */
#monogatari main-menu,
#monogatari save-screen,
#monogatari load-screen,
#monogatari settings-screen {
  background: linear-gradient(180deg, #0b0f18, #05070c);
}

#monogatari main-menu button,
#monogatari save-screen button,
#monogatari load-screen button {
  font-family: inherit;
  letter-spacing: 0.12em;
}
`;

const STORY_GITIGNORE = ['node_modules/', 'dist/', '.DS_Store', '*.log', '.env', '.env.*', ''].join(
  '\n',
);

/**
 * The playtest journey.
 *
 * Every step maps to a real production control so the host evaluator can replay
 * it against `dist/`:
 * - launch   → loading screen then the main menu
 * - start    → the centered「开始」button
 * - move     → advance dialog with Space, the engine's proceed key
 * - primary  → keep advancing toward the first choice
 * - pause    → Esc opens settings, and a second pause step closes it
 * - restart  → R runs the engine end action and returns to the main menu
 * Save and load stay on the engine quick menu and on Shift+S / Shift+L.
 */
function storyPlaytestSpec(project: StoryTemplateProject): string {
  return `${JSON.stringify(
    {
      schemaVersion: 1,
      updatedAt: project.createdAt,
      engine: 'web',
      entrypoint: { path: 'dist/index.html', readyTimeoutMs: 20_000 },
      actions: {
        start: { inputs: [{ type: 'pointer', xRatio: 0.5, yRatio: 0.46, button: 0 }, { type: 'wait', ms: 800 }] },
        move: { inputs: [{ type: 'key', code: 'Space', holdMs: 60 }, { type: 'wait', ms: 600 }] },
        primary: { inputs: [{ type: 'key', code: 'Space', holdMs: 60 }, { type: 'wait', ms: 600 }] },
        pause: { inputs: [{ type: 'key', code: 'Escape', holdMs: 60 }, { type: 'wait', ms: 700 }] },
        restart: { inputs: [{ type: 'key', code: 'KeyR', holdMs: 60 }, { type: 'wait', ms: 700 }] },
      },
      journey: [
        {
          id: 'launch-ready',
          action: 'launch',
          inputs: [{ type: 'wait', ms: 1_200 }],
          observe: [
            {
              kind: 'canvas-not-blank',
              description: '加载完成后主菜单可见，天空与档案室背景已渲染。',
            },
          ],
          capture: '00-launch-ready.png',
        },
        {
          id: 'start-story',
          action: 'start',
          inputs: [{ type: 'pointer', xRatio: 0.5, yRatio: 0.46, button: 0 }, { type: 'wait', ms: 1_200 }],
          observe: [
            {
              kind: 'screen-change',
              description: '主菜单切换到档案室场景，对话框开始显示旁白。',
              baselineStepId: 'launch-ready',
            },
          ],
          capture: '01-start-story.png',
        },
        {
          id: 'advance-dialog',
          action: 'move',
          inputs: [
            { type: 'key', code: 'Space', holdMs: 60 },
            { type: 'wait', ms: 500 },
            { type: 'key', code: 'Space', holdMs: 60 },
            { type: 'wait', ms: 500 },
          ],
          observe: [
            {
              kind: 'screen-change',
              description: '按空格推进对话，文本与立绘状态发生变化。',
              baselineStepId: 'start-story',
            },
          ],
          capture: '02-advance-dialog.png',
        },
        {
          id: 'primary-choice',
          action: 'primary',
          inputs: [
            { type: 'key', code: 'Space', holdMs: 60 },
            { type: 'wait', ms: 600 },
            { type: 'key', code: 'Space', holdMs: 60 },
            { type: 'wait', ms: 600 },
          ],
          observe: [
            {
              kind: 'screen-change',
              description: '对话继续推进到分支选项，画面出现可点击的选项按钮。',
              baselineStepId: 'advance-dialog',
            },
          ],
          capture: '03-primary-choice.png',
        },
        {
          id: 'open-settings',
          action: 'pause',
          inputs: [{ type: 'key', code: 'Escape', holdMs: 60 }, { type: 'wait', ms: 900 }],
          observe: [
            {
              kind: 'screen-change',
              description: 'Esc 打开设置界面。存档界面由快速菜单或 Shift+S 打开。',
              baselineStepId: 'primary-choice',
            },
          ],
          capture: '04-open-settings.png',
        },
        {
          id: 'resume-story',
          action: 'pause',
          inputs: [{ type: 'key', code: 'Escape', holdMs: 60 }, { type: 'wait', ms: 900 }],
          observe: [
            {
              kind: 'screen-change',
              description: '再按 Esc 关闭设置界面并回到同一段剧情。',
              baselineStepId: 'open-settings',
            },
          ],
          capture: '05-resume-story.png',
        },
        {
          id: 'restart-story',
          action: 'restart',
          inputs: [{ type: 'key', code: 'KeyR', holdMs: 60 }, { type: 'wait', ms: 900 }],
          observe: [
            {
              kind: 'screen-change',
              description: '按 R 结束本局并回到主菜单。',
              baselineStepId: 'resume-story',
            },
          ],
          capture: '06-restart-story.png',
        },
      ],
      success: [
        { kind: 'canvas-not-blank', description: '最终回到可继续阅读的剧情画面，未出现空白帧。' },
        {
          kind: 'screen-change',
          description: '设置界面打开后又回到可继续的剧情。',
          baselineStepId: 'open-settings',
        },
      ],
      limits: { maxRunMs: 90_000, stepTimeoutMs: 12_000 },
    },
    null,
    2,
  )}\n`;
}

function storyReadme(project: StoryTemplateProject, title: string): string {
  return `# ${title}

${project.idea}

这是一个 **Monogatari 视觉小说** 工程，由 XiuPlay.ai 的 \`${STORY_TEMPLATE_STARTER}\` 模板生成。

## 引擎

- 引擎：\`${PACKAGE_NAME}@${project.engineVersion}\`
- 集成方式：官方 \`dist/engine/core\` 经典脚本
- 引擎文件位置：\`public/engine/core/\`（由模板从 npm 包原样复制，Vite 会原样发布到 \`dist/\`）

## 运行

    npm install
    npm run dev

生产构建：

    npm run build

产物写入 \`dist/\`，XiuPlay.ai 的预览服务会优先使用它。整个 \`dist/\` 目录也可以直接用任意静态服务器托管。

## 目录

| 路径 | 作用 |
| --- | --- |
| \`index.html\` | 挂载 \`<visual-novel>\` 组件树，按引擎要求的顺序加载脚本 |
| \`src/options.js\` | 引擎设置与初始偏好（关闭 Service Worker，存储使用 LocalStorage） |
| \`src/characters.js\` | 三名角色与立绘文件映射 |
| \`src/scenes.js\` | 场景背景与背景音乐资源表 |
| \`src/script.js\` | 剧情脚本：标签、对白、分支与结局 |
| \`src/main.js\` | 启动入口，调用 \`monogatari.init('#monogatari')\` |
| \`src/style.css\` | 悬疑题材的视觉层 |
| \`public/assets/\` | 场景背景、角色立绘、对话框浮层与背景音乐 |
| \`.noobi/playtest.json\` | 宿主自动试玩路径 |

## 已实现的功能

- 角色立绘：三名角色（林晚晴、沈牧、周叙白），\`show/hide character\`
- 场景切换：档案室、灯塔，\`show scene ... with fadeIn\`
- NPC 分支对话：两条主分支，各自汇合到灯塔终局，再分两个结局标签
- 背景音乐：\`play music suspense with loop\`
- 存档：引擎自带的存档/读档界面（快速菜单），存储为 LocalStorage

## 可扩展点

- 把 \`src/script.js\` 的标签改写成更长的章节结构
- 在 \`src/characters.js\` 里追加表情立绘（\`sprites\` 的键名即表情名）
- 用 \`monogatari.action('function')\` 注册自定义动作，例如线索板
`;
}

function storyDesignDoc(project: StoryTemplateProject, title: string): string {
  return `# ${title} — Game Design

## Brief

${project.idea}

## Engine

- Runtime: **Monogatari 视觉小说引擎** \`${PACKAGE_NAME}@${project.engineVersion}\`
- Project contract: \`index.html\`, \`src/*.js\`, and \`public/\` are production sources; Vite writes to \`dist/\`.
- Engine integration: classic script from \`public/engine/core/\` (see README).

## Player fantasy

你是一名深夜被叫进海港档案室的外人，要在两个人的证词之间决定记录上写谁的名字。

## Core loop

1. 阅读旁白与对白，按回车推进。
2. 在分支点选择相信谁、查什么。
3. 台词与立绘随之变化，最终落到两个结局之一。
4. 随时通过快速菜单存档、读档，或从主菜单重开。

## Cast

| 代号 | 角色 | 立场 |
| --- | --- | --- |
| \`l\` | 林晚晴 | 档案室值守，主动开门把人叫进来 |
| \`s\` | 沈牧 | 持有备用钥匙，先发制人地承认钥匙、否认关灯 |
| \`z\` | 周叙白 | 灯塔值守，自认关灯但给出另一个理由 |

## Scenes

1. **档案室**（\`archive\`）：雨夜、书架、阅读桌。信息不对称建立的地方。
2. **灯塔**（\`lighthouse\`）：海面、光束、备用电源四小时倒计时。三方对峙与终局。

## Branch map

\`\`\`
Start ─┬─ TrustShen （交出记录，与沈牧合作）──┐
       └─ DoubtShen （独自去灯塔）──────────┴─> Lighthouse
                                                   ├─ EndingBlameZhou
                                                   └─ EndingBlameShen
\`\`\`

## Animation needs assessment

- presentation: **2d**（视觉小说：静态立绘 + 场景切换 + 引擎过场）
- generation: **not-needed**
- rationale: 本模板是对话驱动的叙事游戏，没有逐帧动作表现的需求；可见的动效来自引擎的场景 \`fadeIn\`/立绘进出场过渡、打字机文本与选项高亮，属于交互反馈而非姿态动画。
- 若后续需要角色动作（例如线索重演），应改为 \`generate\` 并补充一致的关键帧/精灵表。

## Controls

- 推进对话：空格、右方向键或点击
- 分支选择：点击选项按钮
- 存档：快速菜单中的「存档」，或 Shift+S
- 读档：快速菜单中的「读取」，或 Shift+L
- 设置：Esc；再按一次回到剧情
- 回到主菜单：R

## Acceptance

- 加载后主菜单可见，进入新游戏后出现档案室场景与旁白。
- 推进到分支点会渲染选项按钮，选择后进入对应分支标签。
- 灯塔场景中三名角色都至少出场一次。
- 存档 → 读档可回到同一段剧情。
`;
}

function storyAgents(project: StoryTemplateProject, title: string): string {
  return `# XiuPlay.ai Game Project

This is a **Monogatari visual-novel** project for \`${title}\`.

## What this project is

- Engine: \`${PACKAGE_NAME}@${project.engineVersion}\`, loaded as a classic script from
  \`public/engine/core/monogatari.js\`. Vite copies \`public/\` verbatim into \`dist/\`.
- Production source: \`index.html\`, \`src/**/*.js\`, \`src/style.css\`, and \`public/\`.
- Story structure lives entirely in \`src/script.js\` as labelled arrays. Labels are
  the unit of navigation: \`jump <Label>\` moves between them.

## Rules that must not be broken

1. **Do not replace the engine.** Do not rewrite the game in another framework, do
   not bundle Monogatari through an alternative entry point, and do not edit files
   under \`public/engine/core/\` — they are byte-for-byte copies of the published
   package. Upgrade by reinstalling \`${PACKAGE_NAME}\` and re-copying.
2. **Keep the script data-only.** \`src/script.js\` may call \`this.storage()\` and
   \`jump\`, but no gameplay state may be mutated from the browser console or from a
   test hook.
3. **Assets stay under \`public/assets/\`** and are declared in
   \`public/assets/asset-pack.json\`. Character portraits and scene backgrounds must
   be real image files loaded by the engine — CSS gradients and inline SVG do not
   count as artwork.
4. **Service workers stay disabled** (\`ServiceWorkers: false\`) and storage stays on
   the \`LocalStorage\` adapter so host playtests see the current build.
5. **\`.noobi/playtest.json\` must track the real controls.** If you change how the
   game starts, advances, opens the save screen, or returns, update that file in the
   same turn.

## Verification

1. \`npm run build\` must succeed and \`dist/index.html\` must reference
   \`engine/core/monogatari.js\`.
2. Every label referenced by \`jump\` must exist in \`src/script.js\`.
3. Every \`show character\` / \`show scene\` / \`play music\` id must exist in
   \`src/characters.js\` or \`src/scenes.js\`.
4. A browser smoke test must cover: load → new game → advance → reach a choice →
   open save screen → close it, with no console errors.
`;
}

function storySkill(project: StoryTemplateProject, title: string): string {
  return `---
name: noobi-game-builder
description: Build and verify the Monogatari visual-novel story for ${title}.
---

# XiuPlay.ai Game Builder · Monogatari Story Template

Project: \`${title}\`
Engine: \`${PACKAGE_NAME}@${project.engineVersion}\` (classic-script integration)

## Working on the story

- \`src/script.js\` holds every label. A label is an array of statements; a
  statement is either a string (\`'l 台词'\`, \`'show scene archive with fadeIn'\`),
  an object (\`{ Choice: ... }\`, \`{ Input: ... }\`), or a jump target.
- Character ids come from \`src/characters.js\`; scene and music ids come from
  \`src/scenes.js\`. Adding a character means adding an entry **and** a portrait
  file under \`public/assets/images/\`.
- Choices must converge or terminate. Every branch needs a reachable \`end\`.
- State that must survive a save belongs in \`this.storage({...})\` and is read
  back with \`{{player.name}}\` interpolation.

## Ground rules

- Never edit \`public/engine/core/\`; treat it as vendored third-party code.
- Keep the engine's asset prefix relative so the build also runs from a sub-path.
- Do not disable the save screen or the quick menu; host verification exercises them.
- Keep \`.noobi/playtest.json\` aligned with the real keyboard/pointer controls.

## Verification expectations

Provide evidence from the real production build: the built \`dist/index.html\`,
the engine bundle, the story script, and a browser run that reaches a branch point
and opens the save screen. A statement that "the script looks correct" is not
evidence.
`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function packageSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return slug.length > 0 ? slug : 'xiuplay-story';
}
