import {
  applyStoryEffects,
  createStoryState,
  evaluateStoryCondition,
  reachableNodeIds,
  storyGraph,
  type StoryCondition,
  type StoryNode,
  type StorySpec,
  type StoryState,
} from '../shared/storySpec.js';

/**
 * Host-side story simulation.
 *
 * The simulator is the acceptance oracle: playtest routes are generated from
 * it, and the compiled runtime must reproduce the same node/clue/ending
 * sequence. It is deterministic, bounded and free of I/O so it can run in the
 * harness before any game code exists.
 */

export interface StoryRouteDecision {
  nodeId: string;
  /** Set for `choice` nodes. */
  optionId?: string;
  /** Set for `present` nodes: the clue the player shows, or null for none. */
  presentClue?: string | null;
}

export interface StoryRoutePlan {
  id: string;
  endingId: string;
  decisions: StoryRouteDecision[];
  clues: string[];
  steps: number;
  nodePath: string[];
}

export interface StoryEndingCoverage {
  id: string;
  reachable: boolean;
  entryNodes: string[];
}

export interface StoryAnalysis {
  reachableNodes: string[];
  unreachableNodes: string[];
  deadEnds: string[];
  endings: StoryEndingCoverage[];
  clueSources: Record<string, string[]>;
  unobtainableClues: string[];
}

export interface StoryRoutePlanningOptions {
  maxRoutes?: number;
  maxStates?: number;
  maxSteps?: number;
}

export interface StoryReplayResult {
  state: StoryState;
  nodePath: string[];
  steps: number;
  truncated: boolean;
}

const DEFAULT_MAX_ROUTES = 2;
const DEFAULT_MAX_STATES = 4_000;
const DEFAULT_MAX_STEPS = 300;

export function analyzeStorySpec(spec: StorySpec): StoryAnalysis {
  const graph = storyGraph(spec);
  const reachable = reachableNodeIds(spec, graph);
  const nodesById = new Map(spec.nodes.map((node) => [node.id, node]));
  const clueSources: Record<string, string[]> = {};
  for (const clue of spec.clues) clueSources[clue.id] = [];
  for (const node of spec.nodes) {
    for (const effect of node.effects ?? []) {
      if ('clue' in effect && clueSources[effect.clue]) clueSources[effect.clue]!.push(node.id);
    }
    if (node.type === 'choice') {
      for (const option of node.options) {
        for (const effect of option.effects ?? []) {
          if ('clue' in effect && clueSources[effect.clue]) clueSources[effect.clue]!.push(node.id);
        }
      }
    }
  }
  const granted = new Set<string>();
  for (const [clueId, sources] of Object.entries(clueSources)) {
    if (sources.some((nodeId) => reachable.has(nodeId))) granted.add(clueId);
  }
  const obtainable = new Set(granted);
  let changed = true;
  while (changed) {
    changed = false;
    for (const clue of spec.clues) {
      if (obtainable.has(clue.id)) continue;
      const requires = clue.requires ?? [];
      if (requires.length > 0 && requires.every((id) => obtainable.has(id))) {
        obtainable.add(clue.id);
        changed = true;
      }
    }
  }
  const endings: StoryEndingCoverage[] = spec.endings.map((ending) => {
    const entryNodes = spec.nodes
      .filter((node) => node.type === 'ending' && node.ending === ending.id)
      .map((node) => node.id);
    return {
      id: ending.id,
      entryNodes,
      reachable: entryNodes.some((nodeId) => reachable.has(nodeId)),
    };
  });
  return {
    reachableNodes: [...reachable].sort(),
    unreachableNodes: spec.nodes
      .map((node) => node.id)
      .filter((id) => !reachable.has(id))
      .sort(),
    deadEnds: spec.nodes
      .filter((node) => node.type !== 'ending' && (graph.get(node.id)?.size ?? 0) === 0)
      .map((node) => node.id)
      .sort(),
    endings,
    clueSources,
    unobtainableClues: spec.clues
      .map((clue) => clue.id)
      .filter((id) => !obtainable.has(id))
      .sort(),
  };
}

/**
 * Breadth-first exploration over (node, clues, vars, scene) states.
 *
 * The first route that reaches each ending wins, so the generated playtest is
 * the shortest path for that ending. Branching is capped so a pathological
 * spec cannot stall the harness.
 */
export function planStoryRoutes(
  spec: StorySpec,
  options: StoryRoutePlanningOptions = {},
): StoryRoutePlan[] {
  const maxRoutes = clampInteger(options.maxRoutes, DEFAULT_MAX_ROUTES, 1, Math.max(spec.endings.length, 1));
  const maxStates = clampInteger(options.maxStates, DEFAULT_MAX_STATES, 1, 20_000);
  const maxSteps = clampInteger(options.maxSteps, DEFAULT_MAX_STEPS, 1, 2_000);
  const nodesById = new Map<string, StoryNode>(spec.nodes.map((node) => [node.id, node]));
  const start = nodesById.get(spec.start);
  if (!start) return [];

  const initial = enterNode(spec, nodesById, createStoryState(spec), spec.start);
  const queue: { state: StoryState; decisions: StoryRouteDecision[]; path: string[]; steps: number }[] = [
    { state: initial, decisions: [], path: [initial.nodeId], steps: 0 },
  ];
  const seenStates = new Set<string>([stateKey(initial)]);
  const routes: StoryRoutePlan[] = [];
  const covered = new Set<string>();

  while (queue.length > 0 && routes.length < maxRoutes && seenStates.size <= maxStates) {
    const item = queue.shift()!;
    if (item.steps >= maxSteps) continue;
    const node = nodesById.get(item.state.nodeId);
    if (!node) continue;
    if (node.type === 'ending') {
      if (!covered.has(node.ending)) {
        covered.add(node.ending);
        routes.push({
          id: `route-${node.ending}`,
          endingId: node.ending,
          decisions: item.decisions,
          clues: [...item.state.clues].sort(),
          steps: item.steps,
          nodePath: item.path,
        });
      }
      continue;
    }
    for (const transition of nodeTransitions(spec, item.state, node)) {
      const nextState = enterNode(
        spec,
        nodesById,
        applyStoryEffects(spec, { ...item.state }, transition.effects),
        transition.next,
      );
      const key = stateKey(nextState);
      if (seenStates.has(key)) continue;
      seenStates.add(key);
      queue.push({
        state: nextState,
        decisions: transition.decision ? [...item.decisions, transition.decision] : item.decisions,
        path: [...item.path, nextState.nodeId],
        steps: item.steps + 1,
      });
    }
  }

  return orderRoutes(spec, routes);
}

/** Replay a planned route and return the final state; used by tests and gates. */
export function replayStoryRoute(
  spec: StorySpec,
  decisions: readonly StoryRouteDecision[],
  options: { maxSteps?: number } = {},
): StoryReplayResult {
  const maxSteps = clampInteger(options.maxSteps, DEFAULT_MAX_STEPS, 1, 2_000);
  const nodesById = new Map<string, StoryNode>(spec.nodes.map((node) => [node.id, node]));
  let state = enterNode(spec, nodesById, createStoryState(spec), spec.start);
  const nodePath = [state.nodeId];
  const pending = [...decisions];
  let steps = 0;
  let truncated = false;
  while (steps < maxSteps) {
    const node = nodesById.get(state.nodeId);
    if (!node || node.type === 'ending') break;
    const transition = nodeTransitions(spec, state, node).find((candidate) => matchesDecision(candidate, pending));
    if (!transition) {
      truncated = true;
      break;
    }
    if (transition.decision) {
      const index = pending.findIndex((decision) => matchesDecision(transition, [decision]));
      if (index >= 0) pending.splice(index, 1);
    }
    state = enterNode(spec, nodesById, applyStoryEffects(spec, state, transition.effects), transition.next);
    nodePath.push(state.nodeId);
    steps += 1;
  }
  return { state, nodePath, steps, truncated };
}

interface NodeTransition {
  next: string;
  decision?: StoryRouteDecision;
  effects?: Parameters<typeof applyStoryEffects>[2];
}

function nodeTransitions(
  spec: StorySpec,
  state: StoryState,
  node: StoryNode,
): NodeTransition[] {
  switch (node.type) {
    case 'scene':
    case 'dialogue':
    case 'inspect':
      return [{ next: node.next }];
    case 'choice':
      return node.options
        .filter((option) => !option.requires || evaluateStoryCondition(state, option.requires))
        .map((option) => ({
          next: option.next,
          decision: { nodeId: node.id, optionId: option.id },
          effects: option.effects,
        }));
    case 'present': {
      const holds = state.clues.includes(node.clue);
      const transitions: NodeTransition[] = [
        { next: node.onMismatch, decision: { nodeId: node.id, presentClue: null } },
      ];
      if (holds) {
        transitions.unshift({
          next: node.onMatch,
          decision: { nodeId: node.id, presentClue: node.clue },
        });
      }
      return transitions;
    }
    case 'branch':
      return [{ next: evaluateBranch(spec, state, node.cases, node.otherwise) }];
    case 'ending':
      return [];
    default:
      return [];
  }
}

function evaluateBranch(
  _spec: StorySpec,
  state: StoryState,
  cases: readonly { when: StoryCondition; next: string }[],
  otherwise: string,
): string {
  for (const item of cases) {
    if (evaluateStoryCondition(state, item.when)) return item.next;
  }
  return otherwise;
}

function enterNode(
  spec: StorySpec,
  nodesById: Map<string, StoryNode>,
  state: StoryState,
  nodeId: string,
): StoryState {
  const node = nodesById.get(nodeId);
  if (!node) return { ...state, nodeId };
  let next: StoryState = {
    ...state,
    nodeId,
    visited: state.visited.includes(nodeId) ? state.visited : [...state.visited, nodeId],
  };
  if (node.type === 'scene') next = { ...next, sceneId: node.scene };
  next = applyStoryEffects(spec, next, node.effects);
  if (node.type === 'ending') next = { ...next, endingId: node.ending };
  return next;
}

function matchesDecision(transition: NodeTransition, decisions: readonly StoryRouteDecision[]): boolean {
  if (!transition.decision) return true;
  return decisions.some((decision) =>
    decision.nodeId === transition.decision!.nodeId
    && (decision.optionId ?? null) === (transition.decision!.optionId ?? null)
    && (decision.presentClue ?? null) === (transition.decision!.presentClue ?? null));
}

function stateKey(state: StoryState): string {
  const vars = Object.keys(state.vars).sort().map((key) => [key, state.vars[key]]);
  return JSON.stringify([state.nodeId, state.sceneId, [...state.clues].sort(), vars]);
}

function orderRoutes(spec: StorySpec, routes: StoryRoutePlan[]): StoryRoutePlan[] {
  const hints = spec.playtest?.routeHints ?? [];
  const preferred = new Map<string, number>();
  hints.forEach((hint, index) => {
    if (hint.preferEnding && !preferred.has(hint.preferEnding)) preferred.set(hint.preferEnding, index);
  });
  return [...routes].sort((left, right) => {
    const leftRank = preferred.get(left.endingId) ?? Number.MAX_SAFE_INTEGER;
    const rightRank = preferred.get(right.endingId) ?? Number.MAX_SAFE_INTEGER;
    if (leftRank !== rightRank) return leftRank - rightRank;
    if (left.steps !== right.steps) return left.steps - right.steps;
    return left.endingId.localeCompare(right.endingId);
  });
}

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}
