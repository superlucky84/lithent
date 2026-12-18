import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  connectWebMCP,
  createAgentBridge,
  registerAgentState,
  registerAgentTool,
} from '@/index';
import type {
  AgentBridge,
  AgentBridgeEvent,
  WebMCPModelContext,
  WebMCPTool,
} from '@/index';

/**
 * docs/agent-router Phase 1 (DC-1): imperative `registerAgentTool` and
 * `registerAgentState` work outside a component mounter without altering
 * the public `AgentBridge` method contract.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registerAgentTool / registerAgentState (DC-1)', () => {
  it('registers, validates, calls, and unregisters tools without a mounted component', async () => {
    const bridge = createAgentBridge();
    const events: AgentBridgeEvent[] = [];
    bridge.subscribe(event => events.push(event));

    let count = 0;
    const stopState = registerAgentState(bridge, 'counter', () => ({ count }));
    const stopTool = registerAgentTool(bridge, {
      name: 'bump',
      description: 'Increase counter',
      params: {
        by: { type: Number, required: true, description: 'Delta' },
      },
      run: ({ by }) => {
        count += by;
        return count;
      },
    });

    expect(bridge.listTools()).toEqual([
      {
        name: 'bump',
        description: 'Increase counter',
        inputSchema: {
          type: 'object',
          properties: { by: { type: 'number', description: 'Delta' } },
          required: ['by'],
          additionalProperties: false,
        },
      },
    ]);
    expect(bridge.getState()).toEqual({ counter: { count: 0 } });

    expect(await bridge.callTool('bump', { by: 'bad' })).toMatchObject({
      ok: false,
      error: { code: 'INVALID_PARAMS' },
    });

    expect(await bridge.callTool('bump', { by: 3, extra: true })).toEqual({
      ok: true,
      value: 3,
    });
    await Promise.resolve();
    expect(bridge.getState()).toEqual({ counter: { count: 3 } });
    expect(
      events.some(e => e.type === 'state-changed' && e.name === 'counter')
    ).toBe(true);

    // Idempotent cleanup removes only its own entries.
    stopTool();
    stopTool();
    stopState();
    stopState();

    expect(bridge.listTools()).toEqual([]);
    expect(bridge.getState()).toEqual({});
    expect(await bridge.callTool('bump', { by: 1 })).toMatchObject({
      ok: false,
      error: { code: 'NOT_FOUND' },
    });
  });

  it('applies scopeId, confirm policy, and conflict rules identically to hooks', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bridge = createAgentBridge();
    let approved = false;
    bridge.setConfirmHandler(() => approved);

    const stopState = registerAgentState(bridge, 'router', () => ({ p: '/' }), {
      scopeId: 'modal',
    });
    const stopFirst = registerAgentTool(bridge, {
      name: 'delete_item',
      description: 'Delete item v1',
      scopeId: 'modal',
      confirm: true,
      run: () => 'v1',
    });

    expect(bridge.listTools()[0]).toMatchObject({
      name: 'modal__delete_item',
      requiresConfirm: true,
    });
    expect(bridge.getState()).toEqual({ modal__router: { p: '/' } });

    expect(await bridge.callTool('modal__delete_item')).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });

    // Latest registration wins on warn; removing the old one does not drop the new one.
    const stopSecond = registerAgentTool(bridge, {
      name: 'delete_item',
      description: 'Delete item v2',
      scopeId: 'modal',
      confirm: true,
      run: () => 'v2',
    });
    expect(warn).toHaveBeenCalledTimes(1);
    stopFirst();

    approved = true;
    expect(await bridge.callTool('modal__delete_item')).toEqual({
      ok: true,
      value: 'v2',
    });

    stopSecond();
    stopState();

    // onConflict: 'error' throws on duplicate names.
    const strict = createAgentBridge({ onConflict: 'error' });
    const stopA = registerAgentTool(strict, {
      name: 'ping',
      description: 'Ping',
      run: () => 'pong',
    });
    expect(() =>
      registerAgentTool(strict, {
        name: 'ping',
        description: 'Duplicate',
        run: () => 'dup',
      })
    ).toThrow(/already registered/);
    stopA();
  });

  it('syncs imperative tools through connectWebMCP', async () => {
    const bridge = createAgentBridge();
    const registered = new Map<string, WebMCPTool>();
    const target: WebMCPModelContext = {
      registerTool: (tool, options) => {
        registered.set(tool.name, tool);
        options?.signal?.addEventListener('abort', () => {
          registered.delete(tool.name);
        });
      },
    };

    const stopMcp = connectWebMCP(bridge, { target });
    const stopTool = registerAgentTool(bridge, {
      name: 'go',
      description: 'Go somewhere',
      params: { to: { type: String, required: true } },
      run: ({ to }) => `went:${to}`,
    });

    expect([...registered.keys()]).toEqual(['go']);
    expect(await registered.get('go')!.execute({ to: '/tasks' })).toEqual({
      ok: true,
      value: 'went:/tasks',
    });

    stopTool();
    expect([...registered.keys()]).toEqual([]);
    stopMcp();
  });

  it('warns and returns no-op cleanup for a foreign bridge', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fakeBridge = {
      listTools: () => [],
      getState: () => ({}),
      callTool: async () => ({
        ok: false as const,
        error: { code: 'NOT_FOUND' as const, message: 'none' },
      }),
      subscribe: () => () => {},
      setConfirmHandler: () => {},
      notifyStateChange: () => {},
      dispose: () => {},
    } satisfies AgentBridge;

    const stopTool = registerAgentTool(fakeBridge, {
      name: 'noop',
      description: 'Noop',
      run: () => null,
    });
    const stopState = registerAgentState(fakeBridge, 'noop', () => null);
    const stopNullTool = registerAgentTool(null as unknown as AgentBridge, {
      name: 'noop_null',
      description: 'Noop null',
      run: () => null,
    });
    const stopUndefState = registerAgentState(
      undefined as unknown as AgentBridge,
      'noop_undef',
      () => null
    );
    expect(() => {
      stopTool();
      stopState();
      stopNullTool();
      stopUndefState();
    }).not.toThrow();
  });
});
