# Portfolio v2

Bilingual (EN/JA) portfolio site plus an admin CMS. Next.js on AWS Amplify, Neon Postgres.

This is the shared instruction file for every coding agent. It holds only what the code can't tell you; see `package.json` for versions and scripts. Area rules are in [src/CLAUDE.md](src/CLAUDE.md), [src/app/api/CLAUDE.md](src/app/api/CLAUDE.md) and [prisma/CLAUDE.md](prisma/CLAUDE.md). Claude Code loads them when you open files there; other agents should read the matching one first.

## Environments

Dev and production are separate Neon branches with separate data.

| Environment                      | Neon endpoint            | MCP server       |
| -------------------------------- | ------------------------ | ---------------- |
| Local (`localhost:3000`, `.env`) | `ep-royal-resonance`     | `portfolio`      |
| Production (`asakurayuta.dev`)   | `ep-wandering-butterfly` | `portfolio-prod` |

- Writes through `portfolio-prod` change the live site. Confirm which environment is meant before changing content.
- The Neon MCP server can run SQL on production and delete branches. Confirm the target branch before any write.
- Amplify deploys every push to `main`, including pending database migrations.
- Production variables live in the Amplify Console and reach the app only if [amplify.yml](amplify.yml) writes them to `.env.production`. A new variable needs both.
- Name AWS variables `APP_AWS_*`. Amplify reserves `AWS_*`.

## Decisions to keep

Each of these looks like something to tidy up, and each caused or prevents a real failure.

- **Neon adapter:** use `PrismaNeon` (WebSocket). `PrismaNeonHttp` caused repeated `fetch failed` errors on Lambda cold starts. Keep both Neon packages in `serverExternalPackages`.
- **`three` stays on 0.182.** r183 deprecated `THREE.Clock`, which the installed `@react-three/fiber` still uses. Upgrade when fiber stops using it.
- **`HeroBlob` keeps its `WebGLErrorBoundary`.** Without it, old mobile browsers crash the whole page. Its shader uniforms are a module-level constant because the React Compiler lint rules reject them in hooks.
- **`turbopackFileSystemCacheForBuild` stays off.** Amplify ships all of `.next`, and the cache pushes it past the size limit.
- **`revalidate` stays at 3600 on public pages.** Shorter values keep Neon awake and once exhausted the monthly quota. Details in [src/CLAUDE.md](src/CLAUDE.md).
- **Public URLs are hardcoded to `https://asakurayuta.dev`.** `NEXT_PUBLIC_APP_URL` is localhost in dev, so don't use it for share links or OG tags.
- **Auth tokens stay in HTTP-only cookies,** never `localStorage`.
- **No Zustand, and only two locales.** Discuss before changing either.

## Working here

- Branch before editing source. A hook blocks edits on `main` and `develop`.
- Check library APIs against current docs (`context7`) when unsure. Next.js 16, Prisma 7, Tailwind 4 and Zod 4 differ from older examples.
- Before calling code done, run `npm run build` (includes lint) and `npm test -- --run`. A commit hook runs both again.
- Check UI changes in the browser at `http://localhost:3000` with the Playwright MCP server, not Chrome. Look at the page and the console.
- `npm run lint` also reformats the whole repo with Prettier.

## Git

- Subject line only: `git commit -m "<type>: <short imperative>"` with feat, fix, docs, test, refactor or setup. No body, heredoc or attribution trailer.
- Commit or push only when the user asks.

## References

- [.claude/docs/infrastructure.md](.claude/docs/infrastructure.md): AWS, Neon and environment variable details
- [.claude/docs/feature-roadmap.md](.claude/docs/feature-roadmap.md): planned work
- [docs/](docs/): architecture, setup, features and API reference
