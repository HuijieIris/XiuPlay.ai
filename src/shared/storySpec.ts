/**
 * StorySpec: the single source of truth for an interactive story game.
 *
 * The spec is deliberately data-only. It describes cast, scenes, clues,
 * variables, story nodes, branches and endings, and it never carries executable
 * code. Host-side validation, simulation, compilation and the runtime probe all
 * derive from this one document, which keeps Web and Godot on the same
 * semantics instead of asking an engine plugin to define them.
 *
 * This module is shared with the renderer, so it must stay free of Node APIs.
 */

/** Version of the StorySpec document written to `.noobi/story.json`. */
export const STORY_SPEC_SCHEMA_VERSION = 1 as const;

/** Hard budgets. They may only be tightened by callers, never raised. */
export const STORY_SPEC_LIMITS = Object.freeze({
  maxNodes: 120,
  maxCast: 6,
  maxScenes: 6,
  maxClues: 12,
  maxEndings: 4,
  minEndings: 2,
  maxChoicesPerNode: 6,
  maxDialogueChars: 600,
  maxTextChars: 12_000,
  maxSpecBytes: 128 * 1024,
});

export const STORY_DIMENSIONS = ['2d', '2.5d', '3d'] as const;
export type StoryDimension = (typeof STORY_DIMENSIONS)[number];

export const STORY_PERSPECTIVES = [
  'vn',
  'top-down',
  'point-click',
  'isometric',
  'first-person',
  'third-person',
] as const;
export type StoryPerspective = (typeof STORY_PERSPECTIVES)[number];

export const STORY_CAMERAS = ['fixed', 'rail', 'follow', 'free'] as const;
export type StoryCamera = (typeof STORY_CAMERAS)[number];

export const STORY_CAST_ROLES = ['protagonist', 'suspect', 'witness', 'npc', 'narrator'] as const;
export type StoryCastRole = (typeof STORY_CAST_ROLES)[number];

export const STORY_VARIABLE_TYPES = ['bool', 'int', 'string'] as const;
export type StoryVariableType = (typeof STORY_VARIABLE_TYPES)[number];

export const STORY_COMPARISONS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'] as const;
export type StoryComparison = (typeof STORY_COMPARISONS)[number];

export const STORY_PROP_SHAPES = ['box', 'cylinder', 'plane'] as const;
export type StoryPropShape = (typeof STORY_PROP_SHAPES)[number];

export const STORY_NODE_TYPES = [
  'scene',
  'dialogue',
  'choice',
  'inspect',
  'present',
  'branch',
  'ending',
] as const;
export type StoryNodeType = (typeof STORY_NODE_TYPES)[number];

export type StoryValue = string | number | boolean;

/**
 * A structured condition. There is intentionally no string expression syntax:
 * the same tree is evaluated by the host simulator, the Web runtime and the
 * Godot runtime, which is what makes automated acceptance meaningful.
 */
export type StoryCondition =
  | { all: readonly StoryCondition[] }
  | { any: readonly StoryCondition[] }
  | { not: StoryCondition }
  | { var: string; op: StoryComparison; value: StoryValue }
  | { clue: string }
  | { visited: string };

/** A side effect applied when a node is entered or a choice is taken. */
export type StoryEffect =
  | { set: string; value: StoryValue }
  | { add: string; value: number }
  | { clue: string }
  | { scene: string };

export interface StoryMeta {
  title: string;
  logline: string;
  genre: string;
  tone?: string;
  language: string;
  targetMinutes?: number;
}

export interface StoryPresentation {
  dimension: StoryDimension;
  perspective: StoryPerspective;
  artStyle: string;
  camera?: StoryCamera;
}

export interface StoryPortrait {
  base: string;
  expressions?: Readonly<Record<string, string>>;
}

export interface StoryModel3d {
  glb: string;
  clips?: Readonly<Record<string, string>>;
}

export interface StoryPersona {
  goal?: string;
  secret?: string;
  voice?: string;
}

export interface StoryRelationship {
  to: string;
  kind: string;
  value?: number;
}

export interface StoryCastMember {
  id: string;
  name: string;
  role: StoryCastRole;
  portrait?: StoryPortrait;
  model3d?: StoryModel3d;
  persona?: StoryPersona;
  relationships?: readonly StoryRelationship[];
}

export interface StoryProp {
  id: string;
  shape: StoryPropShape;
  size: readonly [number, number, number];
  at: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  color?: string;
  glb?: string;
}

export interface StoryInteractable {
  id: string;
  /** Prop or scene-local target id the player acts on. */
  target: string;
  /** Story node entered by the interaction. */
  node: string;
  label?: string;
}

export interface StoryScene {
  id: string;
  name: string;
  background?: string;
  layout?: {
    kind: 'room' | 'image';
    bounds?: readonly [number, number, number];
    spawn?: readonly [number, number, number];
  };
  props?: readonly StoryProp[];
  interactables?: readonly StoryInteractable[];
}

export interface StoryVariable {
  id: string;
  type: StoryVariableType;
  initial: StoryValue;
}

export interface StoryClue {
  id: string;
  name: string;
  description: string;
  requires?: readonly string[];
  proves?: readonly string[];
  asset?: string;
}

export interface StoryEnding {
  id: string;
  name: string;
  summary?: string;
}

interface StoryNodeBase {
  id: string;
  effects?: readonly StoryEffect[];
}

export interface StorySceneNode extends StoryNodeBase {
  type: 'scene';
  scene: string;
  next: string;
}

export interface StoryDialogueNode extends StoryNodeBase {
  type: 'dialogue';
  speaker?: string;
  text: string;
  next: string;
}

export interface StoryChoiceOption {
  id: string;
  text: string;
  requires?: StoryCondition;
  effects?: readonly StoryEffect[];
  next: string;
}

export interface StoryChoiceNode extends StoryNodeBase {
  type: 'choice';
  prompt?: string;
  options: readonly StoryChoiceOption[];
}

export interface StoryInspectNode extends StoryNodeBase {
  type: 'inspect';
  target: string;
  label?: string;
  next: string;
}

export interface StoryPresentNode extends StoryNodeBase {
  type: 'present';
  clue: string;
  target: string;
  onMatch: string;
  onMismatch: string;
}

export interface StoryBranchCase {
  when: StoryCondition;
  next: string;
}

export interface StoryBranchNode extends StoryNodeBase {
  type: 'branch';
  cases: readonly StoryBranchCase[];
  otherwise: string;
}

export interface StoryEndingNode extends StoryNodeBase {
  type: 'ending';
  ending: string;
}

export type StoryNode =
  | StorySceneNode
  | StoryDialogueNode
  | StoryChoiceNode
  | StoryInspectNode
  | StoryPresentNode
  | StoryBranchNode
  | StoryEndingNode;

export interface StoryPlaytestHints {
  routeHints?: readonly { id: string; preferEnding?: string }[];
}

export interface StorySpec {
  schemaVersion: typeof STORY_SPEC_SCHEMA_VERSION;
  start: string;
  meta: StoryMeta;
  presentation: StoryPresentation;
  cast: readonly StoryCastMember[];
  scenes: readonly StoryScene[];
  variables: readonly StoryVariable[];
  clues: readonly StoryClue[];
  nodes: readonly StoryNode[];
  endings: readonly StoryEnding[];
  playtest?: StoryPlaytestHints;
}

/** Mutable-by-copy runtime state. The runtime never mutates a spec. */
export interface StoryState {
  nodeId: string;
  sceneId: string | null;
  endingId: string | null;
  vars: Readonly<Record<string, StoryValue>>;
  clues: readonly string[];
  visited: readonly string[];
}

export type StorySpecIssueCode =
  | 'invalid-spec'
  | 'invalid-field'
  | 'invalid-id'
  | 'unknown-field'
  | 'duplicate-id'
  | 'missing-start'
  | 'unknown-reference'
  | 'unreachable-node'
  | 'unreachable-ending'
  | 'unused-ending'
  | 'dead-end'
  | 'empty-text'
  | 'invalid-choice-count'
  | 'clue-never-granted'
  | 'clue-requirement-unobtainable'
  | 'contradictory-condition'
  | 'budget-exceeded';

export interface StorySpecIssue {
  code: StorySpecIssueCode;
  /** Dotted path into the spec, e.g. `nodes[3].options[0].next`. */
  path: string;
  message: string;
}

export interface StorySpecValidation {
  ok: boolean;
  spec: StorySpec | null;
  issues: StorySpecIssue[];
}

const ID_PATTERN = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/u;
const MAX_ID_LENGTH = 64;

export function isStoryId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_ID_LENGTH && ID_PATTERN.test(value);
}

export function validateStorySpec(value: unknown): StorySpecValidation {
  const parser = new StorySpecParser();
  const spec = parser.parse(value);
  if (!spec) {
    return { ok: false, spec: null, issues: parser.issues };
  }
  validateStoryReferences(spec, parser);
  validateStoryBudgets(spec, parser);
  return { ok: parser.issues.length === 0, spec, issues: parser.issues };
}

export function isStorySpec(value: unknown): value is StorySpec {
  return validateStorySpec(value).ok;
}

export function createStoryState(spec: StorySpec): StoryState {
  const vars: Record<string, StoryValue> = {};
  for (const variable of spec.variables) vars[variable.id] = variable.initial;
  return { nodeId: spec.start, sceneId: null, endingId: null, vars, clues: [], visited: [] };
}

export function applyStoryEffects(
  spec: StorySpec,
  state: StoryState,
  effects: readonly StoryEffect[] | undefined,
): StoryState {
  if (!effects || effects.length === 0) return state;
  const vars: Record<string, StoryValue> = { ...state.vars };
  let clues: string[] = [...state.clues];
  let sceneId = state.sceneId;
  for (const effect of effects) {
    if ('set' in effect) {
      vars[effect.set] = effect.value;
    } else if ('add' in effect) {
      const current = vars[effect.add];
      vars[effect.add] = (typeof current === 'number' ? current : 0) + effect.value;
    } else if ('clue' in effect) {
      if (!clues.includes(effect.clue)) clues = [...clues, effect.clue];
    } else {
      sceneId = effect.scene;
    }
  }
  return { ...state, vars, clues, sceneId: sceneId ?? null };
}

export function evaluateStoryCondition(state: StoryState, condition: StoryCondition): boolean {
  if ('all' in condition) return condition.all.every((child) => evaluateStoryCondition(state, child));
  if ('any' in condition) return condition.any.some((child) => evaluateStoryCondition(state, child));
  if ('not' in condition) return !evaluateStoryCondition(state, condition.not);
  if ('clue' in condition) return state.clues.includes(condition.clue);
  if ('visited' in condition) return state.visited.includes(condition.visited);
  const current = state.vars[condition.var];
  switch (condition.op) {
    case 'eq': return current === condition.value;
    case 'ne': return current !== condition.value;
    case 'gt': return typeof current === 'number' && typeof condition.value === 'number' && current > condition.value;
    case 'gte': return typeof current === 'number' && typeof condition.value === 'number' && current >= condition.value;
    case 'lt': return typeof current === 'number' && typeof condition.value === 'number' && current < condition.value;
    case 'lte': return typeof current === 'number' && typeof condition.value === 'number' && current <= condition.value;
    default: return false;
  }
}

/** Stable byte size used by the budget gate. */
export function storySpecByteLength(spec: StorySpec): number {
  return new TextEncoder().encode(JSON.stringify(spec)).length;
}

/** Total authored text, used by the budget gate. */
export function storySpecTextLength(spec: StorySpec): number {
  let total = 0;
  for (const node of spec.nodes) {
    if (node.type === 'dialogue') total += node.text.length;
    if (node.type === 'choice') {
      total += node.prompt?.length ?? 0;
      for (const option of node.options) total += option.text.length;
    }
  }
  for (const clue of spec.clues) total += clue.description.length;
  return total;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

class StorySpecParser {
  readonly issues: StorySpecIssue[] = [];

  issue(code: StorySpecIssueCode, path: string, message: string): void {
    this.issues.push({ code, path, message });
  }

  parse(value: unknown): StorySpec | null {
    const root = asRecord(value);
    if (!root) {
      this.issue('invalid-spec', '$', 'StorySpec must be an object');
      return null;
    }
    this.rejectUnknown(root, '$', [
      'schemaVersion', 'start', 'meta', 'presentation', 'cast', 'scenes',
      'variables', 'clues', 'nodes', 'endings', 'playtest',
    ]);
    if (root.schemaVersion !== STORY_SPEC_SCHEMA_VERSION) {
      this.issue('invalid-field', 'schemaVersion', `schemaVersion must be ${STORY_SPEC_SCHEMA_VERSION}`);
      return null;
    }
    const start = readId(root.start, 'start', this);
    const meta = this.parseMeta(root.meta);
    const presentation = this.parsePresentation(root.presentation);
    const cast = this.parseList(root.cast, 'cast', (item, path) => this.parseCastMember(item, path));
    const scenes = this.parseList(root.scenes, 'scenes', (item, path) => this.parseScene(item, path));
    const variables = this.parseList(root.variables ?? [], 'variables', (item, path) => this.parseVariable(item, path));
    const clues = this.parseList(root.clues ?? [], 'clues', (item, path) => this.parseClue(item, path));
    const nodes = this.parseList(root.nodes, 'nodes', (item, path) => this.parseNode(item, path));
    const endings = this.parseList(root.endings, 'endings', (item, path) => this.parseEnding(item, path));
    const playtest = root.playtest === undefined ? undefined : this.parsePlaytest(root.playtest);
    if (!start || !meta || !presentation || !cast || !scenes || !variables || !clues || !nodes || !endings) {
      return null;
    }
    const ids = new Set<string>();
    for (const [label, items] of [
      ['cast', cast], ['scenes', scenes], ['variables', variables],
      ['clues', clues], ['nodes', nodes], ['endings', endings],
    ] as const) {
      for (const item of items) {
        const key = `${label}:${item.id}`;
        if (ids.has(key)) this.issue('duplicate-id', label, `Duplicate ${label} id: ${item.id}`);
        ids.add(key);
      }
    }
    return {
      schemaVersion: STORY_SPEC_SCHEMA_VERSION,
      start,
      meta,
      presentation,
      cast,
      scenes,
      variables,
      clues,
      nodes,
      endings,
      ...(playtest ? { playtest } : {}),
    };
  }

  parseMeta(value: unknown): StoryMeta | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', 'meta', 'meta must be an object');
      return null;
    }
    const title = readText(record.title, 'meta.title', this, { max: 120 });
    const logline = readText(record.logline, 'meta.logline', this, { max: 400 });
    const genre = readText(record.genre, 'meta.genre', this, { max: 64 });
    const language = readText(record.language, 'meta.language', this, { max: 32 });
    const tone = record.tone === undefined ? undefined : readText(record.tone, 'meta.tone', this, { max: 120 });
    const targetMinutes = record.targetMinutes === undefined
      ? undefined
      : readNumber(record.targetMinutes, 'meta.targetMinutes', this, { min: 1, max: 600 });
    if (!title || !logline || !genre || !language) return null;
    return { title, logline, genre, language, ...(tone ? { tone } : {}), ...(targetMinutes ? { targetMinutes } : {}) };
  }

  parsePresentation(value: unknown): StoryPresentation | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', 'presentation', 'presentation must be an object');
      return null;
    }
    const dimension = readEnum(record.dimension, STORY_DIMENSIONS, 'presentation.dimension', this);
    const perspective = readEnum(record.perspective, STORY_PERSPECTIVES, 'presentation.perspective', this);
    const artStyle = readText(record.artStyle, 'presentation.artStyle', this, { max: 120 });
    const camera = record.camera === undefined
      ? undefined
      : readEnum(record.camera, STORY_CAMERAS, 'presentation.camera', this);
    if (!dimension || !perspective || !artStyle) return null;
    return { dimension, perspective, artStyle, ...(camera ? { camera } : {}) };
  }

  parseCastMember(value: unknown, path: string): StoryCastMember | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', path, 'cast member must be an object');
      return null;
    }
    const id = readId(record.id, `${path}.id`, this);
    const name = readText(record.name, `${path}.name`, this, { max: 64 });
    const role = readEnum(record.role, STORY_CAST_ROLES, `${path}.role`, this);
    const portrait = record.portrait === undefined ? undefined : this.parsePortrait(record.portrait, `${path}.portrait`);
    const model3d = record.model3d === undefined ? undefined : this.parseModel3d(record.model3d, `${path}.model3d`);
    const persona = record.persona === undefined ? undefined : this.parsePersona(record.persona, `${path}.persona`);
    const relationships = record.relationships === undefined
      ? undefined
      : this.parseList(record.relationships, `${path}.relationships`, (item, itemPath) => this.parseRelationship(item, itemPath));
    if (!id || !name || !role) return null;
    return {
      id, name, role,
      ...(portrait ? { portrait } : {}),
      ...(model3d ? { model3d } : {}),
      ...(persona ? { persona } : {}),
      ...(relationships ? { relationships } : {}),
    };
  }

  parsePortrait(value: unknown, path: string): StoryPortrait | null {
    const record = asRecord(value);
    if (!record) return null;
    const base = readText(record.base, `${path}.base`, this, { max: 512 });
    const expressions = record.expressions === undefined
      ? undefined
      : readStringRecord(record.expressions, `${path}.expressions`, this);
    return base ? { base, ...(expressions ? { expressions } : {}) } : null;
  }

  parseModel3d(value: unknown, path: string): StoryModel3d | null {
    const record = asRecord(value);
    if (!record) return null;
    const glb = readText(record.glb, `${path}.glb`, this, { max: 512 });
    const clips = record.clips === undefined ? undefined : readStringRecord(record.clips, `${path}.clips`, this);
    return glb ? { glb, ...(clips ? { clips } : {}) } : null;
  }

  parsePersona(value: unknown, path: string): StoryPersona | null {
    const record = asRecord(value);
    if (!record) return null;
    const goal = record.goal === undefined ? undefined : readText(record.goal, `${path}.goal`, this, { max: 400 });
    const secret = record.secret === undefined ? undefined : readText(record.secret, `${path}.secret`, this, { max: 400 });
    const voice = record.voice === undefined ? undefined : readText(record.voice, `${path}.voice`, this, { max: 200 });
    return { ...(goal ? { goal } : {}), ...(secret ? { secret } : {}), ...(voice ? { voice } : {}) };
  }

  parseRelationship(value: unknown, path: string): StoryRelationship | null {
    const record = asRecord(value);
    if (!record) return null;
    const to = readId(record.to, `${path}.to`, this);
    const kind = readText(record.kind, `${path}.kind`, this, { max: 64 });
    const amount = record.value === undefined ? undefined : readNumber(record.value, `${path}.value`, this, { min: -10, max: 10 });
    return to && kind ? { to, kind, ...(amount == null ? {} : { value: amount }) } : null;
  }

  parseScene(value: unknown, path: string): StoryScene | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', path, 'scene must be an object');
      return null;
    }
    const id = readId(record.id, `${path}.id`, this);
    const name = readText(record.name, `${path}.name`, this, { max: 64 });
    const background = record.background === undefined ? undefined : readText(record.background, `${path}.background`, this, { max: 512 });
    const layout = record.layout === undefined ? undefined : this.parseLayout(record.layout, `${path}.layout`);
    const props = record.props === undefined
      ? undefined
      : this.parseList(record.props, `${path}.props`, (item, itemPath) => this.parseProp(item, itemPath));
    const interactables = record.interactables === undefined
      ? undefined
      : this.parseList(record.interactables, `${path}.interactables`, (item, itemPath) => this.parseInteractable(item, itemPath));
    if (!id || !name) return null;
    return {
      id, name,
      ...(background ? { background } : {}),
      ...(layout ? { layout } : {}),
      ...(props ? { props } : {}),
      ...(interactables ? { interactables } : {}),
    };
  }

  parseLayout(value: unknown, path: string): NonNullable<StoryScene['layout']> | null {
    const record = asRecord(value);
    if (!record) return null;
    const kind = readEnum(record.kind, ['room', 'image'] as const, `${path}.kind`, this);
    const bounds = record.bounds === undefined ? undefined : readVector3(record.bounds, `${path}.bounds`, this);
    const spawn = record.spawn === undefined ? undefined : readVector3(record.spawn, `${path}.spawn`, this);
    return kind ? { kind, ...(bounds ? { bounds } : {}), ...(spawn ? { spawn } : {}) } : null;
  }

  parseProp(value: unknown, path: string): StoryProp | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const shape = readEnum(record.shape, STORY_PROP_SHAPES, `${path}.shape`, this);
    const size = readVector3(record.size, `${path}.size`, this);
    const at = readVector3(record.at, `${path}.at`, this);
    const rotation = record.rotation === undefined ? undefined : readVector3(record.rotation, `${path}.rotation`, this);
    const color = record.color === undefined ? undefined : readText(record.color, `${path}.color`, this, { max: 32 });
    const glb = record.glb === undefined ? undefined : readText(record.glb, `${path}.glb`, this, { max: 512 });
    if (!id || !shape || !size || !at) return null;
    return {
      id, shape, size, at,
      ...(rotation ? { rotation } : {}),
      ...(color ? { color } : {}),
      ...(glb ? { glb } : {}),
    };
  }

  parseInteractable(value: unknown, path: string): StoryInteractable | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const target = readText(record.target, `${path}.target`, this, { max: 64 });
    const node = readId(record.node, `${path}.node`, this);
    const label = record.label === undefined ? undefined : readText(record.label, `${path}.label`, this, { max: 64 });
    return id && target && node ? { id, target, node, ...(label ? { label } : {}) } : null;
  }

  parseVariable(value: unknown, path: string): StoryVariable | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const type = readEnum(record.type, STORY_VARIABLE_TYPES, `${path}.type`, this);
    if (!id || !type) return null;
    if (!isStoryValue(record.initial) || (type === 'int' ? !Number.isInteger(record.initial) : typeof record.initial !== type)) {
      this.issue('invalid-field', `${path}.initial`, `initial must be a ${type}`);
      return null;
    }
    return { id, type, initial: record.initial };
  }

  parseClue(value: unknown, path: string): StoryClue | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const name = readText(record.name, `${path}.name`, this, { max: 64 });
    const description = readText(record.description, `${path}.description`, this, { max: 600 });
    const requires = record.requires === undefined
      ? undefined
      : this.parseIdList(record.requires, `${path}.requires`);
    const proves = record.proves === undefined ? undefined : this.parseIdList(record.proves, `${path}.proves`);
    const asset = record.asset === undefined ? undefined : readText(record.asset, `${path}.asset`, this, { max: 512 });
    if (!id || !name || !description) return null;
    return {
      id, name, description,
      ...(requires ? { requires } : {}),
      ...(proves ? { proves } : {}),
      ...(asset ? { asset } : {}),
    };
  }

  parseEnding(value: unknown, path: string): StoryEnding | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const name = readText(record.name, `${path}.name`, this, { max: 64 });
    const summary = record.summary === undefined ? undefined : readText(record.summary, `${path}.summary`, this, { max: 400 });
    return id && name ? { id, name, ...(summary ? { summary } : {}) } : null;
  }

  parseNode(value: unknown, path: string): StoryNode | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', path, 'node must be an object');
      return null;
    }
    const id = readId(record.id, `${path}.id`, this);
    const type = readEnum(record.type, STORY_NODE_TYPES, `${path}.type`, this);
    const effects = record.effects === undefined ? undefined : this.parseEffects(record.effects, `${path}.effects`);
    if (!id || !type) return null;
    const base = { id, ...(effects ? { effects } : {}) };
    switch (type) {
      case 'scene': {
        const scene = readId(record.scene, `${path}.scene`, this);
        const next = readId(record.next, `${path}.next`, this);
        return scene && next ? { ...base, type, scene, next } : null;
      }
      case 'dialogue': {
        const text = readText(record.text, `${path}.text`, this, { max: STORY_SPEC_LIMITS.maxDialogueChars });
        const next = readId(record.next, `${path}.next`, this);
        const speaker = record.speaker === undefined ? undefined : readId(record.speaker, `${path}.speaker`, this);
        return text && next ? { ...base, type, text, next, ...(speaker ? { speaker } : {}) } : null;
      }
      case 'choice': {
        const prompt = record.prompt === undefined ? undefined : readText(record.prompt, `${path}.prompt`, this, { max: 300 });
        const options = this.parseList(record.options, `${path}.options`, (item, itemPath) => this.parseOption(item, itemPath));
        if (!options) return null;
        if (options.length < 2 || options.length > STORY_SPEC_LIMITS.maxChoicesPerNode) {
          this.issue('invalid-choice-count', `${path}.options`, `choice nodes need 2-${STORY_SPEC_LIMITS.maxChoicesPerNode} options`);
          return null;
        }
        const optionIds = new Set<string>();
        for (const option of options) {
          if (optionIds.has(option.id)) this.issue('duplicate-id', `${path}.options`, `Duplicate option id: ${option.id}`);
          optionIds.add(option.id);
        }
        return { ...base, type, options, ...(prompt ? { prompt } : {}) };
      }
      case 'inspect': {
        const target = readText(record.target, `${path}.target`, this, { max: 64 });
        const next = readId(record.next, `${path}.next`, this);
        const label = record.label === undefined ? undefined : readText(record.label, `${path}.label`, this, { max: 64 });
        return target && next ? { ...base, type, target, next, ...(label ? { label } : {}) } : null;
      }
      case 'present': {
        const clue = readId(record.clue, `${path}.clue`, this);
        const target = readText(record.target, `${path}.target`, this, { max: 64 });
        const onMatch = readId(record.onMatch, `${path}.onMatch`, this);
        const onMismatch = readId(record.onMismatch, `${path}.onMismatch`, this);
        return clue && target && onMatch && onMismatch ? { ...base, type, clue, target, onMatch, onMismatch } : null;
      }
      case 'branch': {
        const cases = this.parseList(record.cases, `${path}.cases`, (item, itemPath) => this.parseBranchCase(item, itemPath));
        const otherwise = readId(record.otherwise, `${path}.otherwise`, this);
        if (!cases || !otherwise) return null;
        if (cases.length === 0) {
          this.issue('invalid-field', `${path}.cases`, 'branch needs at least one case');
          return null;
        }
        return { ...base, type, cases, otherwise };
      }
      case 'ending': {
        const ending = readId(record.ending, `${path}.ending`, this);
        return ending ? { ...base, type, ending } : null;
      }
      default:
        return null;
    }
  }

  parseOption(value: unknown, path: string): StoryChoiceOption | null {
    const record = asRecord(value);
    if (!record) return null;
    const id = readId(record.id, `${path}.id`, this);
    const text = readText(record.text, `${path}.text`, this, { max: 200 });
    const next = readId(record.next, `${path}.next`, this);
    const requires = record.requires === undefined ? undefined : this.parseCondition(record.requires, `${path}.requires`);
    const effects = record.effects === undefined ? undefined : this.parseEffects(record.effects, `${path}.effects`);
    return id && text && next
      ? { id, text, next, ...(requires ? { requires } : {}), ...(effects ? { effects } : {}) }
      : null;
  }

  parseBranchCase(value: unknown, path: string): StoryBranchCase | null {
    const record = asRecord(value);
    if (!record) return null;
    const when = this.parseCondition(record.when, `${path}.when`);
    const next = readId(record.next, `${path}.next`, this);
    return when && next ? { when, next } : null;
  }

  parseCondition(value: unknown, path: string): StoryCondition | null {
    const record = asRecord(value);
    if (!record) {
      this.issue('invalid-field', path, 'condition must be an object');
      return null;
    }
    const keys = Object.keys(record);
    if (keys.length !== 1 && !(keys.length === 3 && keys.includes('var') && keys.includes('op') && keys.includes('value'))) {
      this.issue('invalid-field', path, 'condition must have exactly one operator');
      return null;
    }
    const key = keys.length === 3 ? 'var' : keys[0]!;
    if (key === 'all' || key === 'any') {
      const list = this.parseList(record[key], `${path}.${key}`, (item, itemPath) => this.parseCondition(item, itemPath));
      if (!list || list.length === 0) {
        this.issue('invalid-field', `${path}.${key}`, `${key} needs at least one condition`);
        return null;
      }
      return key === 'all' ? { all: list } : { any: list };
    }
    if (key === 'not') {
      const inner = this.parseCondition(record.not, `${path}.not`);
      return inner ? { not: inner } : null;
    }
    if (key === 'clue' || key === 'visited') {
      const id = readId(record[key], `${path}.${key}`, this);
      return id ? ({ [key]: id } as StoryCondition) : null;
    }
    if (key === 'var') {
      const variable = readId(record.var, `${path}.var`, this);
      const op = readEnum(record.op, STORY_COMPARISONS, `${path}.op`, this);
      const comparisonValue = record.value;
      if (!variable || !op || !isStoryValue(comparisonValue)) {
        if (!isStoryValue(comparisonValue)) this.issue('invalid-field', `${path}.value`, 'condition value must be a string, number or boolean');
        return null;
      }
      return { var: variable, op, value: comparisonValue };
    }
    this.issue('invalid-field', path, `Unknown condition operator: ${key}`);
    return null;
  }

  parseEffects(value: unknown, path: string): StoryEffect[] | null {
    const list = this.parseList(value, path, (item, itemPath) => this.parseEffect(item, itemPath));
    return list && list.length > 0 ? list : list;
  }

  parseEffect(value: unknown, path: string): StoryEffect | null {
    const record = asRecord(value);
    if (!record) return null;
    const keys = Object.keys(record);
    if (keys.length !== 1 && !(keys.length === 2 && keys.includes('value') && (keys.includes('set') || keys.includes('add')))) {
      this.issue('invalid-field', path, 'effect must have exactly one operator');
      return null;
    }
    const key = keys.find((field) => field !== 'value');
    if (key === 'set') {
      const id = readId(record.set, `${path}.set`, this);
      if (!id) return null;
      if (!isStoryValue(record.value)) {
        this.issue('invalid-field', `${path}.value`, 'set value must be a string, number or boolean');
        return null;
      }
      return { set: id, value: record.value };
    }
    if (key === 'add') {
      const id = readId(record.add, `${path}.add`, this);
      const amount = readNumber(record.value, `${path}.value`, this, { min: -1000, max: 1000 });
      return id && amount !== null ? { add: id, value: amount } : null;
    }
    if (key === 'clue') {
      const id = readId(record.clue, `${path}.clue`, this);
      return id ? { clue: id } : null;
    }
    if (key === 'scene') {
      const id = readId(record.scene, `${path}.scene`, this);
      return id ? { scene: id } : null;
    }
    this.issue('invalid-field', path, `Unknown effect: ${key}`);
    return null;
  }

  parsePlaytest(value: unknown): StoryPlaytestHints | undefined {
    const record = asRecord(value);
    if (!record) return undefined;
    const routeHints = record.routeHints === undefined
      ? undefined
      : this.parseList(record.routeHints, 'playtest.routeHints', (item, itemPath) => {
        const hint = asRecord(item);
        if (!hint) return null;
        const id = readId(hint.id, `${itemPath}.id`, this);
        const preferEnding = hint.preferEnding === undefined
          ? undefined
          : readId(hint.preferEnding, `${itemPath}.preferEnding`, this);
        return id ? { id, ...(preferEnding ? { preferEnding } : {}) } : null;
      });
    return routeHints ? { routeHints } : {};
  }

  parseIdList(value: unknown, path: string): string[] | null {
    if (!Array.isArray(value)) {
      this.issue('invalid-field', path, 'must be an array of ids');
      return null;
    }
    const ids: string[] = [];
    value.forEach((item, index) => {
      const id = readId(item, `${path}[${index}]`, this);
      if (id) ids.push(id);
    });
    return ids;
  }

  parseList<T>(value: unknown, path: string, parse: (item: unknown, itemPath: string) => T | null): T[] | null {
    if (!Array.isArray(value)) {
      this.issue('invalid-field', path, 'must be an array');
      return null;
    }
    const parsed: T[] = [];
    value.forEach((item, index) => {
      const result = parse(item, `${path}[${index}]`);
      if (result) parsed.push(result);
    });
    return parsed;
  }

  rejectUnknown(record: Record<string, unknown>, path: string, allowed: readonly string[]): void {
    const allowedSet = new Set(allowed);
    for (const key of Object.keys(record)) {
      if (!allowedSet.has(key)) this.issue('unknown-field', `${path}.${key}`, `Unknown field: ${key}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Reference and graph validation
// ---------------------------------------------------------------------------

function validateStoryReferences(spec: StorySpec, parser: StorySpecParser): void {
  const nodeIds = new Set(spec.nodes.map((node) => node.id));
  const sceneIds = new Set(spec.scenes.map((scene) => scene.id));
  const castIds = new Set(spec.cast.map((member) => member.id));
  const clueIds = new Set(spec.clues.map((clue) => clue.id));
  const variableIds = new Set(spec.variables.map((variable) => variable.id));
  const endingIds = new Set(spec.endings.map((ending) => ending.id));

  if (!nodeIds.has(spec.start)) {
    parser.issue('missing-start', 'start', `Start node does not exist: ${spec.start}`);
  }
  if (spec.endings.length < STORY_SPEC_LIMITS.minEndings || spec.endings.length > STORY_SPEC_LIMITS.maxEndings) {
    parser.issue('budget-exceeded', 'endings', `endings must be between ${STORY_SPEC_LIMITS.minEndings} and ${STORY_SPEC_LIMITS.maxEndings}`);
  }

  for (const member of spec.cast) {
    for (const relationship of member.relationships ?? []) {
      if (!castIds.has(relationship.to)) {
        parser.issue('unknown-reference', `cast.${member.id}.relationships`, `Unknown cast member: ${relationship.to}`);
      }
    }
  }

  for (const scene of spec.scenes) {
    for (const interactable of scene.interactables ?? []) {
      if (!nodeIds.has(interactable.node)) {
        parser.issue('unknown-reference', `scenes.${scene.id}.interactables.${interactable.id}`, `Unknown node: ${interactable.node}`);
      }
    }
  }

  for (const clue of spec.clues) {
    for (const required of clue.requires ?? []) {
      if (!clueIds.has(required)) {
        parser.issue('unknown-reference', `clues.${clue.id}.requires`, `Unknown clue: ${required}`);
      }
    }
  }

  const endingsUsed = new Set<string>();
  for (const node of spec.nodes) {
    const path = `nodes.${node.id}`;
    validateEffects(node.effects, path, spec, parser, { variableIds, clueIds, sceneIds });
    switch (node.type) {
      case 'scene':
        if (!sceneIds.has(node.scene)) parser.issue('unknown-reference', path, `Unknown scene: ${node.scene}`);
        requireNode(node.next, nodeIds, `${path}.next`, parser);
        break;
      case 'dialogue':
        if (node.speaker && !castIds.has(node.speaker)) parser.issue('unknown-reference', path, `Unknown speaker: ${node.speaker}`);
        if (!node.text.trim()) parser.issue('empty-text', `${path}.text`, 'dialogue text must not be empty');
        requireNode(node.next, nodeIds, `${path}.next`, parser);
        break;
      case 'choice':
        node.options.forEach((option, index) => {
          requireNode(option.next, nodeIds, `${path}.options[${index}].next`, parser);
          if (!option.text.trim()) parser.issue('empty-text', `${path}.options[${index}].text`, 'option text must not be empty');
          if (option.requires) validateCondition(option.requires, `${path}.options[${index}].requires`, spec, parser);
          validateEffects(option.effects, `${path}.options[${index}]`, spec, parser, { variableIds, clueIds, sceneIds });
        });
        break;
      case 'inspect':
        requireNode(node.next, nodeIds, `${path}.next`, parser);
        break;
      case 'present':
        if (!clueIds.has(node.clue)) parser.issue('unknown-reference', path, `Unknown clue: ${node.clue}`);
        requireNode(node.onMatch, nodeIds, `${path}.onMatch`, parser);
        requireNode(node.onMismatch, nodeIds, `${path}.onMismatch`, parser);
        break;
      case 'branch':
        node.cases.forEach((item, index) => {
          requireNode(item.next, nodeIds, `${path}.cases[${index}].next`, parser);
          validateCondition(item.when, `${path}.cases[${index}].when`, spec, parser);
        });
        requireNode(node.otherwise, nodeIds, `${path}.otherwise`, parser);
        break;
      case 'ending':
        if (!endingIds.has(node.ending)) {
          parser.issue('unknown-reference', path, `Unknown ending: ${node.ending}`);
        } else {
          endingsUsed.add(node.ending);
        }
        break;
      default:
        break;
    }
  }
  for (const ending of spec.endings) {
    if (!endingsUsed.has(ending.id)) {
      parser.issue('unused-ending', `endings.${ending.id}`, `Ending is never referenced by an ending node: ${ending.id}`);
    }
  }

  const graph = storyGraph(spec);
  const reachable = reachableNodeIds(spec, graph);
  for (const node of spec.nodes) {
    if (!reachable.has(node.id)) {
      parser.issue('unreachable-node', `nodes.${node.id}`, `Node is unreachable from start: ${node.id}`);
    }
    if (node.type !== 'ending' && (graph.get(node.id)?.size ?? 0) === 0) {
      parser.issue('dead-end', `nodes.${node.id}`, `Node has no outgoing transition: ${node.id}`);
    }
  }
  for (const ending of spec.endings) {
    const nodes = spec.nodes.filter((node) => node.type === 'ending' && node.ending === ending.id);
    if (nodes.length === 0 || !nodes.some((node) => reachable.has(node.id))) {
      parser.issue('unreachable-ending', `endings.${ending.id}`, `Ending is not reachable: ${ending.id}`);
    }
  }
  validateClueObtainability(spec, reachable, parser);
  validateConditionsConsistency(spec, parser);
}

function requireNode(id: string, nodeIds: Set<string>, path: string, parser: StorySpecParser): void {
  if (!nodeIds.has(id)) parser.issue('unknown-reference', path, `Unknown node: ${id}`);
}

function validateEffects(
  effects: readonly StoryEffect[] | undefined,
  path: string,
  _spec: StorySpec,
  parser: StorySpecParser,
  ids: { variableIds: Set<string>; clueIds: Set<string>; sceneIds: Set<string> },
): void {
  for (const effect of effects ?? []) {
    if ('set' in effect || 'add' in effect) {
      const id = 'set' in effect ? effect.set : effect.add;
      if (!ids.variableIds.has(id)) parser.issue('unknown-reference', path, `Unknown variable: ${id}`);
      if ('add' in effect) {
        const variable = _spec.variables.find((item) => item.id === id);
        if (variable && variable.type !== 'int') parser.issue('invalid-field', path, `add requires an int variable: ${id}`);
      }
      if ('set' in effect) {
        const variable = _spec.variables.find((item) => item.id === id);
        if (variable && typeof effect.value !== variable.type) {
          parser.issue('invalid-field', path, `set value type does not match ${variable.type}: ${id}`);
        }
      }
    } else if ('clue' in effect) {
      if (!ids.clueIds.has(effect.clue)) parser.issue('unknown-reference', path, `Unknown clue: ${effect.clue}`);
    } else if (!ids.sceneIds.has(effect.scene)) {
      parser.issue('unknown-reference', path, `Unknown scene: ${effect.scene}`);
    }
  }
}

function validateCondition(
  condition: StoryCondition,
  path: string,
  spec: StorySpec,
  parser: StorySpecParser,
): void {
  if ('all' in condition) {
    condition.all.forEach((child, index) => validateCondition(child, `${path}.all[${index}]`, spec, parser));
    return;
  }
  if ('any' in condition) {
    condition.any.forEach((child, index) => validateCondition(child, `${path}.any[${index}]`, spec, parser));
    return;
  }
  if ('not' in condition) {
    validateCondition(condition.not, `${path}.not`, spec, parser);
    return;
  }
  if ('clue' in condition) {
    if (!spec.clues.some((clue) => clue.id === condition.clue)) {
      parser.issue('unknown-reference', path, `Unknown clue: ${condition.clue}`);
    }
    return;
  }
  if ('visited' in condition) {
    if (!spec.nodes.some((node) => node.id === condition.visited)) {
      parser.issue('unknown-reference', path, `Unknown visited node: ${condition.visited}`);
    }
    return;
  }
  const variable = spec.variables.find((item) => item.id === condition.var);
  if (!variable) {
    parser.issue('unknown-reference', path, `Unknown variable: ${condition.var}`);
    return;
  }
  if (typeof condition.value !== variable.type) {
    parser.issue('invalid-field', path, `Condition value type does not match ${variable.type}: ${condition.var}`);
  }
  if ((condition.op === 'gt' || condition.op === 'gte' || condition.op === 'lt' || condition.op === 'lte')
    && variable.type !== 'int') {
    parser.issue('invalid-field', path, `Comparison ${condition.op} requires an int variable: ${condition.var}`);
  }
}

/** Graph edges used for reachability and dead-end checks. */
export function storyGraph(spec: StorySpec): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>();
  const add = (from: string, to: string): void => {
    const edges = graph.get(from) ?? new Set<string>();
    edges.add(to);
    graph.set(from, edges);
  };
  const scenesById = new Map(spec.scenes.map((scene) => [scene.id, scene]));
  for (const node of spec.nodes) {
    switch (node.type) {
      case 'scene': {
        add(node.id, node.next);
        for (const interactable of scenesById.get(node.scene)?.interactables ?? []) {
          add(node.id, interactable.node);
        }
        break;
      }
      case 'dialogue':
      case 'inspect':
        add(node.id, node.next);
        break;
      case 'choice':
        for (const option of node.options) add(node.id, option.next);
        break;
      case 'present':
        add(node.id, node.onMatch);
        add(node.id, node.onMismatch);
        break;
      case 'branch':
        for (const item of node.cases) add(node.id, item.next);
        add(node.id, node.otherwise);
        break;
      case 'ending':
        break;
    }
  }
  return graph;
}

export function reachableNodeIds(spec: StorySpec, graph = storyGraph(spec)): Set<string> {
  const reached = new Set<string>();
  const queue = [spec.start];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reached.has(current)) continue;
    reached.add(current);
    for (const next of graph.get(current) ?? []) {
      if (!reached.has(next)) queue.push(next);
    }
  }
  return reached;
}

function validateClueObtainability(
  spec: StorySpec,
  reachable: Set<string>,
  parser: StorySpecParser,
): void {
  const granted = new Set<string>();
  for (const node of spec.nodes) {
    if (!reachable.has(node.id)) continue;
    for (const effect of node.effects ?? []) if ('clue' in effect) granted.add(effect.clue);
    if (node.type === 'choice') {
      for (const option of node.options) {
        for (const effect of option.effects ?? []) if ('clue' in effect) granted.add(effect.clue);
      }
    }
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
  for (const clue of spec.clues) {
    if (!obtainable.has(clue.id) && !granted.has(clue.id)) {
      parser.issue('clue-never-granted', `clues.${clue.id}`, `Clue is never granted by a reachable node: ${clue.id}`);
    } else if (!obtainable.has(clue.id)) {
      const missing = (clue.requires ?? []).filter((id) => !obtainable.has(id));
      parser.issue('clue-requirement-unobtainable', `clues.${clue.id}`, `Clue requirements are unobtainable: ${missing.join(', ')}`);
    }
  }
}

function validateConditionsConsistency(spec: StorySpec, parser: StorySpecParser): void {
  for (const node of spec.nodes) {
    if (node.type === 'choice') {
      node.options.forEach((option, index) => {
        if (!option.requires) return;
        const contradiction = findContradiction(option.requires);
        if (contradiction) {
          parser.issue('contradictory-condition', `nodes.${node.id}.options[${index}].requires`, contradiction);
        }
      });
    }
    if (node.type === 'branch') {
      node.cases.forEach((item, index) => {
        const contradiction = findContradiction(item.when);
        if (contradiction) {
          parser.issue('contradictory-condition', `nodes.${node.id}.cases[${index}].when`, contradiction);
        }
      });
    }
  }
}

interface ConditionLiteral {
  kind: 'clue' | 'visited' | 'equals' | 'range';
  id: string;
  positive: boolean;
  value?: StoryValue;
  op?: 'gt' | 'gte' | 'lt' | 'lte';
  number?: number;
}

/**
 * Conservative contradiction detection over `all`/`not` nodes. `any` branches
 * are checked independently so an impossible alternative does not fail the
 * whole spec.
 */
export function findContradiction(condition: StoryCondition): string | null {
  const literals = collectLiterals(condition);
  for (let i = 0; i < literals.length; i += 1) {
    const left = literals[i]!;
    for (let j = i + 1; j < literals.length; j += 1) {
      const right = literals[j]!;
      const conflict = literalConflict(left, right);
      if (conflict) return conflict;
    }
  }
  return null;
}

function collectLiterals(condition: StoryCondition, negated = false): ConditionLiteral[] {
  if ('all' in condition) return condition.all.flatMap((child) => collectLiterals(child, negated));
  if ('any' in condition) {
    // Any alternative may satisfy the condition, so only report a conflict when
    // every branch is individually contradictory.
    return [];
  }
  if ('not' in condition) return collectLiterals(condition.not, !negated);
  if ('clue' in condition) return [{ kind: 'clue', id: condition.clue, positive: !negated }];
  if ('visited' in condition) return [{ kind: 'visited', id: condition.visited, positive: !negated }];
  if (condition.op === 'eq' || condition.op === 'ne') {
    return [{
      kind: 'equals',
      id: condition.var,
      positive: condition.op === 'eq' ? !negated : negated,
      value: condition.value,
    }];
  }
  return [{
    kind: 'range',
    id: condition.var,
    positive: !negated,
    op: condition.op,
    number: typeof condition.value === 'number' ? condition.value : Number.NaN,
  }];
}

function literalConflict(left: ConditionLiteral, right: ConditionLiteral): string | null {
  if (left.kind !== right.kind || left.id !== right.id) return null;
  if (left.kind === 'clue' || left.kind === 'visited') {
    return left.positive !== right.positive ? `Condition requires ${left.id} both present and absent` : null;
  }
  if (left.kind === 'equals') {
    if (left.positive && right.positive && left.value !== right.value) {
      return `Condition requires two different values for ${left.id}`;
    }
    if (left.positive !== right.positive && left.value === right.value) {
      return `Condition requires ${left.id} both equal to and different from ${String(left.value)}`;
    }
    return null;
  }
  if (!left.positive || !right.positive) return null;
  return rangeConflict(left, right);
}

function rangeConflict(left: ConditionLiteral, right: ConditionLiteral): string | null {
  if (!Number.isFinite(left.number) || !Number.isFinite(right.number)) return null;
  const lower = isLowerBound(left.op) ? left : isLowerBound(right.op) ? right : null;
  const upper = isUpperBound(left.op) ? left : isUpperBound(right.op) ? right : null;
  if (!lower || !upper) return null;
  const lowerValue = lower.number!;
  const upperValue = upper.number!;
  const lowerExclusive = lower.op === 'gt';
  const upperExclusive = upper.op === 'lt';
  if (lowerValue > upperValue) return `Condition cannot satisfy ${lower.id} both >= ${lowerValue} and <= ${upperValue}`;
  if (lowerValue === upperValue && (lowerExclusive || upperExclusive)) {
    return `Condition cannot satisfy ${lower.id} both > and < ${lowerValue}`;
  }
  return null;
}

function isLowerBound(op: string | undefined): boolean {
  return op === 'gt' || op === 'gte';
}

function isUpperBound(op: string | undefined): boolean {
  return op === 'lt' || op === 'lte';
}

function validateStoryBudgets(spec: StorySpec, parser: StorySpecParser): void {
  const limits = STORY_SPEC_LIMITS;
  const checks: [number, number, string][] = [
    [spec.nodes.length, limits.maxNodes, 'nodes'],
    [spec.cast.length, limits.maxCast, 'cast'],
    [spec.scenes.length, limits.maxScenes, 'scenes'],
    [spec.clues.length, limits.maxClues, 'clues'],
    [spec.endings.length, limits.maxEndings, 'endings'],
    [storySpecTextLength(spec), limits.maxTextChars, 'text length'],
    [storySpecByteLength(spec), limits.maxSpecBytes, 'byte size'],
  ];
  for (const [actual, limit, label] of checks) {
    if (actual > limit) {
      parser.issue('budget-exceeded', label, `${label} exceeds the limit: ${actual} > ${limit}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function isStoryValue(value: unknown): value is StoryValue {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function readId(value: unknown, path: string, parser: StorySpecParser): string | null {
  if (!isStoryId(value)) {
    parser.issue('invalid-id', path, 'id must match ^[a-z][a-z0-9]*([-_][a-z0-9]+)*$ and be <= 64 chars');
    return null;
  }
  return value;
}

function readText(
  value: unknown,
  path: string,
  parser: StorySpecParser,
  options: { max: number },
): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    parser.issue('invalid-field', path, 'must be a non-empty string');
    return null;
  }
  if (value.length > options.max) {
    parser.issue('budget-exceeded', path, `text exceeds ${options.max} characters`);
    return null;
  }
  return value;
}

function readNumber(
  value: unknown,
  path: string,
  parser: StorySpecParser,
  options: { min: number; max: number },
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < options.min || value > options.max) {
    parser.issue('invalid-field', path, `must be a number between ${options.min} and ${options.max}`);
    return null;
  }
  return value;
}

function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  parser: StorySpecParser,
): T | null {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    parser.issue('invalid-field', path, `must be one of: ${allowed.join(', ')}`);
    return null;
  }
  return value as T;
}

function readVector3(
  value: unknown,
  path: string,
  parser: StorySpecParser,
): readonly [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3
    || !value.every((item) => typeof item === 'number' && Number.isFinite(item))) {
    parser.issue('invalid-field', path, 'must be a [number, number, number] tuple');
    return null;
  }
  return [value[0] as number, value[1] as number, value[2] as number];
}

function readStringRecord(
  value: unknown,
  path: string,
  parser: StorySpecParser,
): Record<string, string> | null {
  const record = asRecord(value);
  if (!record) {
    parser.issue('invalid-field', path, 'must be an object of strings');
    return null;
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(record)) {
    if (typeof item !== 'string' || item.length === 0) {
      parser.issue('invalid-field', `${path}.${key}`, 'must be a non-empty string');
      continue;
    }
    result[key] = item;
  }
  return result;
}
