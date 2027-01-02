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
export {
  lithentScopedCssPlugin,
  scopeCss,
  transformScopedJsx,
  computeScopeAttribute,
  collectScopedCssSpecifiers,
  isScopedCssRequest,
  DEFAULT_SCOPED_CSS_PREFIX,
  DEFAULT_SHADOW_HELPER_IMPORT,
  SCOPED_CSS_MAP_ENDPOINT,
  SCOPED_CSS_CLIENT_URL,
  SCOPED_CSS_WS_EVENT,
} from './scopedCss';
export {
  extractDesignSystemManifest,
  findTokensCssFile,
  parseTokensCss,
  DEFAULT_TOKENS_PATHS,
  DEFAULT_UI_DIRS,
} from './designSystem';
export {
  checkTokenBypassInCss,
  checkPlainCssGlobalLeak,
  checkScopedCssBareGlobal,
  findBareGlobalSelectors,
  extractScopedCssClasses,
  analyzeComponentStaticClasses,
  checkUnknownStaticClasses,
  checkUnusedScopedClasses,
  DEFAULT_ALLOWED_GLOBAL_CSS,
} from './cssGuardrails';

export type { LithentVitePluginOptions, LithentHmrApi } from './plugin';
export type {
  LithentScopedCssOptions,
  LithentScopedCssApi,
  ScopedCssShadowMode,
  ScopedCssMapEntry,
  ScopedCssResult,
  ScopedJsxImport,
  ScopedJsxTransformResult,
} from './scopedCss';
export type {
  DesignSystemPropSpec,
  DesignSystemComponentEntry,
  DesignSystemTokensEntry,
  DesignSystemManifest,
  ExtractDesignSystemOptions,
} from './designSystem';
export type {
  CssGuardrailMode,
  CssGuardrailRule,
  CssGuardrailDiagnostic,
  LithentCssGuardrailsOptions,
  StaticClassAnalysis,
} from './cssGuardrails';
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
