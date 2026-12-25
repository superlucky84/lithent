# Lithent Agent App (SSR + `@lithent/router/agent` + WebMCP + Copilot)

A full-stack Lithent SSR starter template where humans, browser WebMCP agents (`document.modelContext`), and a built-in `Cmd+K` BYOK Copilot share the exact same `@lithent/router` routes, `loader`s, and `action`s.

## Quick start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`, interact with the Task Board directly, or press **Cmd+K** (**Ctrl+K** on Windows/Linux) to open the Copilot panel.

## What is wired

- **`@lithent/router/agent`** (`src/agent/bridge.ts`): connects the browser router to `lithent/agent`'s `AgentBridge` and mirrors active tools into WebMCP (`connectWebMCP`).
- **Deny-by-default security** (`src/routes/_index.tsx`, `src/routes/tasks.$id.tsx`):
  - Only explicitly allow-listed `loaderData` / `actionData` fields enter `agentState` (`internalAuditNote` and `internalToken` stay hidden).
  - Mutating route actions (`POST`, `PATCH`, `DELETE`) require explicit confirmation through `ConfirmModal` (`src/components/ConfirmModal.tsx`) by default.
- **Server-only data** (`src/data/tasks.server.ts`): only loaders and actions may import a file with `.server` in its name. If browser code imports one, the dev server and the build stop and show the way to it.
- **Vendor-agnostic `Cmd+K` Copilot** (`src/components/CopilotPanel.tsx`, `src/agent/copilot.ts`):
  - **Local Demo** mode works out of the box without any API key.
  - **OpenAI / Ollama compatible** and **Anthropic Messages** modes call your chosen endpoint directly with `fetch` (zero LLM SDK dependencies). API keys stay in browser memory only.

## Scripts

```bash
npm run dev         # Vite + Express SSR dev server
npm run build       # Client + SSR production build
npm run start       # Start production SSR server
npm run type-check  # Generate +types and run tsc --noEmit
```
