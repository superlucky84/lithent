export { lithentVitePlugin, DEFAULT_BOUNDARY_MARKER } from './plugin';
export {
  lithentAgentMcpPlugin,
  createAgentMcpHub,
  DEFAULT_AGENT_MCP_PATH,
  DEFAULT_AGENT_MCP_BRIDGE_GLOBAL,
  DEFAULT_AGENT_MCP_CALL_TIMEOUT_MS,
  DEFAULT_AGENT_MCP_MAX_BODY_BYTES,
  AGENT_MCP_VIRTUAL_URL,
  AGENT_MCP_WS_EVENTS,
} from './agentMcp';
export { createAgentMcpStdioHandler } from './mcpStdio';

export type { LithentVitePluginOptions, LithentHmrApi } from './plugin';
export type {
  LithentAgentMcpOptions,
  AgentMcpClientEventRecord,
  AgentMcpClientInfo,
  AgentMcpWsClientLike,
  AgentMcpWsChannelLike,
  JsonRpcRequest,
  JsonRpcResponse,
  AgentMcpHttpRequestLike,
  AgentMcpHttpResponseLike,
  AgentMcpHub,
} from './agentMcp';
export type {
  AgentMcpStdioReadable,
  AgentMcpStdioWritable,
  AgentMcpFetchLike,
  AgentMcpStdioOptions,
  AgentMcpStdioController,
} from './mcpStdio';

export { lithentVitePlugin as default } from './plugin';
