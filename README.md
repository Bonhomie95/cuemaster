# CueMaster

React Native / Expo 57 mobile pool game with an original Blender table, shared TypeScript physics, and a MongoDB-backed club. Web is a local inspection surface for the same app, not the target release platform.

## Run on this Mac

```sh
npm --prefix mobile ci
npm --prefix server ci
npm run dev
```

The launcher starts an isolated local MongoDB on `127.0.0.1:27028`, the API on `127.0.0.1:4000`, and Metro on the first free port from `8081` (it prints the URL, and tells the API to accept that origin; another project holding 8081 used to serve the wrong app here). Set `WEB_PORT` to pin it. MongoDB files live in `.data/mongo`. It reuses existing services and only stops processes it started. MongoDB must be installed (`mongod` is already available on this Mac).

Open the printed preview URL. Guest play works without OAuth keys. The native app uses custom native modules and needs a development build, not Expo Go.

- `npm run ios` / `npm run android`: build and launch the native app; keep the API running.
- Run `npm run check` for both TypeScript projects, the game tests and the API suites. The API tests use a disposable database on the local MongoDB instance.
- `npm run api`: API only. Reads `server/.env` when run this way.
- `npm --prefix mobile run benchmark`: desktop simulation benchmark; not a mobile frame-rate certification.

For Atlas, set `MONGODB_URI` and `MONGODB_DB` in `server/.env` using `server/.env.example`. Do not put database credentials in mobile environment variables. Physical phones need a reachable API URL; see [service setup](docs/SERVICES.md).

## Render and simulator troubleshooting

The API is hosted at `https://cuemaster-api.onrender.com`. Its public health check is
`https://cuemaster-api.onrender.com/health`; a healthy response is
`{"ok":true,"database":"mongodb"}`. A free Render service sleeps when idle, so the app allows
65 seconds for its initial catalog/config connection. Subsequent requests retain their normal
timeout. The table models and ball textures are bundled in the app and do not download from Render.

The app expects `competitionVersion: 2` or later from `/config`. Deploy the matching server before releasing the app. An older server leaves offline practice available. To inspect the service with an authenticated Render CLI, run the following commands.

```sh
render whoami
render services --output json
render logs --resources srv-db1nu85g1s2s73b2tbt0 --limit 30 --output text
render deploys list srv-db1nu85g1s2s73b2tbt0 --output json
```

If authentication expires, run `render login` and complete the sign-in in your browser.
Do not paste Render API keys or database passwords into chat. The dashboard is
[CueMaster API](https://dashboard.render.com/web/srv-db1nu85g1s2s73b2tbt0).

Render settings: repository root directory empty, build `npm --prefix server ci`, start
`npm --prefix server start`, health check `/health`. Keep the repository root available:
the API imports shared physics and rules from `mobile/src`. Set `HOST=0.0.0.0` (the code also
defaults to this on Render), and let Render provide `PORT`. Production requires the database,
CORS, proxy trust and legal settings in `server/.env.example`; store them in Render's Environment
tab. `mobile/.env` leaves `EXPO_PUBLIC_API_URL` empty so local builds use the `npm run dev` API;
set it to `https://cuemaster-api.onrender.com` there for phone testing against the hosted API and
in your mobile build environment, then rebuild the app after changing it.

For native testing, use a development build rather than Expo Go. Regenerate/build native code
with `npm run ios` or `npm run android`; Metro refresh cannot update native startup code.
The iOS config plugin enables Expo's scene lifecycle, required for iOS 27. Native rendering skips
the floating-point room-reflection bake and multisample antialiasing to avoid blocking software
simulator graphics. The compatibility table is playable while 3D loads. If no scene draws
within seven seconds of opening a table, the app keeps the compatibility table and offers
**Retry 3D**. Native debug checks never read pixels synchronously from EXGL. Keep remote JavaScript
debugging disabled when testing Expo GL.

## Available flows

- **Online 1 vs 1** pairs players at the same venue over WebSockets. The server replays each stroke, owns the shot clock and settles the pot, a crate, XP and trophies in one write. When the queue is quiet a house opponent can fill the seat.
- **Friend tables**: a five-letter room code, shared as a tappable `https://<api>/join/CODE` link that opens the app (`server/src/links.ts`).
- **Invite codes**: both players get 500 coins and 10 rubies once the newcomer wins three refereed matches (computer matches the server replayed, or online racks won against the house; `server/src/invites.ts`).
- **Daily rewards** include the seven-day login streak, four-hour gift, three daily missions, a completion bonus and the season pass. Days 5 and 7 of the streak, the missions bonus and some free pass tiers pay a crate, or its fixed coin value when all four slots are full. The paid pass track pays fixed coins and rubies only, so no crate is ever sold.
- **Prize wheel** (`rollWheel` in `server/src/daily.ts`, `SpinWheel` in `mobile/src/app/DailyRewards.tsx`): one free spin per UTC day and up to three more for a rewarded video. The server rolls and pays the prize in one write; the wheel then stops on it. Spins are never sold and the odds are on `/legal/odds`. No mission asks for a spin, because Play 18 to 23 and iPhone 24 to 30 have no wheel.
- **Daily Aim** gives one free attempt per UTC day. The day determines the angle and distance. The server replays the shot, checks the target and credits the result once.
- **Weekly leagues** group up to 50 players per division. Public wins determine rank and the first player to reach a tied score leads. Promotion earns that league's crate.
- **Shop** (`mobile/src/app/Shop.tsx`): coin packs, ruby packs, a one-time starter pack, the season's premium pass, the piggy bank, and three free-coin videos a day.
- **Piggy bank**: every finished online or computer match drops coins into a locked bank (100 a win, 40 a loss, up to 5,000) in the result's own write. The shop shows what it holds; `piggy.break`, a consumable credited through the same `/store/claim` verification, pays out whatever it holds at that moment and empties it. It is offered from 1,000 coins up.
- **Home and menus**: picture cards for each way to play, daily rewards and the shop in side columns, everything else under More (profile, leaderboard by trophies or level, weekly leagues, invites, tournaments, practice, tables, cues, settings, How to play). New players pick a name and flag, and get a three-step coaching overlay on their first table.
- **Sound**: every table and interface sound is synthesised by `tools/build_sounds.py`; one switch in Settings silences both.
- Branded native splash that hands over, as soon as its picture is on screen, to an entry screen drawn at random from seven Blender renders of the club room at different venues and angles (`tools/build_entry.sh`, `entryArt` in `mobile/src/app/art.ts`) with one of five tips; it shows for at least 1.5 s. The welcome page uses the same picture. Guest entry and a club home; offline practice remains accessible when the API is unavailable.
- Profile name, country, two original avatars, persistent account progress and account deletion.
- **City ladder** spans 14 tables from Lagos to Monaco. Levels and verified wins at the previous venue unlock them. Online and friends’ matches cost the city’s stake and the winner takes both; computer, pass-and-play and tournament play is free.
- Six practice challenges, verified first-clear XP/coins, repeatable free practice, daily gifts.
- **Reward crates** (`server/src/rewards.ts`, `mobile/src/app/Rewards.tsx`): a win seals one of six crate tiers. There are four slots, twelve crates a day and one unlock at a time. A crate opens when its timer ends, a rewarded video takes one hour off a started crate (twenty a day), or rubies open it at once at one ruby per started hour. The premium pass halves the timers. Contents are fixed when the crate is earned, so a speed-up only buys time. The odds are published at `/legal/odds`.
- **Which apps see crates**: the app sends `X-CueMaster-Competition: 3`. The first 1.0.3 builds (Play 18 to 22, iPhone 24 to 29) send 2 and have no crate screens, so `showsCrates` gives them the fixed coin value instead; crates they win from matches wait in their slots. Apps from 1.0.2 and earlier send no header and still have crate screens.
- Coins and rubies permanently unlock cues. Optional purchases use store-verified receipts. A rewarded video takes an hour off a crate or grants a fixed coin amount; AdMob's signed server callback grants it, never the device.
- **Free tournaments** use verified drill scores. Administrators publish the dates, capacity, rules and fixed coin and ruby awards for each place. When the window ends, submissions stop. Closing the event in the console credits each eligible finisher once.
- Native Google sign-in and iOS Apple sign-in, with server-side identity-token verification. A button appears only once the server has that provider configured; on iPhone, Google also needs its client id in the build and Sign in with Apple beside it (guideline 4.8). Until then the game is guest-only.

- Daily Shot: one seeded layout a day, identical for everyone, scored by fewest verified shots. The leader's run plays beside you as a translucent ghost cue ball. 50 XP on the first verified run each day.
- City trick-shot packs: two referee-verified layouts per venue, 28 in all. Clearing both stamps the city in the practice-lab passport.
- XP for verified play: re-clearing any drill pays 20 XP (ten a day), event entries pay 100 XP once, so progression no longer stops at level 7.
- Open competitions can run on any drill the referee can replay; the admin console has a drill picker.
- The server regenerates the computer’s shots from a match seed and verifies the player’s recorded actions before granting progress.
- Replay codes: Table settings → The practice room shares the current run as a `CM1:` code and plays a pasted one. Shared runs never count as the viewer's own.
- Eight rivals each have a playing style the planner uses (safe, steady, power, spin) and a motto on the match card.
- Physics coach: after a missed practice shot the footer says what the engine saw, in degrees off the nearest pocket, with aim-fuller or aim-thinner advice.
- Living landmarks: each city inlay carries an animated light, and London keeps its clock hand.

Drag the cue or touch the cloth to aim. Direct cue dragging starts enabled and can be switched off in Settings. The AIM wheel makes fine adjustments. Pull down on the left to set power and release to shoot, or return to zero to cancel. A red slash shows a wrong first contact for either shooter. On call-shot tables a gold ring marks the chosen pocket. Tap that pocket again to follow the aim line.

## Art and implementation

`mobile/assets/models/cuemaster-table.blend` and `mobile/assets/lounge/lounge.blend` are editable originals. Rebuild table and club images with `tools/build_table.py`, `tools/build_lounge.py` and `tools/build_hero.py` (welcome art) using Blender's background mode. `tools/build_details.py` creates the ball-number masks (Pillow). `tools/build_icons.py` renders the coin, ruby, pack, gift and pass art from Blender primitives (`blender -b --python tools/build_icons.py`), and `tools/build_sounds.py` synthesises every sound (numpy).

`node tools/ui-walk.mjs` (with `npm run dev` running) plays the whole app in headless Chrome as two players: every page, the daily systems (Daily Aim included), the shop and piggy bank, a computer match, an online match between the two players (checking both phones end on the same table), a friend room, and the weekly league both players land in. It fails on any console error or missing control; `--store` saves store-size screenshots to `artifacts/store-screenshots/`.

`mobile/src/app` contains club screens, API client and provider integration. `mobile/TableGame.tsx` contains the match screen. `server/src/catalog.ts` defines progression, venues and events. `server/src/verify.ts` replays the same engine used by the client before granting rewards.

## Public pages

The API serves the pages both stores require, at `/legal/privacy`, `/legal/terms`,
`/legal/support` and `/legal/delete-account`, all linked from Profile → Legal & support. They
show a draft banner until `PUBLIC_BASE_URL`, `PUBLIC_SUPPORT_EMAIL` and `PUBLIC_POLICY_DATE`
are set, and production start-up refuses to run without them.

A release build whose `EXPO_PUBLIC_API_URL` is not HTTPS refuses every request and says so on
screen, rather than appearing to work and then failing in review.

## Ads and purchases

`mobile/app.json` holds the AdMob identifiers in its `react-native-google-mobile-ads` block —
one place, read by both the Android gradle plugin and the app. They default to Google's public
test units so the whole flow runs today; a release build refuses to compile until they are
replaced. Point each rewarded unit's server-side verification at `https://<api>/ads/reward`.

Purchases go through `expo-iap` (`mobile/src/app/billing.ts`) and are credited only by
`POST /store/claim` in `server/src/store.ts`, which verifies each StoreKit 2 transaction offline
against Apple's root certificate and each Play purchase with the Play Developer API, then
credits it exactly once. `STORE_BILLING` lists the enabled platforms (`ios`, `android`);
Android also needs `GOOGLE_PLAY_SERVICE_ACCOUNT`. A platform that is not enabled answers 503 and
credits nothing. Store setup is in [what only you can do](docs/release/OWNER-CHECKLIST.md), and the first upload, step by step, in [RELEASE.md](RELEASE.md).

Store builds: `eas.json` has `beta` (TestFlight or a Play testing track, Google's test adverts allowed) and `production` (`CUEMASTER_RELEASE=1`, which refuses to build until `npx eas-cli init` has written the EAS project id into `app.json` and the AdMob ids are real). Both point at `https://cuemaster-api.onrender.com`. iPhone only for the first release (`supportsTablet: false`); Android release bundles are built locally with the upload key in `~/.cuemaster-release/`.

## Administration

`http://localhost:4000/admin/` is a separate console with its own accounts. The owner can
create, edit, publish, close and delete tournaments; deletion is blocked while an event is open
or once players have entered, and every deletion is kept in a permanent audit log. Its Activity
view shows player counts, the tables in play and the last 20 matches. The first owner signs up on
the page itself with `ADMIN_SETUP_KEY` (see `server/.env.example`). See
[administration](docs/release/ADMIN.md).

## Release boundary

Online matches and private tables run in one process. Use a single always-on server to retain live queues and tables. Tournaments currently rank verified drill attempts.
