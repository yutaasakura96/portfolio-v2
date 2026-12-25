# API routes: `src/app/api/`

Use [projects/route.ts](projects/route.ts) as the model for a new route.

## Every route

- Wrap the handler in `withErrorHandler` from `@/lib/errors` and let it catch. Throw `ApiError` for expected failures.
- Validate bodies and query parameters with Zod `safeParse`. On failure throw `ApiError(..., 400, ErrorCodes.VALIDATION_ERROR, parsed.error.flatten())`.
- Return `Response.json({ data })`, or `{ data, meta: { total, page, limit, totalPages } }` for paginated lists. Use 204 with no body for empty success, never `{ data: { success: true } }`.
- Paginate with `page` and `limit`, not `pageSize`.
- `await rateLimit(...)`. Without `await`, `result.success` is undefined and every request gets a 429. It blocks requests when Redis is down, on purpose.

Export routes are the exception: they return the raw file with `Content-Disposition: attachment`.

## Auth

Import from `@/app/api/auth`:

- `requireAuthOrApiKey(request)`: normal CMS reads and writes. The portfolio MCP server uses these with an API key.
- `requireAuth()`: browser admin only. Used for API key management, deleting messages, uploads, import, export and the paid translation route. `admin/translate/items` also takes an API key, so the MCP server can save translations.
- `optionalAuth()`: the response differs by login state.

API keys must not be able to manage API keys, and the MCP server has no way to delete messages. Keep both limits.

When a query parameter can expose hidden data (`status`, `visible`), require auth for every value except the public one, not only the admin values you know about. Use `getVisibleFilter(request)` from `@/app/api/visibility` for `visible`.

## After a mutation

- Call `revalidatePath` for every public page that shows the data. Projects and posts also appear on `/`. Hero is on `/`, About on `/` and `/about`. Site settings need `revalidatePath("/", "layout")`.
- For detail pages call `revalidateDetailPages(prefix, slugs)` from `@/lib/revalidate`, also on create. On update pass the old and new slugs so a renamed or unpublished page doesn't stay cached.
- When updating an entity with `*Ja` columns, spread `clearStaleTranslations(model, existing, data)` from `@/lib/stale-translations` into the update. Otherwise text removed in English stays public in Japanese.

## Limits that shape the design

- **Translation** (`admin/translate`) handles one item per request because Amplify ends requests at about 30 seconds. Don't batch it.
- **Health** (`health`) must not touch the database by default. Frequent pings kept Neon awake and helped exhaust the quota. Only `?deep=1` checks the database, and it needs the admin session.
- **Import and export:** each entity is registered in `src/lib/import-export/entity-configs.ts`. A new entity needs an entry there plus its two routes. Import routes call `assertUniqueImportKeys`, so a hidden and a visible row with the same key can't merge. Messages can't be imported.
