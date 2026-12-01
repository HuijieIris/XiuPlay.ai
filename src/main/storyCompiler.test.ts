import { Story } from 'inkjs';
import { describe, expect, it } from 'vitest';

import type { StoryNode, StorySpec } from '../shared/storySpec.js';
import { baseStorySpec } from '../shared/storySpecFixtures.js';
import {
  compileStoryToInkJson,
  compileStoryToInkSource,
  sanitizeInkText,
  type StoryInkCompilation,
} from './storyCompiler.js';
import { compileMystery, mysteryDemo } from './mysteryStory.js';
import { planStoryRoutes, type StoryRouteDecision } from './storySimulator.js';

describe('compileStoryToInkSource', () => {
  it('emits one knot per story node plus a start divert', () => {
    const spec = baseStorySpec();
    const { source, binding } = compileStoryToInkSource(spec);
    for (const node of spec.nodes) {
      expect(binding.knots[node.id]).toBeTruthy();
      expect(source).toContain(`=== ${binding.knots[node.id]} ===`);
    }
    expect(source.startsWith('VAR ')).toBe(true);
    expect(source).toContain(`-> ${binding.startKnot}`);
    expect(source).toContain('-> END');
  });

  it('declares spec variables, clue flags and per-node visit flags', () => {
    const spec = baseStorySpec();
    const { source, binding } = compileStoryToInkSource(spec);
    expect(source).toContain(`VAR ${binding.variables.trust} = 0`);
    expect(source).toContain(`VAR ${binding.clueVariables.ledger} = false`);
    expect(source).toContain('VAR __node = ""');
    expect(source).toContain('VAR __ending = ""');
    expect(source).toContain('VAR vd_');
  });

  it('keeps choice order and records it in the binding', () => {
    const { binding } = compileStoryToInkSource(baseStorySpec());
    expect(binding.optionIds.ask).toEqual(['press', 'calm']);
    expect(binding.endings['true-end']).toBe(binding.knots['end-true']);
  });

  it('rewrites ink control characters instead of breaking the parse', () => {
    const spec = baseStorySpec();
    const nodes = spec.nodes.map((node): StoryNode =>
      node.id === 'opening' && node.type === 'dialogue'
        ? { ...node, text: '这是 {逻辑} [选项] #标签 // 注释 *星号' }
        : node);
    const { source } = compileStoryToInkSource({ ...spec, nodes });
    expect(source).toContain('｛逻辑｝ ［选项］ ＃标签 ／／ 注释 ＊星号');
  });
});

describe('compileStoryToInkJson', () => {
  it('compiles the restored mystery demo and unlocks testimony after investigation', () => {
    const { ink } = compileMystery(mysteryDemo);
    const story = new Story(ink as Record<string, unknown>);
    while (story.canContinue) story.Continue();
    expect(story.currentChoices.map((choice) => choice.text)).toEqual(['调查前台登记簿']);
    story.ChooseChoiceIndex(0);
    while (story.canContinue) story.Continue();
    expect(story.currentChoices.map((choice) => choice.text)).toEqual([
      '私下把证据交给程砚', '用登记簿当面质询乔宁',
    ]);
  });

  it('compiles a playable story that reaches the planned ending', () => {
    const spec = baseStorySpec();
    const compilation = compileStoryToInkJson(spec);
    expect(compilation.json.length).toBeGreaterThan(0);
    for (const route of planStoryRoutes(spec)) {
      const result = driveInk(compilation, route.decisions);
      expect(result.ending, route.endingId).toBe(route.endingId);
      expect(result.clues.sort()).toEqual(route.clues);
    }
  });

  it('plays the mismatch branch when the clue was never picked up', () => {
    const spec = baseStorySpec();
    const withoutClue: StorySpec = {
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'inspect-desk' ? { ...node, effects: [] } : node),
    };
    const compilation = compileStoryToInkJson(withoutClue);
    const result = driveInk(compilation, [
      { nodeId: 'ask', optionId: 'calm' },
      { nodeId: 'present', presentClue: null },
    ]);
    expect(result.ending).toBe('cold-end');
    expect(result.clues).toEqual([]);
  });

  it('follows branch conditions evaluated from choice effects', () => {
    const compilation = compileStoryToInkJson(branchingSpec());
    const press = driveInk(compilation, [{ nodeId: 'ask', optionId: 'press' }]);
    const calm = driveInk(compilation, [{ nodeId: 'ask', optionId: 'calm' }]);
    expect(press.ending).toBe('true-end');
    expect(calm.ending).toBe('cold-end');
  });

  it('keeps the compiled story text readable', () => {
    const compilation = compileStoryToInkJson(baseStorySpec());
    const story = new Story(compilation.json);
    const first = story.Continue();
    expect(first.trim()).toBe('灯灭了四十分钟。');
    expect(story.currentTags).toContain('speaker=lin');
  });
});

describe('sanitizeInkText', () => {
  it('removes line breaks and rewrites leading control characters', () => {
    expect(sanitizeInkText('- 第一章\n开始')).toBe('－ 第一章 开始');
    expect(sanitizeInkText('  正常文本  ')).toBe('正常文本');
  });
});

interface InkRunResult {
  ending: string;
  clues: string[];
}

function driveInk(compilation: StoryInkCompilation, decisions: readonly StoryRouteDecision[]): InkRunResult {
  const story = new Story(compilation.json);
  const binding = compilation.binding;
  for (let guard = 0; guard < 500; guard += 1) {
    while (story.canContinue) story.Continue();
    const ending = String(story.variablesState.$(binding.system.ending) ?? '');
    if (ending) {
      return { ending, clues: readClues(story, binding) };
    }
    if (story.currentChoices.length === 0) break;
    const nodeId = String(story.variablesState.$(binding.system.node) ?? '');
    const decision = decisions.find((item) => item.nodeId === nodeId);
    const optionIds = binding.optionIds[nodeId] ?? [];
    const index = decision?.optionId
      ? optionIds.indexOf(decision.optionId)
      : decision?.presentClue === null
        ? story.currentChoices.length - 1
        : 0;
    story.ChooseChoiceIndex(index >= 0 ? index : 0);
  }
  return { ending: '', clues: readClues(story, binding) };
}

function readClues(story: Story, binding: StoryInkCompilation['binding']): string[] {
  return Object.entries(binding.clueVariables)
    .filter(([, variable]) => story.variablesState.$(variable) === true)
    .map(([clueId]) => clueId)
    .sort();
}

function branchingSpec(): StorySpec {
  return {
    ...baseStorySpec(),
    clues: [],
    nodes: [
      { id: 'scene-room', type: 'scene', scene: 'room', next: 'opening' },
      { id: 'opening', type: 'dialogue', speaker: 'lin', text: '灯灭了。', next: 'ask' },
      {
        id: 'ask',
        type: 'choice',
        options: [
          { id: 'press', text: '质问', effects: [{ add: 'trust', value: 1 }], next: 'judge' },
          { id: 'calm', text: '安抚', next: 'judge' },
        ],
      },
      {
        id: 'judge',
        type: 'branch',
        cases: [{ when: { var: 'trust', op: 'gte', value: 1 }, next: 'end-true' }],
        otherwise: 'end-cold',
      },
      { id: 'end-true', type: 'ending', ending: 'true-end' },
      { id: 'end-cold', type: 'ending', ending: 'cold-end' },
    ],
  };
}
