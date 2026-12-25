# Database: `prisma/`

Follow the existing models in [schema.prisma](schema.prisma). The generated client is in `generated/prisma/`; import it through `@/lib/prisma-client`.

## Migrations reach production automatically

Amplify runs `prisma migrate deploy` on every build of `main`, so merging a migration applies it to live data.

- A failed migration does not fail the build. [amplify.yml](../amplify.yml) prints "Migration skipped" and carries on, so check the build log after deploying one.
- `prisma.config.ts` uses `DATABASE_URL` for migrations. Nothing reads `DIRECT_URL`. Local commands run against whatever `DATABASE_URL` points at, so check it before migrating or seeding.

## Rules

- Never run `prisma migrate reset` without the user's explicit confirmation. It deletes all data.
- Never run `prisma db push` on a shared database.
- Never edit a migration that has been applied anywhere. Add a new one.
- Renames: edit the generated SQL to `ALTER TABLE ... RENAME`. Prisma generates a drop and an add, which loses the data.
- Dropping a column takes two deploys: stop using it, then drop it.
- Test drops, renames and changes to large tables on a temporary Neon branch first. The `prisma-neon` skill has the steps.

## Changing the schema

1. `npm run prisma:format`
2. `npm run prisma:migrate:dev -- --name <name>`
3. `npm run prisma:generate`
4. Update the Zod schema in `src/lib/validations/`, and for public fields `public-queries.ts` and `types.ts` in `src/lib/data/`.
5. `npm run type-check`

## Conventions

- IDs are `cuid()`. Tags are `String[]`, not a join table. Many-to-many uses an explicit join model.
- Foreign keys state `onDelete` and have an index.
- Bounded text uses `@db.VarChar(n)`, long text `@db.Text`.
- Translated fields have a nullable `<field>Ja` column of the same type (arrays use `[]`), added in the same migration. Skills and certifications have none.
- `seed.ts` must be safe to run twice: use `upsert` with fixed IDs.
