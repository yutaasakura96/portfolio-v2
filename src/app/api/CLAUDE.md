# API Route Rules — `src/app/api/`

Every route under this directory must follow these rules. The patterns below are extracted from working routes (e.g. [src/app/api/projects/route.ts](src/app/api/projects/route.ts)).

## Standard Response Shapes

There are exactly **three** allowed response shapes. Pick by use case.

```ts
// Single resource
type ApiResource<T> = { data: T };

// Collection with pagination metadata
type ApiCollection<T> = {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

// Small unpaginated collections may return { data: T[]; meta: { total: number } }
// when the route has no page/limit contract (for example skill categories).

// Error (set automatically by withErrorHandler)
type ApiErrorResponse = {
  error: {
    message: string;
    code: string; // from ErrorCodes in src/lib/errors.ts
    details?: unknown; // typically Zod flattened errors
  };
};
```

**Do NOT** wrap responses in `{ data: { success: true } }` or `{ data: { success: true, message: "..." } }`. Return `{ data: T }` where `T` is the entity, or `204 No Content` (no body) for empty-success cases like token refresh / DELETE. Sign-out returns `{ data: { logoutUrl } }`: the browser must visit that URL to end the Cognito session.

## Required Skeleton

Every route handler must:

1. Be wrapped in `withErrorHandler`.
2. Validate input with Zod via `safeParse` and throw `ApiError(..., 400, ErrorCodes.VALIDATION_ERROR, parsed.error.flatten())` on failure.
3. Use `requireAuth()` or `requireAuthOrApiKey(request)` for any mutation (POST/PUT/PATCH/DELETE) and for reads of non-public data.
4. Return `Response.json({ data, meta? }, { status })`.
5. Call `revalidatePath(...)` after mutations that affect public pages.

```ts
import { requireAuthOrApiKey } from "@/app/api/auth";
import { ApiError, ErrorCodes, withErrorHandler } from "@/lib/errors";
import { prisma } from "@/lib/prisma-client";
import { someSchema } from "@/lib/validations/something";
import { revalidatePath } from "next/cache";
import { NextRequest } from "next/server";

export const POST = withErrorHandler(async (request: NextRequest) => {
  await requireAuthOrApiKey(request);

  const body = await request.json();
  const parsed = someSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      "Validation error",
      400,
      ErrorCodes.VALIDATION_ERROR,
      parsed.error.flatten()
    );
  }

  const created = await prisma.thing.create({ data: parsed.data });

  revalidatePath("/things");
  return Response.json({ data: created }, { status: 201 });
});
```

## Authentication

| Helper                     | When                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `requireAuth()`            | Browser-admin only reads/mutations where API keys are not accepted. Throws 401 if unauthenticated.                                 |
| `requireAuthOrApiKey(req)` | Admin/API-key reads and mutations. Current entity CMS routes generally use this helper.                                            |
| `optionalAuth()`           | Endpoints that behave differently for logged-in vs anonymous (e.g. GET that exposes drafts to admins). Returns `AuthUser \| null`. |

Import from `@/app/api/auth`. Never re-implement JWT verification — it lives in [src/lib/aws/cognito.ts](src/lib/aws/cognito.ts).

For routes that conditionally require auth based on query params (like `?status=DRAFT` or `visible=all`), check the param first and call `requireAuthOrApiKey(request)` only when needed.

> **MCP server boundary:** All entity CMS routes use `requireAuthOrApiKey(request)` so the portfolio MCP server can access them with an API key. Exception: `DELETE /api/messages/[id]` uses `requireAuth()` only (browser cookie) — the MCP server intentionally has no delete capability for messages. API key management routes (`/api/admin/api-keys`) also use `requireAuth()` to prevent a bootstrap loop.

## Input Validation

- Schemas live in [src/lib/validations/](src/lib/validations/), one file per entity.
- Always export both the schema and the inferred type:
  ```ts
  export const projectCreateSchema = z.object({ ... });
  export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;
  ```
- Use `safeParse` (not `parse`). Throw `ApiError` with `parsed.error.flatten()` as `details`.
- Validate query parameters too — wrap them in a Zod schema rather than `parseInt` chains.

## Pagination — Standard

Use `page` (1-indexed) + `limit` everywhere. **Do not introduce `pageSize`.**

```ts
const page = parseInt(searchParams.get("page") ?? "1");
const limit = parseInt(searchParams.get("limit") ?? "20");

const [items, total] = await Promise.all([
  prisma.thing.findMany({ where, skip: (page - 1) * limit, take: limit }),
  prisma.thing.count({ where }),
]);

return Response.json({
  data: items,
  meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
});
```

## Query Param Parsing — Standard

Use `request.nextUrl.searchParams`. Do not write `new URL(request.url).searchParams`.

## Where-Clause Typing

Type Prisma `where` objects with the generated `Prisma.<Model>WhereInput`. Do not use `Record<string, unknown>`.

```ts
import { Prisma } from "@/lib/prisma-client";
const where: Prisma.ProjectWhereInput = {};
```

## Status Codes

| Code | Use                                                                                           |
| ---- | --------------------------------------------------------------------------------------------- |
| 200  | Successful GET/PUT/PATCH                                                                      |
| 201  | Successful POST that created a resource                                                       |
| 204  | Successful DELETE with no body (use `new Response(null, { status: 204 })`)                    |
| 400  | Validation error (`ErrorCodes.VALIDATION_ERROR`)                                              |
| 401  | Auth missing/invalid (`ErrorCodes.UNAUTHORIZED`)                                              |
| 403  | Auth valid but forbidden — currently unused; reserve `ErrorCodes.UNAUTHORIZED` if you need it |
| 404  | Resource not found (`ErrorCodes.NOT_FOUND`)                                                   |
| 409  | Slug conflict / duplicate key (`ErrorCodes.CONFLICT`)                                         |
| 429  | Rate limit (`ErrorCodes.RATE_LIMIT_EXCEEDED`)                                                 |
| 500  | Unhandled — `withErrorHandler` returns this automatically                                     |

## Cache Invalidation

After any mutation that affects a public page, call `revalidatePath` for every affected route. Common pairs:

- Project create/update/delete → `revalidatePath("/projects")` and `revalidatePath("/")` if `featured`.
- Project or post by slug → `revalidateDetailPages("/projects", [existing.slug, project.slug])` from `@/lib/revalidate`. Pass both slugs so a renamed or unpublished page does not stay cached. It also refreshes the share image.
- Site settings → `revalidatePath("/", "layout")`, because the shared layout shows them.
- Blog post → `/blog` and `/blog/${slug}`.
- Hero / About → `/` (About also `/about`).

Any update or upsert of an entity with `*Ja` columns must spread `clearStaleTranslations(model, existing, data)` from `@/lib/stale-translations` into its update data. Otherwise text removed in English stays public in Japanese.

## Rate Limiting

[src/lib/rate-limit.ts](src/lib/rate-limit.ts) is Upstash-backed (sliding window via `@upstash/ratelimit` on `@upstash/redis`). Public API: `rateLimit(key, limit, windowMs)` (async — `await` it) and `getClientIp(request)`. Returns `{ success, remaining, resetTime }`. Limiter instances are cached per `(limit, windowMs)` tuple, so calling from a hot path is fine. Fails closed on Upstash errors (logs and blocks the request) so a Redis outage can't bypass rate limits. Requires `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (set in `.env` locally and wired through [amplify.yml](amplify.yml) for production). Used today by contact (5 req / 15 min per IP), upload (20 req / 1 min per IP), per-entity import (10 req / 1 min per IP), unified import (5 req / 1 min per IP), and export (30 req / 1 min per IP).

## Public vs Admin Endpoints

- **Public POST endpoints** (currently only contact): rate-limit, honeypot, no auth.
- **All other mutations:** `requireAuth` or `requireAuthOrApiKey(request)` first, then validate.
- **Public GET endpoints:** no auth, but if a param can expose admin data (`?status=`, `?visible=`), require `requireAuthOrApiKey(request)` for **every value except the public one**, never just for the known admin values. Use `getVisibleFilter(request)` from `@/app/api/visibility` for `visible`.
- **`GET /api/admin/dashboard-stats`** — admin-only aggregate endpoint. Returns counts (projects, posts, messages, skills), published/draft breakdowns, certification expiry data, recent unread messages, merged recent activity (projects + posts sorted by `updatedAt`), a content completeness checklist, and `translationStats` (JA translation coverage across 7 entity types). Uses `requireAuthOrApiKey`, uses `groupBy` to consolidate counts (projects by status, posts by status, messages by read/archived). Response shape: `{ data: DashboardStats }` (single resource envelope).
- **`GET /api/admin/dashboard-external`** — admin-only endpoint that fetches live status from external services in parallel: Sentry REST API, AWS Amplify SDK (dynamic import), production health ping, and GA config check. Each source degrades gracefully (returns `{ configured: false }` or `null`) when env vars are missing. Uses `requireAuthOrApiKey`, `AbortSignal.timeout()` for external HTTP calls. Response shape: `{ data: ExternalStats }` (single resource envelope).
- **`/api/skills` and `/api/skill-categories`** — skills support `visible` filtering plus grouped responses; skill categories are a separate reorderable resource.
- **`/api/upload`** — authenticated multipart upload endpoint for projects, blog, profile, logos, certifications, resume PDFs, and education documents. Images are processed by `src/lib/image-processor.ts`; files are stored in S3 and returned as CloudFront URLs.
- **`/api/resume/download`** — public resume download endpoint.
- **`GET /api/health`** — public health check endpoint. No rate limiting. Wrapped in `withErrorHandler`. **The DB probe is opt-in and admin-only.**
  - `GET /api/health` (default) — liveness only, **no database access**. Returns `{ data: { status: "ok", timestamp, database: "skipped" } }`, HTTP 200.
  - `GET /api/health?deep=1` — needs the admin session (`requireAuth`; 401 otherwise), then runs `prisma.$queryRaw\`SELECT 1\``. Returns `{ data: { status: "ok"|"degraded", timestamp, database: "connected"|"disconnected" } }`, HTTP 200 (ok) or 503 (degraded).

  Why the default is shallow: all `/api/*` routes are `no-store`, so an unconditional `SELECT 1` here means every caller — an uptime monitor, or the admin dashboard's own site-health card — wakes the Neon compute. Neon only scales to zero after 5 idle minutes, so a frequent shallow ping alone kept it awake and contributed to the Aug 2026 quota exhaustion. `fetchSiteHealth()` in `dashboard-external/route.ts` calls the shallow public URL, so the card reports genuine end-to-end reachability, and checks the database itself.

## Import/Export Routes

Every entity has `export/route.ts` (GET) and optionally `import/route.ts` (POST). These follow the standard skeleton with two exceptions:

- **Export routes return raw file content** (JSON or CSV) with `Content-Disposition: attachment` headers — NOT the `{ data: T }` envelope. This is intentional: the browser downloads the file directly via `<a href="/api/entity/export?format=json">`. Do not wrap export responses in `{ data: ... }`.
- **Import routes accept `{ items: T[], mode: "create" | "upsert" }` for collections** and a bare object for singletons. They return `{ data: { created, updated, skipped } }`.

**Unified export/import** (`src/app/api/admin/export/unified/route.ts`, `src/app/api/admin/import/unified/route.ts`) operate across all entities at once:

- `GET /api/admin/export/unified?format=json` — exports all entities into a single JSON file (raw `Content-Disposition: attachment`, same as per-entity exports). Skips entities with `importDisabled` (messages). Rate-limited at 30 req/min.
- `POST /api/admin/import/unified` — accepts `{ mode: "create" | "upsert", hero?: {...}, projects?: [...], ... }` with 10 MB max body. Processes in a transaction. Returns `{ data: { results, totalCreated, totalUpdated, totalSkipped } }`. Rate-limited at 5 req/min.

The admin UI lives at `/admin/import` ("Import / Export" in the sidebar). Shared logic: `src/lib/import-export/unified-import.ts` (`IMPORT_ORDER`, `unifiedImportBodySchema`, `validateUnifiedImport()`).

Shared utilities live in [src/lib/import-export/](src/lib/import-export/):

- `entity-configs.ts` — central registry of per-entity config (unique keys, array/JSON/numeric fields, schemas, revalidation paths)
- `csv-utils.ts` — CSV flatten/unflatten with formula injection protection
- `validation-helpers.ts` — row validation, field stripping, unique key lookup
- `unified-import.ts` — `IMPORT_ORDER`, `unifiedImportBodySchema`, `validateUnifiedImport()` for the unified endpoints

When adding a new entity, add its config to `entityConfigs` in `entity-configs.ts` and create the corresponding `export/route.ts` and `import/route.ts` following the existing patterns.

## Translation Endpoint

`GET /api/admin/translate` and `POST /api/admin/translate` — translates content entities to Japanese using Claude Haiku (`claude-haiku-4-5-20251001`). Requires `ANTHROPIC_API_KEY` env var for `POST`.

- Auth: `requireAuth()` (browser-admin only — not accessible via API key).
- `GET` returns `{ data: { projectIds: string[]; blogPostIds: string[] } }` so the admin UI can build a translation plan.
- `POST` requires `{ target }`, where `target` is one of `hero`, `about`, `settings`, `experience`, or `education`; for item targets use `{ target: "project", id }` or `{ target: "blogPost", id }`.
- `POST` returns count buckets: `{ data: { hero, about, settings, projects, blog, experience, education } }`.
- Has a detailed system prompt that includes name kanji mappings (朝倉優太) and company name overrides to ensure consistent proper-noun handling. The system prompt uses prompt caching (`cache_control: {type: "ephemeral"}`) — the first call in a translation run writes the cache, and subsequent calls within 5 minutes read from cache at ~90% input token discount.
- Called from the admin translations page (`/admin/translations`) which shows a progress bar and last-updated timestamp.
- Production constraint: Amplify Hosting SSR times out long requests at roughly 28-30 seconds. Keep the translation workflow item-by-item; do not collapse projects/blog posts back into collection-sized Anthropic calls.
- Rate limit: treat as a heavy operation. The admin page intentionally makes several small sequential `POST` calls for one button click; do not call it from a tight loop.

## What Not to Do

- ❌ Don't `try/catch` inside the handler — let `withErrorHandler` catch. Only wrap when you need to convert a specific error to an `ApiError`.
- ❌ Don't return `NextResponse.json` — use `Response.json`. Both work; the codebase standardizes on the global `Response`.
- ❌ Don't sanitize HTML on the way out (`rehype-sanitize` does that for markdown). Sanitize untrusted markdown/HTML on the way IN if it's stored — see audit note #7.
- ❌ Don't re-export `prisma` per route. Import from `@/lib/prisma-client`.
