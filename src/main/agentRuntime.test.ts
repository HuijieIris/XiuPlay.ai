import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';

import { GameHarness } from './gameHarness.js';
import { GameEngineAdvisor } from './gameEngineAdvisor.js';
import { CODEX_RUNTIME_FEATURES } from './agentRuntime.js';
import type {
  AgentRuntime,
  AgentRuntimeFeatureSet,
  StartThreadOptions,
  StartTurnOptions,
  TurnResult,
} from './agentRuntime.js';

/**
 * Contract tests for the provider-neutral `AgentRuntime` boundary.
 *
 * These pin down what a non-Codex runtime (e.g. a future DeepSeekRuntime) must
 * satisfy for `GameHarness` to keep working unmodified. They deliberately use a
 * minimal fake so the contract is expressed by behaviour, not by transport.
 */

interface FakeRuntimeOptions {
  /** Reply per phase, derived from the role instructions in the prompt. */
  reply?: (options: StartTurnOptions, turnIndex: number) => string;
  turnStatus?: string;
}

class FakeAgentRuntime extends EventEmitter implements AgentRuntime {
  readonly startedThreads: StartThreadOptions[] = [];
  readonly turns: StartTurnOptions[] = [];
  readonly interrupted: string[] = [];
  readonly unsubscribed: string[] = [];
  stopCalls = 0;

  #status = {
    state: 'stopped' as const,
    binaryPath: null,
    version: null,
    codexHome: null,
    account: null,
    models: [],
    capabilities: {
      namespaceTools: false,
      imageGeneration: false,
      externalImageGeneration: false,
      webSearch: false,
    },
    error: null,
  };
  #threadSeq = 0;
  #turnSeq = 0;
  #options: FakeRuntimeOptions;

  constructor(options: FakeRuntimeOptions = {}) {
    super();
    this.#options = options;
  }

  get status() {
    return structuredClone(this.#status) as AgentRuntime['status'];
  }

  async start() {
    this.#status = { ...this.#status, state: 'ready' };
    return this.status;
  }

  async refresh() {
    return this.status;
  }

  async stop() {
    this.stopCalls += 1;
    this.#status = { ...this.#status, state: 'stopped' };
  }

  async readAccount() { return null; }
  async listModels() { return []; }
  async readModelProviderCapabilities() { return this.#status.capabilities; }
  async startLogin() { throw new Error('login is not supported by this runtime'); }
  async logout() { return this.status; }

  async startThread(options: StartThreadOptions) {
    this.startedThreads.push(options);
    this.#threadSeq += 1;
    return `thread-${this.#threadSeq}`;
  }

  async resumeThread(threadId: string, options: StartThreadOptions) {
    this.startedThreads.push(options);
    return threadId;
  }

  async startTurn(options: StartTurnOptions) {
    this.turns.push(options);
    this.#turnSeq += 1;
    const turnId = `turn-${this.#turnSeq}`;
    const text = this.#options.reply?.(options, this.turns.length - 1) ?? 'ok';
    const status = this.#options.turnStatus ?? 'completed';
    this.emit('notification', { method: 'item/agentMessage/delta', params: { threadId: options.threadId, turnId, delta: text } });
    this.emit('notification', { method: 'turn/completed', params: { threadId: options.threadId, turnId, turn: { status } } });
    return turnId;
  }

  async runTurn(options: StartTurnOptions): Promise<TurnResult> {
    const turnId = await this.startTurn(options);
    const turnIndex = this.turns.length - 1;
    return {
      turnId,
      status: this.#options.turnStatus ?? 'completed',
      text: this.#options.reply?.(options, turnIndex) ?? 'ok',
      raw: { turn: { status: this.#options.turnStatus ?? 'completed' } },
    };
  }

  async interruptTurn(_threadId: string, turnId: string) {
    this.interrupted.push(turnId);
  }

  async unsubscribeThread(threadId: string) {
    this.unsubscribed.push(threadId);
  }

  respondToServerRequest() {}
  rejectServerRequest() {}

  async listSkills() { return []; }
  async setSkillEnabled() { return false; }
  async listMcpServerStatuses() { return []; }
  async readConfig() { return {}; }
  async writeConfigValue() {}
  async reloadMcpServers() {}
}

describe('AgentRuntime contract', () => {
  it('lets GameHarness drive a full planner → implementer → reviewer run', async () => {
    const runtime = new FakeAgentRuntime({
      reply: (_options, turnIndex) => (turnIndex === 2
        ? '{"verdict":"pass","summary":"looks good","findings":[]}'
        : 'done'),
    });
    const harness = new GameHarness(runtime);
    const result = await harness.run({ imageGenerationRoute: 'configured-api', projectId: 'p1', cwd: '/tmp/p1', prompt: 'build a game' });

    expect(result.review.verdict).toBe('pass');
    expect(result.repairAttempts).toBe(0);
    // Planner and Reviewer are ephemeral read-only threads; only the
    // Implementer is durable and workspace-writable.
    expect(runtime.startedThreads.map((thread) => thread.ephemeral)).toEqual([true, false, true]);
    expect(runtime.startedThreads.map((thread) => thread.sandbox)).toEqual([
      'read-only',
      'workspace-write',
      'read-only',
    ]);
    expect(runtime.turns).toHaveLength(3);
    expect(result.threadId).toBe('thread-2');
  });

  it('does not require any transport-specific notification shape', async () => {
    // The fake emits normalized runtime events without a Codex process.
    const runtime = new FakeAgentRuntime({
      reply: (_options, turnIndex) => (turnIndex === 2
        ? '{"verdict":"pass","summary":"ok","findings":[]}'
        : 'ok'),
    });
    const harness = new GameHarness(runtime);
    await expect(
      harness.run({ imageGenerationRoute: 'configured-api', projectId: 'p2', cwd: '/tmp/p2', prompt: 'ship it' }),
    ).resolves.toMatchObject({ projectId: 'p2' });
  });

  it('surfaces a non-completed turn status as a failure instead of a pass', async () => {
    const runtime = new FakeAgentRuntime({ turnStatus: 'failed' });
    const harness = new GameHarness(runtime);
    await expect(
      harness.run({ imageGenerationRoute: 'configured-api', projectId: 'p3', cwd: '/tmp/p3', prompt: 'anything' }),
    ).rejects.toThrow(/status failed/u);
  });

  it('drives GameEngineAdvisor through the same interface', async () => {
    const runtime = new FakeAgentRuntime({
      reply: () => '{"engine":"web","confidence":"high","reasonCode":"browser-2d","rationale":"2D card game"}',
    });
    const advisor = new GameEngineAdvisor(runtime);
    const decision = await advisor.decide({
      cwd: '/tmp/p4',
      idea: 'a card game',
      attachments: [],
      model: null,
      godot: { canCreateProjects: true } as never,
    });
    expect(decision.engine).toBe('web');
    expect(runtime.startedThreads[0]?.sandbox).toBe('read-only');
    expect(runtime.startedThreads[0]?.ephemeral).toBe(true);
    expect(runtime.unsubscribed).toHaveLength(1);
  });
});

describe('AgentRuntime feature flags', () => {
  it('declares which capabilities a replacement runtime must reimplement', () => {
    const required: Array<keyof AgentRuntimeFeatureSet> = [
      'dynamicTools',
      'threadResume',
      'builtInImageGeneration',
      'nativeSkills',
      'nativeMcp',
      'interactiveLogin',
    ];
    // Codex provides all of them; a DeepSeek replacement must explicitly
    // declare the ones it lacks rather than silently no-op.
    for (const key of required) {
      expect(CODEX_RUNTIME_FEATURES[key]).toBe(true);
    }
  });
});
