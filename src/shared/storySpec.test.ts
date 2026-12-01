import { describe, expect, it } from 'vitest';

import {
  applyStoryEffects,
  createStoryState,
  evaluateStoryCondition,
  findContradiction,
  STORY_SPEC_LIMITS,
  validateStorySpec,
  type StorySpec,
  type StoryState,
} from './storySpec.js';

export function baseStorySpec(overrides: Partial<StorySpec> = {}): StorySpec {
  return {
    schemaVersion: 1,
    start: 'scene-room',
    meta: {
      title: '灯塔关灯之前',
      logline: '三个人对同一盏灯给出三种说法。',
      genre: 'mystery',
      language: 'zh-CN',
    },
    presentation: { dimension: '3d', perspective: 'third-person', artStyle: 'low-poly-noir' },
    cast: [{ id: 'lin', name: '林晚晴', role: 'witness' }],
    scenes: [{ id: 'room', name: '档案室' }],
    variables: [{ id: 'trust', type: 'int', initial: 0 }],
    clues: [{ id: 'ledger', name: '被涂改的值班记录', description: '十九点十二分那一栏被重写。' }],
    nodes: [
      { id: 'scene-room', type: 'scene', scene: 'room', next: 'opening' },
      { id: 'opening', type: 'dialogue', speaker: 'lin', text: '灯灭了四十分钟。', next: 'ask' },
      {
        id: 'ask',
        type: 'choice',
        prompt: '你怎么问？',
        options: [
          { id: 'press', text: '直接质问', effects: [{ add: 'trust', value: -1 }], next: 'inspect-desk' },
          { id: 'calm', text: '先安抚', next: 'inspect-desk' },
        ],
      },
      { id: 'inspect-desk', type: 'inspect', target: 'desk', effects: [{ clue: 'ledger' }], next: 'present' },
      {
        id: 'present',
        type: 'present',
        clue: 'ledger',
        target: 'lin',
        onMatch: 'end-true',
        onMismatch: 'end-cold',
      },
      { id: 'end-true', type: 'ending', ending: 'true-end' },
      { id: 'end-cold', type: 'ending', ending: 'cold-end' },
    ],
    endings: [
      { id: 'true-end', name: '灯重新亮起' },
      { id: 'cold-end', name: '沉默的海' },
    ],
    ...overrides,
  };
}

describe('validateStorySpec', () => {
  it('accepts a complete story and preserves the authored data', () => {
    const result = validateStorySpec(baseStorySpec());
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.spec?.nodes).toHaveLength(7);
    expect(result.spec?.endings.map((ending) => ending.id)).toEqual(['true-end', 'cold-end']);
    expect(result.spec?.presentation.dimension).toBe('3d');
  });

  it('rejects a missing start node', () => {
    const result = validateStorySpec(baseStorySpec({ start: 'missing' }));
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain('missing-start');
  });

  it('rejects duplicate ids', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: [...spec.nodes, { id: 'opening', type: 'ending', ending: 'true-end' }],
    });
    expect(codes(result)).toContain('duplicate-id');
  });

  it('rejects transitions to unknown nodes and speakers', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'opening' && node.type === 'dialogue'
          ? { ...node, speaker: 'ghost', next: 'nowhere' }
          : node),
    });
    expect(codes(result)).toContain('unknown-reference');
  });

  it('rejects an ending that no reachable node can reach', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'present' && node.type === 'present'
          ? { ...node, onMismatch: 'end-true' }
          : node),
    });
    expect(codes(result)).toContain('unreachable-ending');
  });

  it('rejects a clue that no reachable node grants', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'inspect-desk' ? { ...node, effects: [] } : node),
    });
    expect(codes(result)).toContain('clue-never-granted');
  });

  it('rejects clues whose requirements can never be satisfied', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      clues: [
        { id: 'ledger', name: '记录', description: '记录。' },
        { id: 'photo', name: '照片', description: '照片。', requires: ['missing-clue'] },
      ],
    });
    const issueCodes = codes(result);
    expect(issueCodes).toContain('unknown-reference');
  });

  it('rejects contradictory conditions', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'ask' && node.type === 'choice'
          ? {
            ...node,
            options: node.options.map((option) =>
              option.id === 'press'
                ? { ...option, requires: { all: [{ clue: 'ledger' }, { not: { clue: 'ledger' } }] } }
                : option),
          }
          : node),
    });
    expect(codes(result)).toContain('contradictory-condition');
  });

  it('rejects specs that exceed the budget', () => {
    const spec = baseStorySpec();
    const cast = Array.from({ length: STORY_SPEC_LIMITS.maxCast + 1 }, (_, index) => ({
      id: `member-${index}`,
      name: `角色 ${index}`,
      role: 'npc' as const,
    }));
    const result = validateStorySpec({ ...spec, cast });
    expect(codes(result)).toContain('budget-exceeded');
  });

  it('rejects unknown top-level fields and invalid ids', () => {
    const spec = baseStorySpec();
    const unknown = validateStorySpec({ ...spec, evalScript: 'alert(1)' });
    expect(codes(unknown)).toContain('unknown-field');
    const badId = validateStorySpec({
      ...spec,
      scenes: [{ id: 'Room 1', name: '档案室' }],
    });
    expect(codes(badId)).toContain('invalid-id');
  });

  it('rejects a dialogue node without text', () => {
    const spec = baseStorySpec();
    const result = validateStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) =>
        node.id === 'opening' && node.type === 'dialogue' ? { ...node, text: '  ' } : node),
    });
    expect(codes(result)).toContain('invalid-field');
  });
});

describe('condition evaluation', () => {
  const spec = baseStorySpec();
  const state: StoryState = {
    ...createStoryState(spec),
    clues: ['ledger'],
    visited: ['opening'],
    vars: { trust: 2 },
  };

  it('evaluates clue, visited and variable comparisons', () => {
    expect(evaluateStoryCondition(state, { clue: 'ledger' })).toBe(true);
    expect(evaluateStoryCondition(state, { clue: 'photo' })).toBe(false);
    expect(evaluateStoryCondition(state, { visited: 'opening' })).toBe(true);
    expect(evaluateStoryCondition(state, { var: 'trust', op: 'gte', value: 2 })).toBe(true);
    expect(evaluateStoryCondition(state, { var: 'trust', op: 'lt', value: 2 })).toBe(false);
    expect(evaluateStoryCondition(state, { var: 'trust', op: 'eq', value: 2 })).toBe(true);
  });

  it('evaluates boolean combinators', () => {
    const condition = {
      all: [
        { clue: 'ledger' as const },
        { any: [{ var: 'trust' as const, op: 'gte' as const, value: 3 }, { visited: 'opening' }] },
      ],
    };
    expect(evaluateStoryCondition(state, condition)).toBe(true);
    expect(evaluateStoryCondition(state, { not: { clue: 'ledger' } })).toBe(false);
  });

  it('detects contradictory condition trees', () => {
    expect(findContradiction({ all: [{ clue: 'ledger' }, { not: { clue: 'ledger' } }] })).toBeTruthy();
    expect(findContradiction({
      all: [
        { var: 'trust', op: 'gt', value: 5 },
        { var: 'trust', op: 'lt', value: 3 },
      ],
    })).toBeTruthy();
    expect(findContradiction({ all: [{ clue: 'ledger' }, { var: 'trust', op: 'gte', value: 1 }] })).toBeNull();
  });
});

describe('effects and initial state', () => {
  it('applies effects without mutating the previous state', () => {
    const spec = baseStorySpec();
    const state = createStoryState(spec);
    const next = applyStoryEffects(spec, state, [
      { add: 'trust', value: 2 },
      { clue: 'ledger' },
      { scene: 'room' },
    ]);
    expect(next.vars.trust).toBe(2);
    expect(next.clues).toEqual(['ledger']);
    expect(next.sceneId).toBe('room');
    expect(state.vars.trust).toBe(0);
    expect(state.clues).toEqual([]);
  });

  it('starts at the declared node with initial variables', () => {
    const spec = baseStorySpec();
    const state = createStoryState(spec);
    expect(state.nodeId).toBe('scene-room');
    expect(state.vars).toEqual({ trust: 0 });
    expect(state.endingId).toBeNull();
  });
});

function codes(result: { issues: { code: string }[] }): string[] {
  return result.issues.map((issue) => issue.code);
}
