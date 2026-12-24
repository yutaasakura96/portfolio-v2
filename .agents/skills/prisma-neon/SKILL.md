---
name: prisma-neon
description: Use when testing a risky Prisma migration on a temporary Neon branch before production, such as dropping or renaming a column or changing a large table.
---

# Test a migration on a Neon branch

The rules are in [prisma/CLAUDE.md](../../../prisma/CLAUDE.md). This covers only the branch test. Ask before creating or deleting a branch.

The CLI is `neon` (`npm i -g neon@latest`). It reads `NEON_API_KEY` from the environment. Pass `--project-id`, because without it some commands prompt and hang.

```bash
set -a; . ./.env; set +a

# 1. Branch from production, which copies its data
neon branches create --project-id "$NEON_PROJECT_ID" --name test-<name> --parent production

# 2. Point only this shell at the branch. Migrations use DATABASE_URL.
export DATABASE_URL="$(neon connection-string test-<name> --project-id "$NEON_PROJECT_ID")"

# 3. Apply, then run the queries the change affects
npx prisma migrate deploy
npx prisma migrate status

# 4. Clean up
neon branches delete test-<name> --project-id "$NEON_PROJECT_ID"
unset DATABASE_URL
```

The branch holds a copy of real production data, including contact messages. Delete it when done.
