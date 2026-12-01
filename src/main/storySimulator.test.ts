import { describe, expect, it } from 'vitest';

import type { StorySpec } from '../shared/storySpec.js';
import { baseStorySpec } from '../shared/storySpecFixtures.js';
import { analyzeStorySpec, planStoryRoutes, replayStoryRoute } from './storySimulator.js';

describe('analyzeStorySpec', () => {
  it('reports reachability, ending coverage and clue sources', () => {
    const analysis = analyzeStorySpec(baseStorySpec());
    expect(analysis.reachableNodes).toEqual([
      'ask', 'end-cold', 'end-true', 'inspect-desk', 'opening', 'present', 'scene-room',
    ]);
    expect(analysis.unreachableNodes).toEqual([]);
    expect(analysis.deadEnds).toEqual([]);
    expect(analysis.endings).toEqual([
      { id: 'true-end', reachable: true, entryNodes: ['end-true'] },
      { id: 'cold-end', reachable: true, entryNodes: ['end-cold'] },
    ]);
    expect(analysis.clueSources).toEqual({ ledger: ['inspect-desk'] });
    expect(analysis.unobtainableClues).toEqual([]);
  });

  it('flags clues that no reachable node grants', () => {
    const spec = baseStorySpec();
    const analysis = analyzeStorySpec({
      ...spec,
      nodes: spec.nodes.map((node) => (node.id === 'inspect-desk' ? { ...node, effects: [] } : node)),
    });
    expect(analysis.unobtainableClues).toEqual(['ledger']);
  });
});

describe('planStoryRoutes', () => {
  it('covers every ending with one deterministic route each', () => {
    const routes = planStoryRoutes(baseStorySpec());
    expect(routes).toHaveLength(2);
    expect(new Set(routes.map((route) => route.endingId))).toEqual(new Set(['true-end', 'cold-end']));

    const trueRoute = routes.find((route) => route.endingId === 'true-end')!;
    expect(trueRoute.clues).toEqual(['ledger']);
    expect(trueRoute.decisions).toContainEqual({ nodeId: 'present', presentClue: 'ledger' });
    expect(trueRoute.decisions.some((decision) => decision.nodeId === 'ask')).toBe(true);
    expect(trueRoute.nodePath[0]).toBe('scene-room');
    expect(trueRoute.nodePath.at(-1)).toBe('end-true');

    const coldRoute = routes.find((route) => route.endingId === 'cold-end')!;
    expect(coldRoute.decisions).toContainEqual({ nodeId: 'present', presentClue: null });
  });

  it('honours route hints when ordering routes', () => {
    const spec: StorySpec = {
      ...baseStorySpec(),
      playtest: { routeHints: [{ id: 'route-cold', preferEnding: 'cold-end' }] },
    };
    const routes = planStoryRoutes(spec);
    expect(routes[0]?.endingId).toBe('cold-end');
  });

  it('caps the number of generated routes', () => {
    const routes = planStoryRoutes(baseStorySpec(), { maxRoutes: 1 });
    expect(routes).toHaveLength(1);
  });

  it('follows branch conditions derived from earlier choices', () => {
    const spec = branchingStorySpec();
    const routes = planStoryRoutes(spec, { maxRoutes: 2 });
    expect(new Set(routes.map((route) => route.endingId))).toEqual(new Set(['true-end', 'cold-end']));
    const good = routes.find((route) => route.endingId === 'true-end')!;
    expect(good.decisions).toContainEqual({ nodeId: 'ask', optionId: 'press' });
    const bad = routes.find((route) => route.endingId === 'cold-end')!;
    expect(bad.decisions).toContainEqual({ nodeId: 'ask', optionId: 'calm' });
  });

  it('does not loop forever on a cyclic story', () => {
    const spec = cyclicStorySpec();
    const routes = planStoryRoutes(spec, { maxRoutes: 2, maxStates: 200, maxSteps: 50 });
    expect(routes.length).toBeGreaterThan(0);
  });
});

describe('replayStoryRoute', () => {
  it('reproduces the planned ending and inventory', () => {
    for (const route of planStoryRoutes(baseStorySpec())) {
      const replay = replayStoryRoute(baseStorySpec(), route.decisions);
      expect(replay.truncated).toBe(false);
      expect(replay.state.endingId).toBe(route.endingId);
      expect([...replay.state.clues].sort()).toEqual(route.clues);
      expect(replay.steps).toBe(route.steps);
    }
  });

  it('stops when a decision is missing', () => {
    const replay = replayStoryRoute(baseStorySpec(), []);
    expect(replay.truncated).toBe(true);
    expect(replay.state.endingId).toBeNull();
  });
});

function branchingStorySpec(): StorySpec {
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

function cyclicStorySpec(): StorySpec {
  return {
    ...baseStorySpec(),
    clues: [],
    nodes: [
      { id: 'scene-room', type: 'scene', scene: 'room', next: 'loop' },
      {
        id: 'loop',
        type: 'choice',
        options: [
          { id: 'again', text: '再看一次', next: 'loop' },
          { id: 'leave', text: '离开', next: 'end-true' },
        ],
      },
      { id: 'end-true', type: 'ending', ending: 'true-end' },
      { id: 'end-cold', type: 'ending', ending: 'cold-end' },
    ],
  };
}
