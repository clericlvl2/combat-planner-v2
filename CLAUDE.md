# CLAUDE.md

This file guides Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Combat Planner is a 13th Age combat tracker for in-person play. The DM prepares combats and runs
them from a phone; players follow on their own phones through a link or QR code. One server hosts
many DMs, each with a private account and library. pnpm monorepo, Node 24, React 19 + Mantine 9 on
the client, Hono + SQLite on the server.

## Commands

Every shell first runs `source ~/.nvm/nvm.sh && nvm use` (Node from `.nvmrc`). All commands run
from the repository root.

- `pnpm install --frozen-lockfile`
- `pnpm dev`: web on http://localhost:5173 (`/api` proxied) and server on http://localhost:3000.
- `pnpm check`: `vp check` (Oxfmt format check, Oxlint, type check), `tsc -b`, then
  `scripts/check-{stories,i18n,comments}.mjs`.
- `pnpm exec vp check --fix`: format and apply lint fixes.
- `pnpm test`: Vitest projects `unit` (Node; `packages/*/src`, `packages/*/test`, `apps/*/src`
  `*.test.ts` and `scripts/*.test.mjs`) and `storybook` (every story once with its `play`,
  headless Chromium, locale `ru`, the `narrow` frame and viewport, 320×568).
- One file: `pnpm exec vp test --project unit <path>` or `pnpm exec vp test --project storybook <path>`.
- `pnpm e2e`: Playwright at 320×568 against the real server and a temporary database; port from
  `E2E_PORT`, default 3000. `e2e/sharing.spec.ts` runs against a second server on `E2E_PORT + 1`
  with `COMBAT_PLANNER_TEST_TIMERS=1` (shortened sharing timeouts). `e2e/layout.spec.ts` runs at
  440×956.
- `pnpm build`: the web bundle into `apps/web/dist`, with the pre-rendered landing and About pages
  and the shell of every locale in `dist/prerendered`.
- `pnpm storybook` (port 6006), `pnpm storybook:build`.
- `node scripts/test/run.mjs`: proves `check-stories` and `check-i18n` fail on their fixtures in
  `scripts/test/`.
- `docker compose up --build`: the production image on port 3000.

## Architecture

- `packages/domain`: pure combat model. `types.ts` (units, roles, conditions, health statuses),
  `schemas.ts` (Zod, `LIMITS`), `actions.ts` and `reduce.ts` (every combat change is an action
  reduced into a patch), `undo.ts`, `sort.ts` (turn order), `authorize.ts` (what a DM or a player
  may do), `project.ts` (the player's view of a combat), `sharing.ts` (link and player states and
  their sweep timeouts), `combatFile.ts` (`toCombatFile` exports the combat as `restartedCombat`
  leaves it; `fromCombatFile` imports it under new ids). No I/O.
- `packages/api`: the Hono app and its client.
  - `app.ts` mounts sub-apps: `auth` (Better Auth, email plus optional Google/GitHub; a new
    account's language is the sign-up form language for email, and for a social sign-up cookie
    `cp_locale`, else `Accept-Language` by q-value, else `ru`),
    `auth-providers` (the configured social sign-ins), `combats` behind `requireUser` (CRUD,
    `actions` dispatch, `events` SSE, and `link`: `/combats/:id/link`, `/link/reissue`,
    `/link/stop` for signed player links), `play` (player view and hero claims), `presets`,
    `tags`, `settings`, `account`, `health`, `errors` (`POST /api/errors`, client error reports).
    `onError` stores unhandled server errors through `errors/store.ts` `recordError`.
    `rate-limit.ts` budgets requests per minute and address (`actions`, `events`, `general`,
    `errors`).
  - `sharing/` holds link and connected-player state and closes DM streams of ended sessions;
    `stats/` the daily usage counts (`Europe/Moscow` days) read by the admin page.
  - `db/` is Drizzle over better-sqlite3; migrations in `drizzle/`. `action_log` holds the undo
    stack only; `applied_actions` (`combats/applied.ts`) holds the ids of the last
    `LIMITS.repeatWindow` applied actions of a combat, including claims, releases and undos, so a
    repeated action id answers 200 with the current version and changes nothing.
  - `live/` holds the per-combat subscriber registry and the SSE stream.
  - `client.ts` defines the `ApiClient` interface and its Zod schemas; `hono-client.ts` implements
    it over HTTP and SSE, including reconnect and refetch repair.
  - `contract/apiClientContract.ts`, exported as `@combat-planner/api/contract`:
    `describeApiClientContract`, one `ApiClient` suite run against `createHonoApiClient` over the
    in-process app (`test/contract.test.ts`, `test/inProcess.ts`) and against `FakeApiClient`
    (`packages/ui/test/api/FakeApiClient.contract.test.ts`). The server is the reference: a case
    failing on Fake is fixed in Fake.
- `packages/ui`: every component and screen, built on Mantine.
  - `atoms/`, `molecules/`, `organisms/`, `screens/`; `hooks/` wrap TanStack Query around
    `ApiClient` and hold `useSheetDrag` (drag a sheet down to close) and `useRetained` (the last
    non-null value, for content of a closing overlay). `motion/Reveal.tsx` expands and collapses
    rows. `organisms/Drawer` is Mantine `Drawer`.
  - `api/FakeApiClient.ts` and `scenarios.ts` seed screen stories without a server.
  - `theme.ts` and `layout.ts` hold the tokens; `cssVariablesResolver` publishes them as CSS
    variables (e.g. `--cp-tap-target`). Colours derive in OKLCH from `seeds` through `color.ts`;
    `paletteVariables()` publishes them in groups (`--cp-color-*`, `--cp-role-*`, `--cp-health-*`,
    `--cp-health-tint-*`, `--cp-hp-*`, `--cp-history-temp-*`, `--cp-state-*`,
    `--cp-condition-*`, `--cp-combat-*`); `test/palette.test.ts` checks derivation, contrast and
    colour-vision separation, `storybook/ThemeAudit` shows every token. `layout.header` and its
    `--cp-header-*` variables size `PageHeader`, `CombatHeader` and `PlayerHeader` alike.
  - `i18n/<locale>/<Namespace>.json` for `en de es fr ja ru`.
  - `package.json` declares `"sideEffects": ["**/*.css"]`: a module of `src/` runs nothing at
    import beyond its CSS, so the bundler drops screens a chunk does not use. Global setup belongs
    in a component or hook, not at module scope.
  - `storybook/` holds the decorators (`PhoneFrame`, `withApi`, `withLocale`, `withDocsTheme`) and
    `geometry.ts`.
- `apps/web`: the SPA. `router.tsx` (React Router data mode, session loaders, DM language
  follower; `withViewTransitions` makes every navigation a view transition), `providers.tsx`,
  `routeError.tsx`, `errorReports.ts` (uncaught errors and rejections to `POST /api/errors`, each
  message once, at most 5 per page load, never an `ApiError`).
  - Every route but `root` (with `RouteError`) and `home-<lang>` (`Landing`) loads its screen on
    demand: `lazy: { element }` imports a module of `pages/` (`dm.tsx` for `dm`, `combats`,
    `library`, `settings`, `account`; `combat.tsx`, `about.tsx`, `player.tsx`, `auth.ts` for
    `sign-in` and `sign-up`, `notFound.tsx`), loaders stay eager. `root` and `home-<lang>` stay
    eager because a lazy route in the initial match leaves the router uninitialized, which defeats
    `guestBoot(locale)`. A
    route module imports screens from the `@combat-planner/ui` barrel; `main.tsx` and `router.tsx`
    import only what the first frame needs. `DmPages` prefetches `pages/combat.tsx` once mounted.
  - Locale routes: `router.tsx` builds one layout route per locale (`locale-<lang>`, `handle: {
    locale }`) with the children `home-<lang>` (`Landing`) and `about-<lang>`; `ROOT_LOCALE` `ru`
    has no path segment: its landing is `/` and its About `/about`; the others are `/<lang>/` and
    `/<lang>/about`. `publicPath`, `localeFromPath` and `localeFromCookie`
    (`packages/api/src/locale.ts`) are the one rule for these URLs. `/home`
    (`HOME_DISPATCH_PATH`) is the loader-only "home": a session goes to `/combats`, else the
    landing of the tab guest locale; the app navigates there, never to `/`. The drawer's About opens
    About in the language shown (`useSectionPath`). `LanguageLinks` links every language in the
    landing footer and on a guest's About; the landing also offers the device language, else the
    browser language, as a button when it differs from the shown one.
    `routeLocale.ts` sets i18n from `handle.locale` on public pages (the URL wins over the device
    language and the account language). A page without a URL language (sign-in, sign-up, 404,
    error, expired link) shows the tab language to a guest; while a session is cached, 404 and the
    error page keep the current language, and a fresh load of a 404 by a signed-in DM shows the
    account language (the `notFound` loader reads the cached session and applies its language). The
    device language is `localStorage` `combat-planner.locale` and cookie `cp_locale` (one value;
    where only one holds a locale, that one counts); only an action on this device writes it: a
    language sheet, language link or suggestion choice, a successful Settings language save, a
    successful email sign-up and a social button on the sign-up screen (`localeCookie.ts`). Signing
    in and a failed Settings save
    do not write it. `tabLocale.ts` keeps the tab language in memory: at start the URL language,
    else the device language, else the browser language; a guest's follows viewed public pages and
    explicit choices; when a session appears or ends it resets to the device language, else the
    browser language, and while the session lasts only an explicit choice changes it. A viewed URL
    language is not persisted. After sign-out, an expired session or account deletion the person
    lands on the device language, else the browser language. A reload of `/` shows Russian unless
    the cookie holds another language. A DM page
    shows the account language and follows a changed `session.language` on a session refetch
    without a reload, waiting while a Settings language save is in flight (it runs as a TanStack
    mutation under key `settings`). On the landing a choice also opens that language's landing, on
    a guest About its About. The Fire Opal Media notice (`About:legal`) stays English (`lang="en"`).
    Other open guest tabs follow only after a reload.
  - `main.tsx` passes `guestAtBoot` when `<html>` carries `data-boot="guest"`; `router.tsx` then
    hydrates `home-<locale>` with `guestBoot(locale)`, so the landing renders on the first frame.
    On a pre-rendered About document (`<html data-prerendered="about">`) it renders only once the
    router is initialized, so the lazy route does not blank the page. In `pnpm dev` the `guestBoot`
    plugin in `apps/web/vite.config.ts` dispatches `GET /` like `apps/server/src/publicPages.ts`.
  - `head.ts` builds the head of a page in one language: title, Open Graph and, on the landing and
    About, canonical, hreflang (`x-default` is the English page) and (landing) JSON-LD. No page
    carries `meta description` or `og:description`. The page kind `play` holds the placeholder
    `%COMBAT_TITLE%` and the app icon as image, and `followHead` leaves the served head alone
    there. `FollowHead` in `main.tsx`
    rewrites it on every navigation and every language change, so the tab title and the meta tags
    follow the language shown.
  - `prerender.tsx` renders a locale's landing or About to a string and its head from `head.ts`
    with the `%SITE_ORIGIN%` placeholder; `scripts/prerender.mjs`, run by `pnpm build` after the
    SSR build into `dist-ssr`, writes `dist/prerendered/<lang>/index.html`, `about/index.html`,
    `play.html` and `shell.html` (the shell with the app head in that language) from
    `dist/index.html` and `dist/.vite/manifest.json`. `scripts/og-images.mjs` renders
    `public/og/<lang>-v2.png` by hand; new content needs a new name, because messengers cache an
    image by its URL.
  - `root.css` makes `#root` the phone column: at most 440×956, the size container `screen` and,
    like `.phone` in Storybook, the containing block of the fixed overlays; screen roots stay
    direct children of `#root`. A window wider than 440 shows the column as a phone frame
    (`box-shadow` rings in `--cp-color-border` and `--cp-color-surface`, height
    `min(100dvh - 64px, 956px)`) on a dotted `--cp-color-field` field. `main.tsx` always portals
    `DesktopAside` into `#aside`; `root.css` shows it from 1180 wide, left of the column. A
    screen root with `data-landing` fills the window, without frame or aside. During a view
    transition a pinned screen header (`PageHeader`, a direct child of the screen root) takes
    `view-transition-name: header` unless a `[data-scrim]` is open; `CombatHeader` and
    `PlayerHeader` sit inside the screen's `ScrollList` under a fixed `StatusStrip`
    (`screens/shared/StatusStrip.tsx`) and cross-fade with the page. Transitions run on
    `--cp-page-transition-duration` / `-easing` and are off under `prefers-reduced-motion`.
- `apps/server`: Node entry. It loads `.env`, creates or reads `secrets.json` next to the
  database, serves the API under `/api` and the built web app. It runs TypeScript through Node type
  stripping, with no build step.
  - `publicPages.ts`: `GET /` answers 302 `/combats` with a session, 302 `/<lang>/` when cookie
    `cp_locale` holds another language, else 200 `prerendered/ru/index.html` marked
    `data-boot="guest"`; `GET /about` answers 302 `/<lang>/about` to a guest with such a cookie,
    else 200 `prerendered/ru/about/index.html`, and never redirects a signed-in DM.
    `Accept-Language` plays no part in either; both answer `Cache-Control: no-store` and
    `Vary: Cookie`. `/ru`, `/ru/`, `/ru/about`, `/ru/about/` and `/about/` answer 301 to `/` or
    `/about` with `Cache-Control: no-cache`; the `/ru` 301s stay at least a year (until 2028).
    `GET /home` answers 302 `/`. For the other five languages `/<lang>/` serves
    `prerendered/<lang>/index.html` marked `data-boot="guest"` (a session gets 302 `/combats`),
    `/<lang>/about` serves `prerendered/<lang>/about/index.html`; `/<lang>` and `/<lang>/about/`
    answer 301 with the query kept. Without a pre-rendered file a page falls back to the shell.
    `GET /combats/:id/play` serves `prerendered/<lang>/play.html` with the combat's title for a
    valid token `t` of the current link generation (`linkedCombatTitle`), else "Combat Planner",
    with `Cache-Control: no-store`, `X-Robots-Tag: noindex` and the shell's `Vary`. The
    `%SITE_ORIGIN%` placeholder in pre-rendered pages and the shell is replaced with the origin of
    `BETTER_AUTH_URL`, else of the request. `robots.txt` and `sitemap.xml` (twelve public URLs) are
    routes of the same origin. `/prerendered/*`, `/.vite/*` and `/index.html` answer 404;
    `/assets/*` answers `Cache-Control: public, max-age=31536000, immutable`. The shell,
    `prerendered/<lang>/shell.html` in the account language, else by `localeFromRequest`: cookie
    `cp_locale`, the first supported `Accept-Language` entry by q-value, `ru` without a header, `en`
    for an unsupported one (`index.html` without the file), is served for the client routes (200) and for any other path
    (404), with `X-Robots-Tag: noindex` and `Vary: Cookie, Accept-Language`.
  - `sweeper.ts` runs every minute (`timers.ts`): marks a player link orphaned while its owner
    has no live session and turns it off after `LIMITS.orphanedLinkMinutes`; drops players
    watching without a hero past `LIMITS.watchingMinutes` and player streams without an action
    for `LIMITS.idleStreamHours`; closes DM streams of ended sessions; deletes daily stats and
    error reports past retention and sessions expired more than 14 days ago.
  - With `ADMIN_PAGE=1`: the status page `/admin` (`src/admin/`, version from `APP_VERSION`,
    default `dev`) and `GET /api/health/checks` (200 while no check is red, else 503); without
    it both answer 404. `/admin` has no login of its own.
- `e2e/`: Playwright specs.

Internal packages are imported from source (`@combat-planner/*` → `./src/index.ts`, plus
`@combat-planner/api/client` and `@combat-planner/api/hono-client`) through workspace links and TS
project references. Relative imports carry the `.ts`/`.tsx` extension.

## Conventions

- No comments in `src/**` and `test/**` `.ts`, `.tsx` or `.css`, except directive comments
  (`// eslint-disable-next-line`, `// @ts-expect-error`, `/// <reference`,
  `// @vitest-environment`). Enforced by `check-comments`.
- Six locales with identical keys; no empty value. A non-en value equal to en needs an entry in
  `packages/ui/src/i18n/allow-same.txt`; `ru` contains Cyrillic, `ja` CJK. Enforced by
  `check-i18n`.
- Stories use CSF factories: `import preview from '#.storybook/preview'`, `preview.meta({...})`,
  `meta.story({...})`. A `play` asserts with `expect` from `storybook/test`. `check-stories` fails
  on `.only`, `.skip`, `tags: ['!test']`, `expect(true)`, a sole `toBeDefined()`, or a `play`
  without `expect(`.
- A story is visible only when it differs to the eye from the component's other visible stories
  (default, variant, size, disabled, empty, long content, error, loading, open). A `play` checks only
  the component's own behaviour; a child's pressed, focus, keyboard or close behaviour is asserted in
  the child's stories. A necessary `play` on a state already visible gets `tags: ['!dev']`: hidden
  from the sidebar, still run by `pnpm test`. Near-duplicates are deleted. No story exists for a
  locale: locale is the toolbar global.
- Story names: export names are PascalCase words; the display name (Storybook's start case of the
  export, or `name`, set only where start case garbles an abbreviation such as "HP") is at most 40
  characters. No `Extra` prefix, no codes (`CSF83`), no locale words (`Ru`, `German`), no run of 4+
  digits. A hidden story is named after the checked behaviour (`EscapeCloses`); the main story is
  `Default` unless a state name says more. A visible story sets no `globals.locale`,
  `globals.frame` or `globals.viewport`, which would lock the toolbar; a hidden story may set
  `globals.locale` when its assertion depends on it. Enforced by `check-stories`.
- Atoms and molecules whose stories multiply variant × state show one visible `AllStates` story
  built with `packages/ui/src/storybook/StateGrid.tsx`: rows are variants and sizes, columns are
  states, each cell is labelled `<Row> · <Column>` and cells wrap. States are set statically through
  the attributes the CSS reads (`data-pressed`, `data-focus`, `data-open`, `aria-invalid`,
  `disabled`). `AllStates` carries the `visual` tag (inert, see below).
- `FakeApiClient.failNext(code)` rejects the next call; `holdNext()` leaves it pending, for loading
  states; `holdNextExchange()` applies the next call at once but holds its reply and every document
  it broadcasts until `releaseReplies()`, which delivers the documents first, for sends that race
  their own reply.
- Visual states come from real pseudo-classes and `data-*` attributes (`&:active, &[data-pressed]`),
  never from a `state` prop.
- Focus rings come from the `postcss-preset-mantine` mixins in `postcss.config.cjs`:
  `@mixin focus-ring;` on the focusable control; for a ring drawn on another element,
  `@mixin focus-ring-keyboard;` under the keyboard-focus selector and `@mixin focus-ring-outline;`
  under the `[data-focus]` selector. The ring is 2 px of `--cp-state-focus` inside the control and
  shows on `:focus-visible` only under `(hover: hover) and (pointer: fine)`; on touch the pressed
  state is the only feedback. A control on a non-paper fill sets `--cp-state-focus` to its label
  colour. `-webkit-tap-highlight-color: transparent` is set once on `:root` in `theme.module.css`.
- Screen stories seed state through `FakeApiClient` scenarios and play only their own interaction.
  `UiProvider` takes `motion: 'off'` in Storybook.
- Geometry invariants run after every story (`packages/ui/.storybook/preview.tsx` → `expectGeometry`):
  no horizontal overflow, tap targets at least `layout.tapTarget` (44 px), content inside the phone
  frame, no unintended truncation (an element whose one-line or clamped ellipsis is designed carries
  `data-ellipsis` and is skipped), overlays aligned with the frame, no Latin or Cyrillic word split
  across lines (`wordBreaks`), every `[data-sheet-action]` of an open sheet visible without scrolling
  (`actionsVisible`), a drawer scrim strip at least `layout.tapTarget` wide (`scrimTarget`). A story
  opts out per check through `parameters.geometry`, with a reason string or
  `{ reason, except: '<selector>' }`. The selector must match an element.
- Screen sizes, in `packages/ui/src/layout.ts`: `viewports` holds the frames `narrow` 320×568
  (base width, Storybook default, every test), `phone` 384×832, `large` 440×956 (widest phone, size
  of the wide-window column, `column`) and `desktop` 1280×844. `ranges`: width compact 320–383,
  regular 384–440 (`regularMinWidth`); height short below 700, tall from 700 (`tallMinHeight`).
- CSS reads a range only through the size container `screen`: `@container screen (width >= 384px)`
  / `(width < 384px)`, `@container screen (height >= 700px)` / `(height < 700px)`. No `@media` for
  ranges: in Storybook it reads the iframe, not the frame. `.phone` in `PhoneFrame.module.css` is
  the container `screen`.
- Storybook and the storybook project open in `ru` at the frame `narrow` (320×568); the toolbar
  switches locale and frame (`phone`, `large`, `desktop`). No story exists per size.
- Tap areas smaller than their control use the `::after` pattern
  `inset: min(0px, (100% - var(--cp-tap-target)) / 2)` on a positioned control.
- Screenshot testing is removed: no screenshot project, no baselines. The `visual` tag stays,
  inert, marking stories for future baselines: each component's main or anatomy story, `AllStates`
  and each state that differs in layout, and each screen's main states. A new story that changes
  layout gets the tag; a story that only differs by interaction outcome stays untagged and is
  covered by its `play` and the geometry checks.
- A migration that passes a subquery to `json_set` wraps it in `json((…))`: from SQLite 3.54 a
  scalar subquery loses the JSON subtype and the value is stored as a string. Migrations `0003`
  and `0006` carry this wrap although production applied them without it; that holds while
  Drizzle's migrator runs migrations by timestamp and does not compare hashes (drizzle-orm 0.45).
- Format: Oxfmt, `singleQuote`, `printWidth: 100`.
- Commits: Conventional Commits whose subject states the user-visible result, e.g.
  `fix(ui): the ru restart label fits its button`. Types `feat`, `fix`, `perf`, `revert` show in
  the release notes; `docs`, `chore`, `test`, `refactor`, `ci`, `build` do not.
- Branches: short-lived branches from `main`, merged into `main` through a pull request. The `ci`
  workflow runs `pnpm check`, `pnpm test` and `pnpm build` on pushes to `main` and pull requests
  into `main`, plus `pnpm e2e` on those pull requests. A release is a manual run of the `release`
  workflow on `main`: it refuses a commit without a green `ci` check, computes the version and
  notes with `scripts/release.mjs` (bump `auto` from Conventional Commits, or `patch`, `minor`,
  `major`), creates the tag and GitHub Release, then runs `docker` and `deploy` (GitHub
  environment `production`, waits for the required reviewer's approval).

## Versions

- `vite-plus` 1.5.1 provides the one binary `vp`. `vite` is overridden to
  `npm:@voidzero-dev/vite-plus-core@1.5.1` and `vitest` to 5.1.0 in `pnpm-workspace.yaml`. Test
  code imports from `vite-plus/test` and `vite-plus/test/browser`.
- Storybook 10.6 with `@storybook/addon-vitest`. Its runner resets each story to the Storybook
  `viewport` global, so the test viewport is set in `preview.tsx` (`initialGlobals` `locale: 'ru'`,
  `frame: 'narrow'`, `viewport: 'narrow'`), not in `vite.config.ts`.
- TypeScript 7: `tsc` is the native compiler and the `typescript` package exports no JS API, so
  `scripts/check-stories.mjs` and `scripts/check-comments.mjs` parse with `@typescript/typescript6`.
- Playwright 1.65.2 exact.
- React Router 8 data mode.
- Mantine 9; `postcss-preset-mantine` runs from `postcss.config.cjs`.

## 13th Age glossary

- **Unit**: one combatant in a combat, with a **role**: `hero` (a player character, claimable by a
  player), `enemy` or `ally`.
- **Preset**: a saved unit in the DM's library, added to combats as a copy.
- **Initiative, round, turn**: units act in initiative order; a round ends when every unit has had
  its turn. A combat is in `setup` until it starts, then `active`.
- **Escalation die**: 0–6, heroes add it to attacks. It rises by one each time the turn order wraps
  to a new round, and the DM can set it directly.
- **AC / PD / MD**: Armor Class, Physical Defense, Mental Defense. Temporary modifiers `acMod`,
  `pdMod`, `mdMod` are set by the action `setDefenseMods` and cleared on restart.
- **HP, temp HP**: hit points and temporary hit points; every change is recorded in the HP history.
- **Health statuses** (`healthStatus.ts`): `full`, `wounded`, `staggered` (below half max HP),
  `unconscious` (a hero at 0 HP or below; the app never shows a hero as dead), `dead` (any other
  unit at 0 HP or below). Healing a hero below 0 HP counts from 0.
- **Conditions**: charmed, confused, dazed, fear, helpless, hampered, shocked, stuck, stunned,
  vulnerable, weakened.
- **Player link**: a signed URL (and QR) for one combat. A player opens it and **claims** their hero.
  Players see enemy names, health statuses and conditions, never enemy HP or defenses. Revoking
  the link, or clearing the combat, releases every claim.
