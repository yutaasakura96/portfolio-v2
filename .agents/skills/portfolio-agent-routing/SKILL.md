---
name: portfolio-agent-routing
description: Use when dispatching project subagents for portfolio-v2 implementation, review, database work, or maintenance.
user-invocable: false
metadata:
  internal: true
---

### Domain-executor agents

Three project agents in [.claude/agents/](.claude/agents/) (mirrored in [.codex/agents/](.codex/agents/)) are pre-built executor bundles to dispatch where they fit — each carries project knowledge a fresh subagent lacks:

| Agent                 | Dispatch when                                                 | Adds                                         |
| --------------------- | ------------------------------------------------------------- | -------------------------------------------- |
| **db-agent**          | Prisma schema / migration / seed / Neon branching             | Safe Neon-branch migration workflow          |
| **code-reviewer**     | Review before finishing (spine step 8)                        | Read-only review citing this project's rules |
| **maintenance-agent** | Convention refactor (mode: refactor) or doc sync (mode: docs) | Project-specific; no generic equivalent      |

End-to-end feature building is the spine above, not a single agent. Single-file edits and trivial fixes don't need the full spine — apply judgment.

### Equipping dispatched subagents (skills + docs)

A dispatched subagent starts from a fresh context and does **not** auto-discover this project's skills — the orchestrator must hand it the right context in the dispatch prompt. When dispatching a subagent:

1. **Name the relevant project skill(s) in the dispatch prompt** so the subagent invokes them. Map by what the task touches:

   | Task touches                                            | Tell the subagent to use               |
   | ------------------------------------------------------- | -------------------------------------- |
   | A new route, layout, loading/error boundary, `proxy.ts` | `nextjs-app-router`                    |
   | Prisma schema, migration, seed, Neon branching          | `prisma-neon` (or dispatch `db-agent`) |
   | Tailwind classes, theme tokens, `@theme` in globals     | `tailwind-v4`                          |
   | Adding/composing shadcn components                      | `shadcn`                               |
   | New component or page visual design                     | `frontend-design`                      |
   | Animations, transitions, micro-interactions             | `emil-design-eng`                      |
   | UI review / a11y / pre-merge UI gate                    | `web-design-guidelines`                |
   | AWS Amplify/S3/CloudFront/SES/Cognito or env changes    | `aws-deploy`                           |

2. **Instruct the subagent to verify library APIs against `context7`** (`resolve-library-id` → `query-docs`) for any Next.js 16 / Prisma 7 / Tailwind v4 / other library usage, rather than assuming from training data.

If unsure whether a skill applies, name it anyway — a subagent that loads a skill and finds it irrelevant simply moves on.

## Available Agents

Three domain-executor agents in [.claude/agents/](.claude/agents/), mirrored for Codex custom agents in [.codex/agents/](.codex/agents/). They are dispatched within the workflow spine (see §Development Workflow):

| Agent                 | Claude Code model | Codex model                                          | Purpose                                               |
| --------------------- | ----------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| **db-agent**          | sonnet            | `gpt-5.4` (`model_reasoning_effort = "high"`)        | Schema, migrations, seed, Neon branching              |
| **code-reviewer**     | haiku             | `gpt-5.4-mini` (`model_reasoning_effort = "medium"`) | Read-only review + cross-domain integration checks    |
| **maintenance-agent** | sonnet            | `gpt-5.4` (`model_reasoning_effort = "high"`)        | Refactoring (mode: refactor) or doc sync (mode: docs) |

See §Development Workflow above for when each is dispatched. The Claude-side `sonnet` / `haiku` labels do not apply inside Codex; Codex uses the TOML-pinned OpenAI models above. Built-in subagents (`Explore`/haiku, `Plan`/sonnet) are Claude Code-only. End-to-end feature building is the §Development Workflow spine, not a single agent.
