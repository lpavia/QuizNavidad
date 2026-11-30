# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Trivia game about the lyrics of Spanish-language Christmas songs (salsa, vallenato, merengue, porro…, **not** villancicos — don't call them that). The UI, code comments, docs and commit messages are in Spanish; keep it that way. The full functional/technical spec is `docs/especificacion.md` (section 12 lists the decisions already confirmed with the user — don't re-litigate them).

## Commands

Node ≥ 22.12 (`.nvmrc`). npm workspaces: `packages/shared` (`@quiz/shared`), `apps/admin` (`@quiz/admin`), `apps/game` (`@quiz/game`).

```bash
npm install
npm run dev:admin            # Fastify API (tsx watch, :4310) + Vite UI (:5173, proxies /api/)
npm run build:admin && npm run start:admin   # serves built UI from the API port
npm run dev:game             # http://localhost:5174/QuizNavidad/
npm run build:game           # base from VITE_BASE, default /QuizNavidad/
npm run validate:game-data   # validates apps/game/public/data/questions.json

npm test                     # vitest projects: shared, admin, game
npx vitest run --project admin                         # one project
npx vitest run apps/admin/server/services/services.test.ts -t "LRCLIB"   # one file / test name
npm run typecheck            # tsc in every workspace
npm run lint                 # eslint (includes react-hooks rules)
npm run format               # prettier
```

TypeScript is pinned to `~6.0` because typescript-eslint does not support TS 7. `@quiz/shared` is consumed as source (`exports: ./src/index.ts`), no build step.

## Architecture

Two apps that never talk to each other at runtime; the only link is a JSON file:

```
Admin (local, Node) ── "Exportar para el juego" ──► apps/game/public/data/questions.json ──► Game (static, GitHub Pages)
```

**`packages/shared`** — the contract between both apps: Zod schemas (`Song`, `Question`, `Database`, `LIMITS`), text normalization (`normalize`, `containsNormalized` — accent/punctuation-insensitive, whole-word match, used for validation and dedup via `songKey`), RNG helpers (`shuffle`, `pickDiverse`, `seededRng`), and the two export formats in `export-format.ts`:

- _Full export_ — complete DB backup, re-importable (replaces the DB).
- _Game export_ — only published questions, no lyrics/excerpts, option ids regenerated and shuffled, correct answer stored as `sha256(salt:questionId:optionId)` with a per-export salt (deterrent, not security). The game verifies answers with `isCorrectAnswer`.

**`apps/admin`** — no authentication; listens on all interfaces by default (`HOST=::`, falls back to `0.0.0.0`).

- `server/app.ts` `buildApp({config, repo, ...})` wires routes; tests build the app with injected `fetchImpl` and a fake `questionModel`, so no network is needed.
- `server/db/repository.ts`: the DB is a single JSON file (`apps/admin/data/db.json`, git-ignored because it contains lyrics). Writes are serialized through `repo.update(draft => …)` and saved atomically (tmp + rename); `repo.backup(reason)` before destructive ops (keeps 20). The running server holds the DB in memory — **don't edit `db.json` while Admin runs**; go through the API (e.g. `POST /api/import/full`).
- Long operations (lyrics fetch, generation) are in-memory jobs (`services/jobs.ts`), one at a time, polled by the UI (`GET /api/jobs/:id`).
- `services/playlist.ts` scrapes the public Apple Music page (`<script id="serialized-server-data">`, JSON-LD fallback). `services/lyrics.ts` uses LRCLIB (`/api/get` then `/api/search`), with ≥400 ms spacing and 429 retry/backoff — keep the throttling.
- `services/generator/`: `prompt.ts` (system prompt with the question rules), `claude.ts` (Anthropic SDK structured output, model from `CLAUDE_MODEL`, default `claude-opus-5-5`), `validate.ts` (rejects questions whose excerpt isn't in the lyrics, answer not in excerpt, answer leaked in the question, repeated options, missing `___` in `completar`…), `generate.ts` (one call per song + one retry for missing questions; `toQuestion` shuffles options). Generated questions are created **unpublished** with `origin: "ai"`. Without `ANTHROPIC_API_KEY` everything except generation works.
- `web/`: React UI (tabs: Preguntas, Canciones, Generar, Exportar). The Vite proxy key is `"/api/"` with trailing slash on purpose — `"/api"` would also capture the module `/api.ts`.

**`apps/game`** — static React SPA. `src/game/data.ts` loads and validates `questions.json` with `GameExportSchema`; `src/game/state.ts` is a reducer + `prepareGame`, which picks questions with `pickDiverse` grouped by song so a round avoids repeating songs. The song title is only revealed as a hint, so questions shouldn't be answerable from the title. Only the final score is shown (no per-question feedback during play).

**Deploy**: `.github/workflows/deploy-game.yml` runs on push to `main` touching the game/shared: validates the data, runs `vitest --project shared --project game`, builds with `VITE_BASE=/<repo-name>/` and publishes to GitHub Pages.

## Data notes

- The initial question bank (263 questions, 53 songs, unpublished) was written by hand following `prompt.ts` rules and loaded through the validator; a full export is kept at `apps/admin/data/quiz-navidad-full-2026-11-29-inicial.json`.
- `apps/game/public/data/questions.json` in git holds fictional sample data (`questions.sample.json`, regenerable with `npx tsx apps/game/scripts/make-sample-data.ts`) until replaced by a real export.
- Never commit lyrics or excerpts: they only live in the git-ignored Admin data dir; the game export strips them.
