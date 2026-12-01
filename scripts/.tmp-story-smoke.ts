import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkspaceTemplate } from '../src/main/workspaceTemplate.js';

const root = await mkdtemp(join(tmpdir(), 'story-smoke-'));
await createWorkspaceTemplate(root, {
  id: 'story-smoke-project',
  name: '灯塔关灯之前',
  idea: '海港档案室的悬疑对话，两条分支与灯火真相。',
  createdAt: new Date().toISOString(),
  model: null,
  targetFrameRate: 60,
}, { starter: 'monogatari-story' });
console.log('ROOT', root);
