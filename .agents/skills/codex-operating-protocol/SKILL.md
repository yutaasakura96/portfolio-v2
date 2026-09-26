---
name: codex-operating-protocol
description: Use when working in portfolio-v2 under Codex or another non-Claude coding agent.
user-invocable: false
metadata:
  internal: true
---

## Codex Operating Protocol

This section applies **only when running under OpenAI Codex** (or another non-Claude agent). Claude Code sessions skip it; their additions live in [CLAUDE.md](CLAUDE.md).

### Project trust

The `.codex/config.toml` file (MCP servers, hooks, doc settings) only loads when the project is trusted. On first clone, run `codex --trust-project` or approve the trust prompt. Without trust, Codex falls back to user-level config and none of the project-specific MCP servers, hooks, or doc settings apply.

### Reading scoped docs before editing

Codex does not auto-load `.claude/rules/*.md` by file-pattern match (that is a Claude Code feature). Before editing domain-specific code, **always read the relevant scoped docs first**:

| Area you are editing                 | Read these files before starting                       |
| ------------------------------------ | ------------------------------------------------------ |
| Anything under `src/`                | `src/CLAUDE.md`                                        |
| API routes (`src/app/api/`)          | `src/app/api/CLAUDE.md`, `.claude/rules/api-routes.md` |
| Components (`src/components/`)       | `.claude/rules/components.md`                          |
| Data layer (`src/lib/data/`)         | `.claude/rules/data-layer.md`                          |
| Validations (`src/lib/validations/`) | `.claude/rules/validations.md`                         |
| Prisma schema or migrations          | `prisma/CLAUDE.md`, `.claude/rules/prisma-schema.md`   |
| Tests (`*.test.ts`, `*.test.tsx`)    | `.claude/rules/tests.md`                               |

Use `cat <file>` to read each before making changes. These files contain critical project-specific rules that override general knowledge.

### Agent routing

Codex custom agents are defined in `.codex/agents/*.toml`. Unlike Claude Code, Codex does **not** auto-dispatch agents. They are the domain-executor bundles invoked within the workflow spine (see §Development Workflow); their model choice comes from the TOML file rather than the Claude Code model-selection table in [CLAUDE.md](CLAUDE.md).

**Trigger phrases** that indicate the user wants agent delegation:

- "orchestrate" or "full pipeline" → run the §Development Workflow spine (design → plan → task-by-task execution → review), dispatching db-agent / code-reviewer where they fit
- "delegate to db-agent" or "use db-agent" → spawn db-agent
- "review with code-reviewer" → spawn code-reviewer
- "run maintenance-agent (mode: docs)" or "run maintenance-agent (mode: refactor)" → spawn maintenance-agent

**Fallback:** If Codex cannot spawn the requested agent (tool unavailable, threading limits, etc.), the main session should:

1. State that the agent could not be spawned.
2. Read that agent's `.codex/agents/<name>.toml` to load its `developer_instructions`.
3. Follow those instructions manually within the main session.

### Features not available in Codex

These Claude Code features have no direct Codex equivalent:

| Claude Code feature                                    | Codex alternative                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `Explore` / `Plan` built-in subagents                  | Use Bash search commands (`grep`, `find`, `git log`) directly                           |
| Slash commands (`/check`, `/new-route`, `/pr-ready`)   | Run equivalent steps manually (see `.claude/commands/*.md` for the steps)               |
| Plugin auto-triggering (shadcn, frontend-design, etc.) | Read the skill instructions manually if needed                                          |
| Claude Code slash commands (`/check`, `/pr-ready`)     | Run the underlying scripts directly; the §Development Workflow spine is harness-neutral |
| `${CLAUDE_PROJECT_DIR}` env var                        | Use `$(git rev-parse --show-toplevel)`                                                  |
| Pattern-matched `.claude/rules/*.md` loading           | Read relevant rule files explicitly (see table above)                                   |
| `neon` hosted MCP server (`.mcp.json` only)            | Not in `.codex/config.toml`; use the **Neon CLI** under §Commands                       |

### context-mode dependency

All three agent TOML files reference `ctx_batch_execute` from the context-mode plugin. If context-mode is not installed in your Codex environment, agents should fall back to reading files directly with `cat` via Bash. The instructions still apply — only the reading mechanism changes.

### Verification workflow

After any code change, verify the same way Claude Code does:

1. **Type safety:** `npm run type-check`
2. **Lint:** `npm run lint`
3. **Tests:** `npm test` (if touching tested code)
4. **UI changes:** Use Playwright MCP (`browser_navigate` → `browser_snapshot` → `browser_take_screenshot` → `browser_console_messages`) against `http://localhost:3000`
5. **Build:** `npm run build` before final PR
