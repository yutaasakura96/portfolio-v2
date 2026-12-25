# Frontend: `src/`

## Structure

- Public pages are Server Components with ISR and read through `src/lib/data/public-queries.ts`, never Prisma directly.
- Admin pages are Client Components and read through `apiClient` with TanStack Query. There is no admin query layer and no Server Actions.
- Components used by both sides go in `src/components/shared/`. Get `src/components/ui/` primitives from `npx shadcn@latest add`.
- Components are `PascalCase.tsx`, hooks are `use-kebab-case.ts`, other modules are `kebab-case.ts`.
- Shared types go in `src/lib/data/types.ts`. Keep admin-only fields out of public types.
- Forms use react-hook-form with a Zod schema from `src/lib/validations/`, and Sonner for toasts.
- Render markdown only through `src/lib/markdown.ts`. It sanitizes; calling remark or rehype directly does not.
- The JWT guard is `src/proxy.ts`. Next.js 16 replaced `middleware.ts` with it.

## Styling

- Tailwind 4 has no config file. Tokens are in `src/app/globals.css`.
- Use theme tokens (`bg-background`, `text-muted-foreground`) so both themes work. Use `dark:` only where no token fits, such as status banners. Code blocks stay dark in both themes on purpose.
- The brand orange is `var(--accent-signature)`. It marks active states.
- Combine conditional classes with `cn()`, and use CVA for variants.
- Animations respect `prefers-reduced-motion`.

## Do not lower `revalidate`

Public pages use `revalidate = 3600` to control cost, not only freshness. Neon's free plan allows 100 CU-hours a month and suspends after a fixed 5 idle minutes. A shorter value lets light traffic keep the database awake. In Aug 2026 that used up the quota, Neon returned HTTP 402, and every page that reads the database failed.

`cache-handler.js` shares the ISR cache between Lambda instances through Redis, so `revalidatePath` publishes edits everywhere at once. For fresher content, add `revalidatePath` to the mutation.

## Queries behind ISR pages must throw

Queries such as `getHero` and `getPublishedProjects` wrap Prisma in `withDbRetry`, which rethrows. If they returned `[]` or `null` on a database error, Next.js would cache a half-empty page for an hour. Throwing keeps the last good page. Do the same for any query behind a page's main section. Other queries may log and return empty.

## English and Japanese

- Pages pass both languages to the client components in `src/components/public/LocalizedContent.tsx`, which pick one. The server never knows the locale.
- `t`, `tArray` and `tJson` take `(record, field, locale)` and read `<field>Ja`, falling back to English. The column must exist and be selected in `public-queries.ts`.
- Static text goes in `UI_STRINGS` in `src/lib/i18n.ts` under both `en` and `ja`, and is read with `ui(key, locale)`.
- Skill and certification content stays English. Their headings are translated.

## Validation schemas

- One file per entity in `src/lib/validations/`, exporting the schema and its inferred type.
- Validate web addresses with `httpUrl()` from `shared.ts`. It rejects `javascript:` and `data:` links.
- Turn `""` into `undefined` for optional fields so empty strings never reach the database.
- Imports must validate with the same schema as manual creation, including refinements.

## Tests

- Vitest, next to the code. Call API handlers directly with a `NextRequest`.
- API route tests mock `@/lib/prisma-client`, so they don't catch migration or query errors. Check those against the dev database.
