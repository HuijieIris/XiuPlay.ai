import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetStore } from './assetStore.js';
import { parseGameplayPlaytestManifest, readGameplayPlaytestManifest } from './gameplayExperienceEvaluator.js';
import { PreviewServer } from './previewServer.js';
import { ProjectStore } from './projectStore.js';
import { verifyWebProductionBuild } from './webProductionBuild.js';
import { createWorkspaceTemplate } from './workspaceTemplate.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const storyProject = {
  id: 'story-lighthouse',
  name: '灯塔关灯之前',
  idea: '海港档案室里的三条证词，两条调查分支。',
  createdAt: '2026-11-15T09:00:00.000Z',
  model: null,
  targetFrameRate: 60 as const,
};

describe('Monogatari story template', () => {
  it('keeps the neutral Web and Godot starters unchanged', async () => {
    const root = await mkdtemp(join(tmpdir(), 'noobi-story-neutral-'));
    roots.push(root);
    await createWorkspaceTemplate(join(root, 'web'), {
      ...storyProject,
      id: 'neutral-web',
      name: 'Neutral Web',
    });
    await createWorkspaceTemplate(join(root, 'godot'), {
      ...storyProject,
      id: 'neutral-godot',
      name: 'Neutral Godot',
      engine: 'godot',
    });
    const webIndex = await readFile(join(root, 'web/index.html'), 'utf8');
    expect(webIndex).toContain('<canvas');
    expect(webIndex).not.toContain('monogatari');
    await expect(stat(join(root, 'web/public/engine/core/monogatari.js'))).rejects.toThrow();
    await expect(stat(join(root, 'godot/project.godot'))).resolves.toBeTruthy();
    await expect(stat(join(root, 'godot/public/engine/core/monogatari.js'))).rejects.toThrow();
  });

  it('rejects the story starter for Godot and unknown starter names', async () => {
    const root = await mkdtemp(join(tmpdir(), 'noobi-story-store-'));
    roots.push(root);
    const store = new ProjectStore(join(root, 'projects.json'), join(root, 'games'));
    await expect(store.create({
      name: 'Godot Story',
      idea: 'This combination must stay on the Godot path.',
      parentDirectory: join(root, 'games'),
      model: null,
      engine: 'godot',
      starter: 'monogatari-story',
    })).rejects.toThrow('only available for Web projects');
    await expect(store.create({
      name: 'Unknown Starter',
      idea: 'Unknown starters must not create a workspace.',
      parentDirectory: join(root, 'games'),
      model: null,
      starter: 'renpy' as 'monogatari-story',
    })).rejects.toThrow('Unknown workspace starter');
  });

  it('scaffolds a playable mystery and serves it before and after the Web build', async () => {
    const root = await mkdtemp(join(tmpdir(), 'noobi-story-template-'));
    roots.push(root);
    await createWorkspaceTemplate(root, storyProject, { starter: 'monogatari-story' });

    const index = await readFile(join(root, 'index.html'), 'utf8');
    const script = await readFile(join(root, 'src/script.js'), 'utf8');
    const characters = await readFile(join(root, 'src/characters.js'), 'utf8');
    const scenes = await readFile(join(root, 'src/scenes.js'), 'utf8');
    const options = await readFile(join(root, 'src/options.js'), 'utf8');
    const metadata = JSON.parse(await readFile(join(root, '.noobi/project.json'), 'utf8')) as {
      engine: string;
      starter: string;
    };
    const skill = await readFile(join(root, '.codex/skills/noobi-game-builder/SKILL.md'), 'utf8');

    expect(metadata).toMatchObject({ engine: 'web', starter: 'noobi-monogatari-story' });
    expect(index).toContain('src="/engine/core/monogatari.js"');
    expect(index).toContain('<save-screen>');
    expect(index).toContain('data-game-root');
    expect(characters).toContain('林晚晴');
    expect(characters).toContain('沈牧');
    expect(characters).toContain('周叙白');
    expect(characters).toContain('lin-wanqing.png');
    expect(characters).toContain('shen-mu.png');
    expect(characters).toContain('zhou-xubai.png');
    expect(characters).not.toContain('directory:');
    expect(scenes).toContain('archive-reading-room.png');
    expect(scenes).toContain('lighthouse-night.png');
    expect(scenes).toContain('suspense-theme.wav');
    expect(script).toContain('jump TrustShen');
    expect(script).toContain('jump DoubtShen');
    expect(script).toContain("show scene lighthouse with fadeIn");
    expect(script).toContain('play music suspense');
    expect(options).toContain("Adapter: 'LocalStorage'");
    expect(options).toContain('ServiceWorkers: false');
    expect(skill.startsWith('---\nname: noobi-game-builder')).toBe(true);
    parseGameplayPlaytestManifest(JSON.parse(await readFile(join(root, '.noobi/playtest.json'), 'utf8')));

    const assets = await new AssetStore().list(storyProject.id, root);
    expect(assets.map((asset) => asset.relativePath).sort()).toEqual([
      'public/assets/audio/suspense-theme.wav',
      'public/assets/images/archive-reading-room.png',
      'public/assets/images/dialog-overlay.png',
      'public/assets/images/lighthouse-night.png',
      'public/assets/images/lin-wanqing.png',
      'public/assets/images/shen-mu.png',
      'public/assets/images/zhou-xubai.png',
    ]);
    expect(assets.every((asset) => asset.source === 'procedural' && asset.sha256.length === 64)).toBe(true);

    const engine = await readFile(join(root, 'public/engine/core/monogatari.js'), 'utf8');
    expect(engine).toContain('window.Monogatari');
    expect(engine).toContain('window.monogatari');

    const preview = new PreviewServer();
    try {
      const sourceUrl = await preview.start('story-source', root);
      expect((await fetch(sourceUrl)).status).toBe(200);
      const sourceEngine = await fetch(new URL('/engine/core/monogatari.js', sourceUrl));
      expect(sourceEngine.status).toBe(200);
      expect((await sourceEngine.text()).length).toBeGreaterThan(1_000_000);
      const portrait = await fetch(new URL('/assets/images/lin-wanqing.png', sourceUrl));
      expect(portrait.headers.get('content-type')).toBe('image/png');
      expect(Buffer.from(await portrait.arrayBuffer()).subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );

      // Vite resolves HTML chunk names against process.cwd(). Building in a
      // child whose cwd is the generated project matches `npm run build`.
      await runWorkspaceBuild(root);
      const built = await verifyWebProductionBuild(root);
      expect(built.ok, built.detail).toBe(true);
      const builtIndex = await readFile(join(root, 'dist/index.html'), 'utf8');
      expect(builtIndex).toContain('/engine/core/monogatari.js');
      await expect(stat(join(root, 'dist/engine/core/monogatari.css'))).resolves.toBeTruthy();
      await readGameplayPlaytestManifest(root);

      const builtUrl = await preview.start('story-source', root, {
        directory: 'dist',
        sourceFallback: false,
        sourceAssetOverlay: false,
      });
      const builtDocument = await fetch(builtUrl);
      expect(builtDocument.status).toBe(200);
      expect(await builtDocument.text()).toContain('monogatari');
      expect((await fetch(new URL('/engine/core/monogatari.js', builtUrl))).status).toBe(200);
    } finally {
      await preview.stopAll();
    }
  }, 60_000);
});

function runWorkspaceBuild(root: string): Promise<void> {
  const viteEntry = pathToFileURL(resolve('node_modules/vite/dist/node/index.js')).href;
  const source = `
    const vite = await import(${JSON.stringify(viteEntry)});
    await vite.build({
      root: process.cwd(),
      configFile: false,
      base: '/',
      logLevel: 'error',
      build: {
        outDir: 'dist',
        emptyOutDir: true,
        assetsInlineLimit: 0,
        target: 'es2020',
      },
    });
  `;
  return new Promise((resolveBuild, rejectBuild) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source], {
      cwd: root,
      stdio: 'inherit',
    });
    child.once('error', rejectBuild);
    child.once('exit', (code) => {
      if (code === 0) resolveBuild();
      else rejectBuild(new Error(`Vite build exited with ${code}`));
    });
  });
}
