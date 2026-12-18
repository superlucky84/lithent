import { connectWebMCP, createAgentBridge } from 'lithent/agent';
import type { AgentBridge } from 'lithent/agent';
import type { Router } from '@lithent/router';
import { connectRouterAgent } from '@lithent/router/agent';

declare global {
  interface Window {
    __lithentAgentBridge?: AgentBridge;
  }
}

/** Shared client-side bridge consumed by WebMCP, ConfirmModal, and CopilotPanel. */
export const appAgentBridge = createAgentBridge();

let stopRouter: (() => void) | null = null;
let stopWebMCP: (() => void) | null = null;

/** Wire `@lithent/router/agent` and WebMCP onto `appAgentBridge` in the browser. */
export const initRouterAgent = (router: Router): (() => void) => {
  stopRouter?.();
  stopWebMCP?.();

  const conn = connectRouterAgent(router, appAgentBridge);
  stopRouter = () => conn.dispose();
  stopWebMCP = connectWebMCP(appAgentBridge);

  if (typeof window !== 'undefined') {
    window.__lithentAgentBridge = appAgentBridge;
  }

  return () => {
    stopWebMCP?.();
    stopRouter?.();
    stopWebMCP = null;
    stopRouter = null;
  };
};
