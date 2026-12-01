import { Compiler } from 'inkjs/full';

import type {
  StoryCondition,
  StoryEffect,
  StoryNode,
  StorySpec,
  StoryValue,
} from '../shared/storySpec.js';
import { storySpecHash } from './storySpecHash.js';

/**
 * StorySpec → ink compiler.
 *
 * The host owns this translation so an LLM never authors ink syntax directly:
 * the spec is validated first, and every knot, variable and choice id keeps a
 * stable mapping the runtime probe can rely on.
 *
 * The emitted story is intentionally conservative: plain text lines, tagged
 * speaker/node metadata, conditional choices and conditional diverts. No
 * tunnels, threads or inline functions are generated.
 */

export interface StoryInkBinding {
  version: 1;
  specHash: string;
  startKnot: string;
  /** StorySpec node id → ink knot name. */
  knots: Record<string, string>;
  /** Choice node id → option ids in ink choice order. */
  optionIds: Record<string, string[]>;
  /** StorySpec variable id → ink variable name. */
  variables: Record<string, string>;
  /** StorySpec clue id → ink boolean variable name. */
  clueVariables: Record<string, string>;
  /** Ending id → ink knot name that ends the story. */
  endings: Record<string, string>;
  system: { node: string; scene: string; ending: string };
}

export interface StoryInkSource {
  source: string;
  binding: StoryInkBinding;
}

export interface StoryInkCompilation extends StoryInkSource {
  /** Compiled ink JSON, ready for `new Story(json)`. */
  json: string;
}

const SYSTEM = { node: '__node', scene: '__scene', ending: '__ending' } as const;

export function compileStoryToInkSource(spec: StorySpec): StoryInkSource {
  const nodesById = new Map(spec.nodes.map((node) => [node.id, node]));
  const knotNames = allocateKnotNames(spec);
  const variableNames = allocateNames(spec.variables.map((variable) => variable.id), 'v_');
  const clueNames = allocateNames(spec.clues.map((clue) => clue.id), 'c_');

  const context: CompileContext = {
    spec,
    nodesById,
    knotNames,
    variableNames,
    clueNames,
    line: [],
  };

  emitDeclarations(context);
  const startKnot = knotNames.get(spec.start);
  if (!startKnot) throw new Error(`Start node has no knot: ${spec.start}`);
  context.line.push(`-> ${startKnot}`);
  context.line.push('');

  for (const node of spec.nodes) emitNode(context, node);

  return {
    source: `${context.line.join('\n').trimEnd()}\n`,
    binding: {
      version: 1,
      specHash: storySpecHash(spec),
      startKnot,
      knots: Object.fromEntries(knotNames),
      optionIds: Object.fromEntries(
        spec.nodes
          .filter((node): node is Extract<StoryNode, { type: 'choice' }> => node.type === 'choice')
          .map((node) => [node.id, node.options.map((option) => option.id)]),
      ),
      variables: Object.fromEntries(variableNames),
      clueVariables: Object.fromEntries(clueNames),
      endings: Object.fromEntries(
        spec.endings.map((ending) => [
          ending.id,
          knotNames.get(endingNodeId(spec, ending.id)) ?? '',
        ]),
      ),
      system: { ...SYSTEM },
    },
  };
}

export function compileStoryToInkJson(spec: StorySpec): StoryInkCompilation {
  const compiled = compileStoryToInkSource(spec);
  let json: string;
  try {
    json = new Compiler(compiled.source).Compile().ToJson();
  } catch (error) {
    throw new Error(`Ink compilation failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { ...compiled, json };
}

interface CompileContext {
  spec: StorySpec;
  nodesById: Map<string, StoryNode>;
  knotNames: Map<string, string>;
  variableNames: Map<string, string>;
  clueNames: Map<string, string>;
  line: string[];
}

function emitDeclarations(context: CompileContext): void {
  for (const variable of context.spec.variables) {
    context.line.push(`VAR ${context.variableNames.get(variable.id)} = ${inkLiteral(variable.initial)}`);
  }
  for (const clue of context.spec.clues) {
    context.line.push(`VAR ${context.clueNames.get(clue.id)} = false`);
  }
  context.line.push(`VAR ${SYSTEM.node} = ""`);
  context.line.push(`VAR ${SYSTEM.scene} = ""`);
  context.line.push(`VAR ${SYSTEM.ending} = ""`);
  for (const node of context.spec.nodes) {
    context.line.push(`VAR ${visitedVariable(context, node.id)} = false`);
  }
  context.line.push('');
}

function emitNode(context: CompileContext, node: StoryNode): void {
  const knot = context.knotNames.get(node.id);
  if (!knot) return;
  context.line.push(`=== ${knot} ===`);
  context.line.push(`~ ${SYSTEM.node} = ${inkLiteral(node.id)}`);
  context.line.push(`~ ${visitedVariable(context, node.id)} = true`);
  if (node.type === 'scene') {
    context.line.push(`~ ${SYSTEM.scene} = ${inkLiteral(node.scene)}`);
  }
  emitEffects(context, node.effects);
  switch (node.type) {
    case 'scene':
      divert(context, node.next);
      break;
    case 'dialogue': {
      const tags = [`node=${node.id}`];
      if (node.speaker) tags.push(`speaker=${node.speaker}`);
      const text = sanitizeInkText(node.text);
      if (text) context.line.push(`${text} # ${tags.join(' # ')}`);
      divert(context, node.next);
      break;
    }
    case 'choice':
      for (const option of node.options) {
        const condition = option.requires ? `{${compileCondition(context, option.requires)}} ` : '';
        const text = sanitizeInkText(option.text);
        if (option.effects && option.effects.length > 0) {
          context.line.push(`* ${condition}[${text}]`);
          context.line.push('    ' + effectLine(context, option.effects[0]!));
          for (const effect of option.effects.slice(1)) {
            context.line.push('    ' + effectLine(context, effect));
          }
          context.line.push(`    -> ${knotFor(context, option.next)}`);
        } else {
          context.line.push(`* ${condition}[${text}] -> ${knotFor(context, option.next)}`);
        }
      }
      break;
    case 'inspect':
      divert(context, node.next);
      break;
    case 'present': {
      const clue = context.spec.clues.find((entry) => entry.id === node.clue);
      const label = sanitizeInkText(clue?.name ?? node.clue);
      context.line.push(`* {${clueVariable(context, node.clue)}} [出示证据：${label}] -> ${knotFor(context, node.onMatch)}`);
      context.line.push(`* [暂不出示证据] -> ${knotFor(context, node.onMismatch)}`);
      break;
    }
    case 'branch':
      for (const item of node.cases) {
        context.line.push(`{${compileCondition(context, item.when)}: -> ${knotFor(context, item.next)}}`);
      }
      divert(context, node.otherwise);
      break;
    case 'ending':
      context.line.push(`~ ${SYSTEM.ending} = ${inkLiteral(node.ending)}`);
      context.line.push('-> END');
      break;
    default:
      break;
  }
  context.line.push('');
}

function divert(context: CompileContext, nodeId: string): void {
  context.line.push(`-> ${knotFor(context, nodeId)}`);
}

function knotFor(context: CompileContext, nodeId: string): string {
  const knot = context.knotNames.get(nodeId);
  if (!knot) throw new Error(`Unknown story node: ${nodeId}`);
  return knot;
}

function emitEffects(context: CompileContext, effects: readonly StoryEffect[] | undefined): void {
  for (const effect of effects ?? []) context.line.push(effectLine(context, effect));
}

function effectLine(context: CompileContext, effect: StoryEffect): string {
  if ('set' in effect) {
    return `~ ${variableName(context, effect.set)} = ${inkLiteral(effect.value)}`;
  }
  if ('add' in effect) {
    const name = variableName(context, effect.add);
    const operator = effect.value < 0 ? '-' : '+';
    return `~ ${name} = ${name} ${operator} ${Math.abs(effect.value)}`;
  }
  if ('clue' in effect) {
    return `~ ${clueVariable(context, effect.clue)} = true`;
  }
  return `~ ${SYSTEM.scene} = ${inkLiteral(effect.scene)}`;
}

function compileCondition(context: CompileContext, condition: StoryCondition): string {
  if ('all' in condition) return `(${condition.all.map((child) => compileCondition(context, child)).join(' && ')})`;
  if ('any' in condition) return `(${condition.any.map((child) => compileCondition(context, child)).join(' || ')})`;
  if ('not' in condition) return `(${compileCondition(context, condition.not)} == false)`;
  if ('clue' in condition) return `(${clueVariable(context, condition.clue)} == true)`;
  if ('visited' in condition) return `(${visitedVariable(context, condition.visited)} == true)`;
  const name = variableName(context, condition.var);
  const operator = COMPARISON_OPERATORS[condition.op];
  return `(${name} ${operator} ${inkLiteral(condition.value)})`;
}

const COMPARISON_OPERATORS: Record<Extract<StoryCondition, { op: string }>['op'], string> =
  { eq: '==', ne: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function variableName(context: CompileContext, id: string): string {
  const name = context.variableNames.get(id);
  if (!name) throw new Error(`Unknown story variable: ${id}`);
  return name;
}

function clueVariable(context: CompileContext, id: string): string {
  const name = context.clueNames.get(id);
  if (!name) throw new Error(`Unknown story clue: ${id}`);
  return name;
}

function visitedVariable(context: CompileContext, nodeId: string): string {
  const knot = context.knotNames.get(nodeId);
  if (!knot) throw new Error(`Unknown story node: ${nodeId}`);
  return `vd_${knot}`;
}

function inkLiteral(value: StoryValue): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Ink literal must be finite');
    return String(value);
  }
  return value ? 'true' : 'false';
}

/**
 * Ink has no escape sequence for inline logic, tags or choice brackets, so the
 * compiler rewrites the few characters that would change parsing into their
 * full-width counterparts. The player sees a normal glyph instead of broken
 * story text.
 */
export function sanitizeInkText(value: string): string {
  return value
    .replace(/\r?\n/gu, ' ')
    .replace(/[{}[\]]/gu, (character) => FULL_WIDTH[character] ?? character)
    .replace(/#/gu, '＃')
    .replace(/\/\//gu, '／／')
    .replace(/\*/gu, '＊')
    .replace(/^\s*~/u, '～')
    .replace(/^\s*-/u, '－')
    .trim();
}

const FULL_WIDTH: Record<string, string> = {
  '{': '｛',
  '}': '｝',
  '[': '［',
  ']': '］',
};

function allocateKnotNames(spec: StorySpec): Map<string, string> {
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const node of spec.nodes) {
    let name = `n_${sanitizeIdentifier(node.id)}`;
    let suffix = 2;
    while (used.has(name)) {
      name = `n_${sanitizeIdentifier(node.id)}_${suffix}`;
      suffix += 1;
    }
    used.add(name);
    names.set(node.id, name);
  }
  return names;
}

function allocateNames(ids: readonly string[], prefix: string): Map<string, string> {
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const id of ids) {
    let name = `${prefix}${sanitizeIdentifier(id)}`;
    let suffix = 2;
    while (used.has(name)) {
      name = `${prefix}${sanitizeIdentifier(id)}_${suffix}`;
      suffix += 1;
    }
    used.add(name);
    names.set(id, name);
  }
  return names;
}

function sanitizeIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_]/gu, '_');
}

function endingNodeId(spec: StorySpec, endingId: string): string {
  const node = spec.nodes.find((candidate) => candidate.type === 'ending' && candidate.ending === endingId);
  if (!node) throw new Error(`Ending has no node: ${endingId}`);
  return node.id;
}
