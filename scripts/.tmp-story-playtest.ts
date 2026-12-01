import { app, BrowserWindow, nativeImage } from 'electron';
import { join } from 'node:path';
import { PreviewServer } from '../src/main/previewServer.js';
import { GameplayExperienceEvaluator } from '../src/main/gameplayExperienceEvaluator.js';

const projectRoot = process.argv[2] ?? '';
const previews = new PreviewServer();
app.disableHardwareAcceleration();
await app.whenReady();
try {
  const url = await previews.start('story-smoke', projectRoot, {
    directory: 'dist',
    sourceFallback: false,
    sourceAssetOverlay: false,
  });
  console.log('PREVIEW', url);
  const evaluator = new GameplayExperienceEvaluator({
    createWindow: (options) => new BrowserWindow(options),
    decodePng: (png) => nativeImage.createFromBuffer(png),
  });
  const report = await evaluator.evaluate({
    projectRoot,
    previewUrl: url,
    expectedEngine: 'web',
    expectedEntrypoint: 'dist/index.html',
  });
  console.log('VERDICT', report.verdict, 'SCORE', report.score);
  for (const step of report.journey) {
    console.log(`STEP ${step.status} ${step.id}: ${(step.message ?? '').slice(0, 160)}`);
  }
  for (const obs of report.observations) {
    console.log(`OBS ${obs.status} ${obs.description?.slice(0, 100)}`);
  }
  for (const err of report.errors.slice(0, 8)) {
    console.log('ERR', err.kind, err.message.slice(0, 220));
  }
  console.log('SUMMARY', report.summary?.slice(0, 400));
} catch (error) {
  console.error('PLAYTEST_FAILED', error);
} finally {
  await previews.stopAll();
  app.exit(0);
}
