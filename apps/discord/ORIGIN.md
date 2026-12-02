# apps/discord origin

## Source

| Item | Value |
|---|---|
| Source repository | `sunwoo162/iseol-bot` (local clone `iseol-bot`, branch `develop`) |
| Source commit | `f2faf2199643bd9969cdb6445e2c3d03dbe96a5f` (`f2faf21`, "docs: update test baseline after P0-04") |
| Import method | `git subtree add --prefix=apps/discord <iseol-bot> develop` without `--squash` |
| Decision | ADR-012 (`docs/architecture/ADR-012-iseol-merge-into-career-on.md`), task P1-C |

The full Iseol history is kept. The subtree merge commit has `f2faf21` as its second parent, so `git log -- apps/discord` and `git log f2faf21` show the original authors and commits. The subtree merge commit contains no content changes. All P1-C changes are in the commits after it.

## Changes after import (P1-C)

- Removed the music and voice-channel features (D4): `src/commands/music.ts`, `src/commands/voice.ts`, `src/services/music.ts`, and `src/services/voice-{auto-leave,connection,grass,time}.ts`. Also removed their registrations, the `GuildVoiceStates` intent, the voice study-time field on the GitHub profile, the music and voice guild-reset state, and the dependencies that only they used (`@discordjs/voice`, `play-dl`, `libsodium-wrappers`). `ffmpeg` is no longer installed in the Docker image. All other features are kept.
- The app is an npm workspace of the root package. It keeps its own `package.json` and `package-lock.json` for the Docker build. The root lockfile pins the same versions.
- The webhook HTTP server binds to `WEBHOOK_HOST`, which defaults to `127.0.0.1`. GitHub redeliveries are deduplicated by `X-GitHub-Delivery`.

## Decision: placement of the GitHub and Google SDKs

- **For now:** `@octokit/rest`, `googleapis`, and `@google/genai` stay in `apps/discord` only, together with `discord.js`, `zod`, `sharp`, and `dotenv`. They are never added to the root `dependencies`, which stay empty.
- **Backend (`src/`)** stays at zero external dependencies. `npm run verify` enforces this: a `src/` file may import only `node:` built-ins and other files inside `src/`, so a package, `apps/*`, or `node_modules` import fails verification.
- **Later (P1-D and similar tasks):** when GitHub or Google Calendar logic moves into the backend, it is reimplemented with fetch-based REST calls to the official APIs. The SDKs are not imported. Until then, the Discord app is the only process that holds these SDKs and the related tokens (ADR-012, Security and privacy).

## Deferred

- ~~The Google refresh token is still stored in plaintext in `data/google-oauth.json`.~~ Done in P1-K: the token is stored AES-256-GCM encrypted in `data/google-oauth.enc` with the key from `GOOGLE_TOKEN_KEY`; the legacy plaintext file is migrated once at startup (`docs/operations/google-token-encryption.md`). Moving state into the backend WorkStore is P1-K2.
