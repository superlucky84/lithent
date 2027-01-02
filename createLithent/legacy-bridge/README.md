# Lithent 2.0 Legacy Bridge Starter

Drop a Lithent 2.0 Custom Element micro-widget into an existing non-Lithent page with:

- **Shared `state-ref` store** (`src/store.ts`) observed by both vanilla host code and Lithent widgets
- **Document-scoped WebMCP bridge** (`getSharedAgentBridge({ document })` from `lithent/agent/shared`) uniting legacy actions and widget tools
- **Transactional AI Drafts** (`withStore(cartStore, { agentDraft: true })` + `defineAction({ writes })` + `draftReview`)
- **3-Layer CSS** (`src/tokens.css` → `src/ui/` → `*.scoped.css` with automatic Shadow DOM `adoptedStyleSheets`)

## Commands

```bash
npm run dev
npm run type-check
npm run build
```
