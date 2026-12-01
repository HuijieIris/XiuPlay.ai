import { Buffer } from 'node:buffer';
import { validateStorySpec, type StorySpec } from '../shared/storySpec.js';
import type { AgentRuntime } from './agentRuntime.js';
import { compileStoryToInkJson } from './storyCompiler.js';
import { planStoryRoutes } from './storySimulator.js';

export const mysteryDemo: StorySpec = {
  schemaVersion: 1,
  start: 'arrival',
  meta: { title: '雨夜来信', logline: '旅馆的登记簿上，有一封寄给昨天的信。', genre: '女性向悬疑', language: 'zh-CN' },
  presentation: { dimension: '2d', perspective: 'point-click', artStyle: '雨夜悬疑' },
  cast: [
    { id: 'yan', name: '程砚', role: 'witness' },
    { id: 'qiao', name: '乔宁', role: 'suspect' },
  ],
  scenes: [{ id: 'lobby', name: '白榆旅馆 · 大堂' }],
  variables: [{ id: 'trust', type: 'int', initial: 0 }],
  clues: [{ id: 'ledger', name: '两次登记', description: '失踪客人用同一个名字登记了两次。第二次签名出自乔宁。' }],
  nodes: [
    { id: 'arrival', type: 'scene', scene: 'lobby', next: 'opening' },
    { id: 'opening', type: 'dialogue', speaker: 'yan', text: '三年前你也是这样来的，一场大雨，什么都不肯告诉我。今晚能不能换一种开场？', next: 'investigate' },
    { id: 'investigate', type: 'choice', options: [
      { id: 'desk', text: '调查前台登记簿', requires: { not: { clue: 'ledger' } }, next: 'find-ledger' },
      { id: 'show-yan', text: '私下把证据交给程砚', requires: { clue: 'ledger' }, effects: [{ add: 'trust', value: 1 }], next: 'yan-reply' },
      { id: 'ask-qiao', text: '用登记簿当面质询乔宁', requires: { clue: 'ledger' }, effects: [{ add: 'trust', value: -1 }], next: 'qiao-reply' },
    ] },
    { id: 'find-ledger', type: 'inspect', target: 'desk', effects: [{ clue: 'ledger' }], next: 'discovery' },
    { id: 'discovery', type: 'dialogue', text: '你把两次签名放在灯下对照。有人替失踪客人办理过第二次入住。', next: 'investigate' },
    { id: 'yan-reply', type: 'dialogue', speaker: 'yan', text: '是我求她代签的。那个人是我妹妹。你愿意先来问我，这一次，我把地址和名字都给你。', next: 'ending-together' },
    { id: 'qiao-reply', type: 'dialogue', speaker: 'qiao', text: '字是我签的。程砚想帮妹妹脱身。我可以把信给你，但之后怎么面对他，由你自己决定。', next: 'ending-alone' },
    { id: 'ending-together', type: 'ending', ending: 'together' },
    { id: 'ending-alone', type: 'ending', ending: 'alone' },
  ],
  endings: [
    { id: 'together', name: '等雨停的人', summary: '你和程砚去找失踪客人。他第一次主动把自己的那一半真相告诉了你。' },
    { id: 'alone', name: '黎明之前', summary: '你带走了信。程砚留在原地，没再问你什么时候回来。' },
  ],
};

export function compileMystery(value: unknown) {
  const result = validateStorySpec(value);
  if (!result.ok || !result.spec) {
    throw new Error(result.issues.slice(0, 6).map(issue => `${issue.path} ${issue.message}`).join('；'));
  }
  const spec = result.spec;
  if (spec.presentation.dimension !== '2d' || spec.endings.length < 2) {
    throw new Error('剧情须为 2D，并包含至少两个结局。');
  }
  const routes = planStoryRoutes(spec, { maxRoutes: spec.endings.length });
  if (routes.length !== spec.endings.length || !routes.some(route => route.clues.length)) {
    throw new Error('每个结局都须可达，并且至少一条路线能取得证据。');
  }
  const checksEvidence = (condition: NonNullable<Extract<StorySpec['nodes'][number], { type: 'choice' }>['options'][number]['requires']>): boolean => {
    if ('clue' in condition) return true;
    if ('all' in condition) return condition.all.some(checksEvidence);
    return false;
  };
  const gated = spec.nodes.some(node => node.type === 'choice' && node.options.some(option => option.requires && checksEvidence(option.requires)));
  if (!gated) throw new Error('至少一个选项须由已取得的证据解锁。');
  const { json, binding } = compileStoryToInkJson(spec);
  return { spec, ink: JSON.parse(json) as unknown, binding };
}

export async function generateMystery(runtime: AgentRuntime, cwd: string, idea: string, model: string | null) {
  const threadId = await runtime.startThread({
    cwd, model, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never',
    developerInstructions: 'Return only a Chinese 2D relationship mystery StorySpec JSON object. No tools or prose. Use the example schema. Produce a new story from the idea with two reachable endings, one inspect node granting a clue, options that require the clue, and choices that visibly alter a relationship. Display investigation as a choice leading to inspect. Keep title, dialogue and clues original. Each choice must always have an available option. Avoid within-node cycles unless state changes.',
  });
  try {
    let feedback = '';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await runtime.runTurn({
        threadId, cwd, model, effort: 'low', approvalPolicy: 'never', timeoutMs: 90_000,
        prompt: JSON.stringify({ idea, example: mysteryDemo, validationFeedback: feedback }),
      });
      if (result.status !== 'completed') throw new Error(`剧情生成状态：${result.status}`);
      try {
        if (Buffer.byteLength(result.text) > 180_000) throw new Error('剧情输出过长');
        return compileMystery(JSON.parse(result.text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/giu, '')));
      } catch (error) {
        feedback = error instanceof Error ? error.message : String(error);
      }
    }
    throw new Error(`剧情校验失败：${feedback}`);
  } finally {
    await runtime.unsubscribeThread(threadId).catch(() => undefined);
  }
}