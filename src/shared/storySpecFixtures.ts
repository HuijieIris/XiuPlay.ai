/**
 * Test fixtures for StorySpec.
 *
 * This module is not imported by production code. It exists so validator and
 * simulator tests share one realistic example instead of drifting copies.
 */
import type { StorySpec } from './storySpec.js';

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
