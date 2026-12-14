import { fixtureAgent } from "./helpers/fixture-agent.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerAgents } from "../src/agent-types.js";
import { type EventBus, PROTOCOL_VERSION, type RpcDeps, registerRpcHandlers, type SpawnCapable } from "../src/cross-extension-rpc.js";

/** Simple in-process event bus for testing. */
function createEventBus(): EventBus {
  const listeners = new Map<string, Set<(data: unknown) => void>>();
  return {
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
      return () => { listeners.get(event)?.delete(handler); };
    },
    emit(event, data) {
      for (const handler of listeners.get(event) ?? []) handler(data);
    },
  };
}

describe("cross-extension RPC", () => {
  let events: EventBus;
  let manager: SpawnCapable;
  let ctx: object | undefined;
  let deps: RpcDeps;

  beforeEach(() => {
    registerAgents(new Map([[fixtureAgent.name, fixtureAgent]]));
    events = createEventBus();
    manager = { spawn: vi.fn().mockReturnValue("agent-42"), abort: vi.fn().mockReturnValue(true) };
    ctx = { session: true };
    deps = { events, pi: { events }, getCtx: () => ctx, manager };
  });

  // --- ping ---

  describe("ping RPC", () => {
    it("replies with protocol version", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:ping:reply:req-1", reply);
      events.emit("subagents:rpc:ping", { requestId: "req-1" });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: true, data: { version: PROTOCOL_VERSION } });
    });

    it("scopes replies — other requestIds do not receive it", async () => {
      registerRpcHandlers(deps);
      const wrongReply = vi.fn();
      const rightReply = vi.fn();
      events.on("subagents:rpc:ping:reply:req-other", wrongReply);
      events.on("subagents:rpc:ping:reply:req-1", rightReply);
      events.emit("subagents:rpc:ping", { requestId: "req-1" });

      await vi.waitFor(() => expect(rightReply).toHaveBeenCalled());
      expect(wrongReply).not.toHaveBeenCalled();
    });

    it("unsub stops responding to pings", async () => {
      const { unsubPing } = registerRpcHandlers(deps);
      unsubPing();

      const reply = vi.fn();
      events.on("subagents:rpc:ping:reply:req-1", reply);
      events.emit("subagents:rpc:ping", { requestId: "req-1" });

      await new Promise((r) => setImmediate(r));
      expect(reply).not.toHaveBeenCalled();
    });
  });

  // --- spawn ---

  describe("spawn RPC", () => {
    it("returns agent id on success", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-s1", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s1", type: "fixture", prompt: "do stuff",
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: true, data: { id: "agent-42" } });
      expect(manager.spawn).toHaveBeenCalledWith(
        deps.pi, ctx, "fixture", "do stuff", {},
      );
    });

    it("passes options through to manager.spawn", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-s2", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s2", type: "fixture", prompt: "find it",
        options: { description: "search", isBackground: true },
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(manager.spawn).toHaveBeenCalledWith(
        deps.pi, ctx, "fixture", "find it",
        { description: "search", isBackground: true },
      );
    });

    it("returns error when no active session", async () => {
      ctx = undefined;
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-s3", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s3", type: "fixture", prompt: "x",
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: false, error: "No active session" });
      expect(manager.spawn).not.toHaveBeenCalled();
    });

    it("returns error when manager.spawn throws", async () => {
      (manager.spawn as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw new Error("spawn failed");
      });
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-s4", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s4", type: "fixture", prompt: "x",
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: false, error: "spawn failed" });
    });

    it("scopes replies — other requestIds do not receive it", async () => {
      registerRpcHandlers(deps);
      const wrongReply = vi.fn();
      const rightReply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-other", wrongReply);
      events.on("subagents:rpc:spawn:reply:req-s5", rightReply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s5", type: "fixture", prompt: "x",
      });

      await vi.waitFor(() => expect(rightReply).toHaveBeenCalled());
      expect(wrongReply).not.toHaveBeenCalled();
    });

    it("unsub stops responding to spawns", async () => {
      const { unsubSpawn } = registerRpcHandlers(deps);
      unsubSpawn();

      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-s6", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-s6", type: "fixture", prompt: "x",
      });

      // Give any potential async handler time to fire
      await new Promise((r) => setImmediate(r));
      expect(reply).not.toHaveBeenCalled();
    });
  });

  // --- stop ---

  describe("stop RPC", () => {
    it("returns success when agent is aborted", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:stop:reply:req-st1", reply);
      events.emit("subagents:rpc:stop", { requestId: "req-st1", agentId: "agent-42" });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: true });
      expect(manager.abort).toHaveBeenCalledWith("agent-42", "caller");
    });

    it("returns error when agent not found", async () => {
      (manager.abort as ReturnType<typeof vi.fn>).mockReturnValue(false);
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:stop:reply:req-st2", reply);
      events.emit("subagents:rpc:stop", { requestId: "req-st2", agentId: "nonexistent" });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: false, error: "Agent not found" });
    });

    it("scopes replies — other requestIds do not receive it", async () => {
      registerRpcHandlers(deps);
      const wrongReply = vi.fn();
      const rightReply = vi.fn();
      events.on("subagents:rpc:stop:reply:req-other", wrongReply);
      events.on("subagents:rpc:stop:reply:req-st3", rightReply);
      events.emit("subagents:rpc:stop", { requestId: "req-st3", agentId: "agent-42" });

      await vi.waitFor(() => expect(rightReply).toHaveBeenCalled());
      expect(wrongReply).not.toHaveBeenCalled();
    });

    it("unsub stops responding to stop requests", async () => {
      const { unsubStop } = registerRpcHandlers(deps);
      unsubStop();

      const reply = vi.fn();
      events.on("subagents:rpc:stop:reply:req-st4", reply);
      events.emit("subagents:rpc:stop", { requestId: "req-st4", agentId: "agent-42" });

      await new Promise((r) => setImmediate(r));
      expect(reply).not.toHaveBeenCalled();
    });
  });

  // --- concurrent requests ---

  describe("concurrent requests", () => {
    it("handles multiple simultaneous spawn requests independently", async () => {
      let callCount = 0;
      (manager.spawn as ReturnType<typeof vi.fn>).mockImplementation(() => `agent-${++callCount}`);
      registerRpcHandlers(deps);

      const reply1 = vi.fn();
      const reply2 = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-a", reply1);
      events.on("subagents:rpc:spawn:reply:req-b", reply2);

      events.emit("subagents:rpc:spawn", { requestId: "req-a", type: "fixture", prompt: "first" });
      events.emit("subagents:rpc:spawn", { requestId: "req-b", type: "fixture", prompt: "second" });

      await vi.waitFor(() => {
        expect(reply1).toHaveBeenCalled();
        expect(reply2).toHaveBeenCalled();
      });

      expect(reply1).toHaveBeenCalledWith({ success: true, data: { id: "agent-1" } });
      expect(reply2).toHaveBeenCalledWith({ success: true, data: { id: "agent-2" } });
    });
  });

  // --- model override resolution (regression for cross-extension callers
  //     that forward a serializable string instead of a Model object) ---

  describe("spawn RPC model override", () => {
    const fakeModel = { id: "gpt-5.5", provider: "openai-codex", name: "GPT 5.5" };
    const registry = {
      find: (provider: string, id: string) =>
        provider === fakeModel.provider && id === fakeModel.id ? fakeModel : null,
      getAll: () => [fakeModel],
      getAvailable: () => [fakeModel],
    };

    beforeEach(() => {
    registerAgents(new Map([[fixtureAgent.name, fixtureAgent]]));
      ctx = { session: true, modelRegistry: registry };
      deps = { events, pi: { events }, getCtx: () => ctx, manager };
    });

    it.each([undefined, "openai-codex/gpt-5.5"])("strips internal graph run options before spawning with model %s", async (model) => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:internal", reply);
      const options = Object.freeze({
        description: "ordinary RPC child", isBackground: true, model,
        graphRunId: "agr_forged", structuredOutput: { validate: () => true },
      });
      events.emit("subagents:rpc:spawn", { requestId: "internal", type: "fixture", prompt: "task", options });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: true, data: { id: "agent-42" } });
      const forwarded = vi.mocked(manager.spawn).mock.calls[0][4];
      expect(forwarded).not.toHaveProperty("graphRunId");
      expect(forwarded).not.toHaveProperty("structuredOutput");
      expect(forwarded).toMatchObject({ description: "ordinary RPC child", isBackground: true });
      if (model !== undefined) expect(forwarded.model).toBe(fakeModel);
      expect(options.graphRunId).toBe("agr_forged");
      expect(options.structuredOutput.validate()).toBe(true);
    });

    it("A03 resolves a string chain and suffix before manager.spawn", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-m1", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-m1", type: "fixture", prompt: "x",
        options: { model: "missing/nope,openai-codex/gpt-5.5:high" },
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(reply).toHaveBeenCalledWith({ success: true, data: { id: "agent-42" } });
      expect(manager.spawn).toHaveBeenCalledWith(
        deps.pi, ctx, "fixture", "x",
        { model: fakeModel, thinkingLevel: "high", selectedModel: { model: fakeModel, thinkingLevel: "high", modelInput: "missing/nope,openai-codex/gpt-5.5:high" } },
      );
    });

    it("A03 passes a Model object through unchanged", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-m2", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-m2", type: "fixture", prompt: "x",
        options: { model: fakeModel },
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      expect(manager.spawn).toHaveBeenCalledWith(
        deps.pi, ctx, "fixture", "x",
        { model: fakeModel },
      );
    });

    it("surfaces a clear error when the model string can't be resolved", async () => {
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-m3", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-m3", type: "fixture", prompt: "x",
        options: { model: "nope/does-not-exist" },
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      const call = (reply as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(call.success).toBe(false);
      expect(call.error).toMatch(/Model not found/);
      expect(manager.spawn).not.toHaveBeenCalled();
    });

    it("errors when ctx has no modelRegistry but a string model is given", async () => {
      ctx = { session: true }; // no modelRegistry
      registerRpcHandlers(deps);
      const reply = vi.fn();
      events.on("subagents:rpc:spawn:reply:req-m4", reply);
      events.emit("subagents:rpc:spawn", {
        requestId: "req-m4", type: "fixture", prompt: "x",
        options: { model: "openai-codex/gpt-5.5" },
      });

      await vi.waitFor(() => expect(reply).toHaveBeenCalled());
      const call = (reply as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(call.success).toBe(false);
      expect(call.error).toMatch(/modelRegistry is unavailable/);
      expect(manager.spawn).not.toHaveBeenCalled();
    });
  });
});

// --- delegation policy enforcement (persisted agent-mode entry) ---
//
// The RPC spawn handler resolves the persisted delegation policy from the
// caller's session BEFORE manager.spawn. A denied delegation must surface the
// frozen error envelope with a stable `delegation_policy_denied:` prefix and
// never reach manager.spawn.
describe("spawn RPC delegation policy", () => {
  let events: EventBus;
  let manager: SpawnCapable;
  let deps: RpcDeps;

  function ctxWithEntries(entries: unknown[]): object {
    return { session: true, sessionManager: { getEntries: () => entries } };
  }

  beforeEach(() => {
    registerAgents(new Map([[fixtureAgent.name, fixtureAgent]]));
    events = createEventBus();
    manager = { spawn: vi.fn().mockReturnValue("agent-42"), abort: vi.fn().mockReturnValue(true) };
  });

  it("permits spawn when the session has no agent-mode entry (no false denial)", async () => {
    deps = { events, pi: { events }, getCtx: () => ctxWithEntries([]), manager };
    registerRpcHandlers(deps);
    const reply = vi.fn();
    events.on("subagents:rpc:spawn:reply:req-d1", reply);
    events.emit("subagents:rpc:spawn", {
      requestId: "req-d1", type: "fixture", prompt: "x",
    });

    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    expect(reply).toHaveBeenCalledWith({ success: true, data: { id: "agent-42" } });
    expect(manager.spawn).toHaveBeenCalled();
  });

  it.each([false, true])("denies unknown targets before spawning with active mode %s", async (activeMode) => {
    const entries = activeMode ? [{ type: "custom", customType: "agent-mode", data: { mode: "fixture-mode", delegationPolicy: { version: 2, rules: [{ sign: "+", selector: "@all" }] } } }] : [];
    deps = { events, pi: { events }, getCtx: () => ctxWithEntries(entries), manager };
    registerRpcHandlers(deps);
    const reply = vi.fn();
    events.on("subagents:rpc:spawn:reply:unknown", reply);

    events.emit("subagents:rpc:spawn", { requestId: "unknown", type: "missing", prompt: "task" });

    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    expect(reply).toHaveBeenCalledWith({ success: false, error: expect.stringContaining("delegation_policy_denied") });
    expect(manager.spawn).not.toHaveBeenCalled();
  });

  it("denies spawn when the active mode policy forbids the requested type", async () => {
    const entries = [
      {
        type: "custom",
        customType: "agent-mode",
        data: {
          mode: "kuafu",
          delegationPolicy: { version: 2, rules: [{ sign: "+", selector: "chengfeng" }] },
        },
      },
    ];
    deps = { events, pi: { events }, getCtx: () => ctxWithEntries(entries), manager };
    registerRpcHandlers(deps);
    const reply = vi.fn();
    events.on("subagents:rpc:spawn:reply:req-d2", reply);
    events.emit("subagents:rpc:spawn", {
      requestId: "req-d2", type: "fixture", prompt: "x",
    });

    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    const call = (reply as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.success).toBe(false);
    expect(call.error).toMatch(/^delegation_policy_denied:/);
    expect(manager.spawn).not.toHaveBeenCalled();
  });

  it("fails closed when an active mode has no resolvable policy", async () => {
    const entries = [
      { type: "custom", customType: "agent-mode", data: { mode: "kuafu" } },
    ];
    deps = { events, pi: { events }, getCtx: () => ctxWithEntries(entries), manager };
    registerRpcHandlers(deps);
    const reply = vi.fn();
    events.on("subagents:rpc:spawn:reply:req-d3", reply);
    events.emit("subagents:rpc:spawn", {
      requestId: "req-d3", type: "fixture", prompt: "x",
    });

    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    const call = (reply as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call.success).toBe(false);
    expect(call.error).toMatch(/^delegation_policy_denied:/);
    expect(manager.spawn).not.toHaveBeenCalled();
  });
});

it("RPC frontmatter wins over caller model and carries the selected fast candidate to the manager", async () => {
  const model = { provider: "anthropic", api: "anthropic-messages", id: "claude-opus-4-8", name: "Opus" };
  const callerModel = { provider: "fixture", api: "anthropic-messages", id: "caller", name: "Caller" };
  const modelInput = "fixture/unavailable,anthropic/claude-opus-4-8:low:fast";
  registerAgents(new Map([["rpc-fast", { name: "rpc-fast", description: "test", model: modelInput, extensionRules: [], toolRules: [], discoverSkills: false, preloadSkills: [], systemPrompt: "test", promptMode: "replace" }]]));
  const events = createEventBus();
  const spawn = vi.fn<SpawnCapable["spawn"]>(() => "id");
  const models = [model, callerModel];
  const ctx = { modelRegistry: { find: (provider: string, id: string) => models.find((candidate) => candidate.provider === provider && candidate.id === id), getAll: () => models, getAvailable: () => models, isUsingOAuth: () => false } };
  const handle = registerRpcHandlers({ events, pi: {}, getCtx: () => ctx, manager: { spawn, abort: () => true } });
  const reply = vi.fn();
  events.on("subagents:rpc:spawn:reply:fast", reply);
  try {
    events.emit("subagents:rpc:spawn", { requestId: "fast", type: "rpc-fast", prompt: "go", options: { model: "fixture/caller" } });
    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    expect(reply).toHaveBeenCalledWith({ success: true, data: { id: "id" } });
    expect(spawn.mock.calls[0]?.[4]).toMatchObject({ model, selectedModel: { model, modelInput, thinkingLevel: "low", fast: true } });
  } finally { handle.unsubPing(); handle.unsubSpawn(); handle.unsubStop(); registerAgents(new Map()); }
});
