# Upload CueMaster: the first release

Everything needed for the first Google Play and App Store upload, in order. **You** marks steps
that need your own accounts, payment details or passwords. Written 2026-11-09; the store rules it
relies on were checked that day (sources at the end). The reference behind it, with more detail
on each service, is `docs/release/OWNER-CHECKLIST.md` in the main checkout.

## Ready now

- **Android builds stay local.** `npx expo prebuild -p android --clean` then
  `./gradlew :app:bundleRelease` (lint tasks skipped) signed with the upload key through
  `-Pandroid.injected.signing.*`; the EAS Android keystore is *not* the Play upload key, so an
  EAS Android build would be refused by Play. Test builds go to the internal track with
  `node tools/play-upload.mjs <service-account.json> --bundle <aab> --internal-only`, which
  leaves the production submission untouched. iPhone builds go through EAS (`--profile beta`
  for TestFlight, `production` for the store); the repo-root `.easignore` keeps the archive small (the desktop app's `.claude/` folder alone is gigabytes).
  When the free plan's monthly iOS builds are used up (it says so after the upload; the count
  resets on the 1st), build on this Mac instead, free, with the same signing:
  `npx eas-cli build -p ios --profile beta --local --non-interactive --output cuemaster.ipa`
  with `LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8` and `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`
  (needs `brew install fastlane`; if `pod --version` then fails, `brew reinstall cocoapods`), then
  `npx eas-cli submit -p ios --profile production --path cuemaster.ipa --non-interactive`.
  Build 10 (15 Nov) went up this way.
- **Play rejection of 16 Nov (fixed):** "Misleading Claims: app store listing mismatch" because the
  Android launcher icon was still Expo's default blue chevron while the listing shows the CueMaster
  card. The adaptive icon layers in `mobile/assets/android-icon-*.png` now come from the same
  artwork as `artifacts/store-listing/icon-512.png`; version code 4 carries the fix. Before any Play
  upload, check `base/res/mipmap-xxxhdpi-v4/ic_launcher_foreground.webp` inside the bundle.
- **House matches resume and verify (19 Nov, version code 5 / iPhone build 11):** an open rack is
  rebuilt from the shot record the phone keeps (`Session.restore`, the referee's own replay), so
  "Rack still open" now offers Continue; and the club finally seeds the rival from the match
  (`session.rng = seededRandom(match.seed)`), without which no house-rival win could ever verify.
- **Touches never reached the table on phones (fixed 20 Nov, version code 6 / iPhone build 12):** the game
  screen wrapped itself in a second `SafeAreaProvider`, whose native view is full-screen and takes
  touches by default (Android ignores `pointerEvents` on it), and the club wrapped that in a plain
  full-screen `View`. Every tap or drag that missed a HUD control stopped there, so tap-to-aim and the
  break's ball-in-hand drag never worked on Android or iOS, from the first commit on. The nested
  provider is gone (Club's own one supplies the insets) and the wrapper is `pointerEvents="box-none"`.
  Verified on the Android emulator: tap or drag places the cue ball anywhere behind the head string,
  and a drag past the line stops at the line. Any new full-screen view above the table must be
  `box-none`.
- **Online match interrupted by "Your result is waiting" (fixed 20 Nov, version code 7 / iPhone build
  13):** the challenge-result watcher in Club skipped free, house and lucky racks but not online ones,
  so the first pocketed ball of an online match posted a bogus practice result (400 "Please check the
  supplied fields") and the dialog covered the table. Online racks are skipped now.
- **Invisible balls (same builds):** the 3D ball meshes were created from whatever rack the scene last
  rendered with, and the scene only re-renders when the table is shown or hidden. A rack change
  underneath it (a drill switch, "New full rack", a match after a drill) left balls without a mesh,
  simulated but never drawn, and a smaller drill left stale balls on the cloth. The forbidden marker
  on "your own" ball was the same fault: the aim line was hitting an undrawn ball in front of it.
  Every ball id now keeps a mesh for the life of the scene and ids missing from the rack are hidden.
  Verified on the emulator (two-ball drill, then New full rack shows all sixteen). To debug online
  sync without a phone, `npx tsx ../tools/online-probe.mts` from `mobile/` plays a live match the
  way the app does and prints every server state that disagrees.
- **Long wins against the computer refused (fixed 9 Dec, version code 15 / iPhone build 22):** the
  phone (Hermes) and the server (V8) answered sin, cos, atan2, exp and pow differently in the last
  bit on 1–17% of inputs (Apple's maths furthest off), and over a rack that grows into a different
  game, so the referee refused most wins ("A recorded placement was not allowed.") or paid nothing
  for them ("Win not verified"). In a simulation of about 30 wins per phone, every one a full game
  of 15 shots or more, the old server accepted about 1 win in 5 from older apps and the new one
  about 1 in 7: older apps are no better off after the update, possibly slightly worse, until their
  players update. Everything the referee loads now uses `mobile/src/physics/detmath.ts`, built from
  + − × ÷ and square root only, which come out the same on every engine and chip;
  `tests/determinism.test.ts` fails if anything it reaches uses the engine's own maths or `**`.
  Verified on the Android emulator and the iPhone simulator (three long computer racks each
  bit-identical to the server, same winners) and with a 26-shot match played through the app,
  which the referee verified and paid. The server cannot ask these or older apps to update. **Never
  change what detmath returns** once these builds ship: every app in players' hands would fall out
  of step with the referee again.
- **Asking old apps to update (from the builds after version code 15 / iPhone build 22):** the server
  sends `minBuild` in `/config` from the Render settings `MIN_ANDROID_VERSION_CODE` and
  `MIN_IOS_BUILD`. A build below its platform's minimum stops at the entry art with "A new version
  is out." and one Update button that opens its store page (`mobile/src/app/outdated.ts`; empty,
  0, a missing build number or one that isn't a plain number lets the player in). Raise a minimum
  only once that build is live in its store for everyone, or players get an Update button with
  nothing to update to. Only builds that contain the check obey it: Android 16 and iPhone 23 on.
  Checked on the Android emulator with a version code 12 build: a minimum of 13 showed the card
  and Update opened the Play Store; with no minimum the app went straight to the club.
- **Whose network is in trouble (Android 16 / iPhone 23 on):** at an online table the phone pings
  every 3 s with its last round trip. Over 1.5 s it shows "Your connection is slow"; no reply in
  8 s counts the socket dead and reconnects, showing "You're offline" when the phone can't reach
  its platform's own internet check (`captive.apple.com` / `connectivitycheck.gstatic.com`) and
  "Reconnecting" when it can (then the trouble is between the phone and us). The server tells the
  opponent "{name}'s connection is slow" when those pings report over 1.5 s or stop for 8 s
  (`NET_QUIET_MS`), and "ok" when they recover; the existing countdown still covers a dropped
  opponent. House players never ping, so nothing is ever said about them. Older apps don't ping
  and see nothing new. The opponent's notes need the server from this change on Render; the
  phone's own notes work against any server.
- **Ad consent:** the app asks AdMob's consent form first (`gatherConsent`) and shows "Ad privacy
  options" in Profile when the rules require it; the AdMob message "WordWar EU consent" covers
  CueMaster's two apps. The API serves `/app-ads.txt` for AdMob's crawler. AdMob keeps both apps on
  "Limited ad serving" until the store listings are live: then Apps → CueMaster → Add store.
- **Android upload file:** `cuemaster-1.0.0-2-closed-test.aab` (version 1.0.0, version code 2),
  in `artifacts/release/upload/` with the store pictures. Signed with your upload key in
  `~/.cuemaster-release/`: copy that folder into your password manager, and keep the `.aab`
  somewhere safe too. It uses Google's test adverts, which is right for a testing track.
- **Store pictures** (same folder): 8 captioned Google Play screenshots (1920×1080), the Play
  feature graphic (1024×500) and icon (512×512), and 8 App Store screenshots for the 6.9″ iPhone
  (2868×1320). All are the real game.
- **Store video** (`artifacts/store-listing/video/`, made with `tools/store-video/`, re-cut 9 Dec):
  26 seconds of one real match in Paris on the final maths: match card, break, one of your pots,
  the house rival swinging onto its line and potting, your black, the Level 11 card and the win
  card (2,000 coins, a sealed crate, XP). The referee verified that win. A full match runs past
  4,000 frames, and "Keep playing" on a level-up card leaves the table, so the win card was taken
  from the frame before it and held.
  `appstore-1920x886.mp4` is the App Store app preview for the 6.9″ iPhone in landscape; it goes
  on with version 1.0.1 once 1.0 is approved, so the 1.0 review is left alone.
  `youtube-1920x1080.mp4` is for Play, which only takes a YouTube link: upload it to YouTube
  (public or unlisted, monetization off, not age-restricted, embedding allowed), then paste the
  video's own link (not a playlist or channel, no time code) under Main store listing → Video.
- **Live server and policy pages** at `https://cuemaster-api.onrender.com`: privacy, terms,
  support, account deletion and reward odds under `/legal/`. The update with the 14 cities
  (250 to a billion), the city unlocks and the video fixes went live on 9 November.
- **Expo project** `bonhomie95/cuemaster` is created and linked. Testing runs on the iPhone
  simulator and the Android emulator for now; the TestFlight upload (section 3, step 3) waits
  until you want it.
- **iPhone only** for this release, so no iPad screenshots are needed (iPads run it in iPhone
  mode). **Guest play only** until you set up Google or Apple sign-in: the sign-in buttons stay
  hidden until then, which both stores accept. **Paid packs stay hidden** on a platform until
  purchases are switched on for it (section 5), so the shop never shows prices it cannot sell.

## 1. Three quick setups (about 30 minutes, You)

1. **Keep the server awake.** dashboard.render.com → `cuemaster-api` → Settings → Instance type
   → **Starter** (about $7 a month). On the free plan the server sleeps after 15 idle minutes
   and every online match in progress breaks.
2. **AdMob (free).** admob.google.com → sign in → Apps → Add app → Android → "not listed on an
   app store yet" → name `CueMaster` → copy the **App ID** (looks like `ca-app-pub-…~…`). Then
   Ad units → Add ad unit → **Rewarded** → name `Crate video` → copy the **Ad unit ID** (looks
   like `ca-app-pub-…/…`). Do the same for iOS. Open each rewarded unit → Server-side
   verification → callback URL `https://cuemaster-api.onrender.com/ads/reward`. Send me the four
   IDs; they are not secret.
   Until those IDs are in, the test builds play Google's sample videos, which never call the
   server back, so a watched video would pay nothing. `ADS_CLIENT_REDEEM` = `1` is therefore set
   in Render → `cuemaster-api` → Environment (since 9 November) so testers' videos pay; delete it
   when the build with your own IDs ships.
3. **Expo account (free).** expo.dev/signup. Expo's cloud builds and signs the iPhone app for the
   App Store, so you never handle Apple certificates yourself.

## 2. Google Play (start today)

**Personal or organization account?** Play Console → Settings → Developer account → Account
details. A personal account created after 13 November 2023 must run a **closed test with at
least 12 testers opted in for 14 days in a row** before Play allows a public release, so start
it today. An organization account (registered with a D-U-N-S number) skips that rule.

1. **Create the app:** Home → Create app → name `CueMaster: 3D Pool Billiards` → language
   English (United States) → **Game** → **Free** → tick the declarations → Create app.
2. **App content** (Policy → App content; the dashboard lists each task):
   - Privacy policy: `https://cuemaster-api.onrender.com/legal/privacy`
   - App access: all functionality is available without special access
   - Ads: **Yes**, my app contains ads
   - Content rating: category Game. No violence, sexual content, drugs or real-money gambling.
     Players see each other's names and can send six preset chat lines, with no free-text chat.
     In-app purchases: yes. Crates are random rewards earned by playing; they are never sold.
   - Target audience: **18 and over** only
   - News app: no. Government app: no. Financial features: none. Health: no.
   - Advertising ID: **No** (the permission is removed from the app)
   - Data safety: see "Privacy answers" below
   - Data deletion: `https://cuemaster-api.onrender.com/legal/delete-account`
3. **Main store listing** (Grow users → Store presence → Main store listing): app name, short
   description and full description from "Store text" below; app icon; feature graphic; the 8
   phone screenshots. Store settings: category **Games → Sports**, your contact email.
4. **Upload the test build:**
   - **Personal account:** Test and release → Testing → **Closed testing** → create a track →
     add your countries → Testers: create an email list with **12 or more Gmail addresses** →
     Create new release → when asked about signing, choose **Google-generated key (Play App
     Signing)** → upload the `.aab` → release name `1.0.0 (2)` → Next → Save → send for review.
     When Google approves it, copy the opt-in link from the Testers tab and send it to your
     testers: each opens it, taps "Become a tester", then installs CueMaster from Play. Keep at
     least 12 opted in for 14 days in a row, then choose **Apply for production** on the
     dashboard and answer its short questions.
   - **Organization account:** Test and release → Testing → **Internal testing** → create a
     release with the same file → add yourself as a tester → install and check → then
     Production (step 6).
5. **In-app products** (Monetize with Play → Products → In-app products): Play first asks for a
   payments profile (bank and tax details, You). Then create the 12 products in the table below
   with exactly these ids, set each price, and **Activate**. Then section 5.
6. **Production release:** this needs a build with your own AdMob IDs (version code 3); I make
   it when you send them. Then Test and release → Production → Create new release → upload →
   roll out.

## 3. Apple App Store

1. **Agreements, tax and banking (You):** App Store Connect → Business → accept the **Paid Apps
   Agreement** → add a bank account → complete the tax forms. Apple will not sell coins or
   rubies until this is active, which can take a few days.
2. **Create the app:** Apps → + → New App → iOS → name `CueMaster: 3D Pool Billiards` → primary
   language English (U.S.) → bundle ID `com.bonhomie.cuemaster` → SKU `cuemaster-ios` → Full
   access → Create. If the bundle ID is not offered yet, do step 3 first; EAS registers it.
3. **Build the iPhone app (when you want TestFlight; You sign in):** run
   `npx eas-cli build -p ios --profile beta --auto-submit` in `mobile/` (or ask me to start it). Answer **Yes** to
   logging in to your Apple account (Apple ID, password, two-factor code), pick **Bonhomie LLC**,
   and accept the defaults to create the distribution certificate, the provisioning profile and
   an App Store Connect API key. If it asks for an app name, use `CueMaster: 3D Pool Billiards`.
   The build runs in Expo's cloud (the Terminal shows a link to follow it), then uploads itself
   to App Store Connect; Apple processes it in 10–30 minutes and emails you. To run it again
   later, use the same command. The `beta` profile keeps Google's test adverts, which is right
   for TestFlight; the build you send to App Review uses `--profile production`, after your
   AdMob IDs are in the app.
4. **TestFlight:** done 15 Nov. The internal group **CueMaster team** receives every processed
   build automatically and the account holder is invited; install the TestFlight app on the
   iPhone, sign in with the team Apple account, open the invite email, install CueMaster. To add
   a colleague: Users and Access → add them to the team first, then TestFlight → Internal Testing
   → CueMaster team → +. Outside testers need an external group (public link) and Beta App
   Review, which is separate from App Review.
5. **In-app purchases:** your app → Monetization → In-App Purchases → + → type **Consumable** →
   reference name → product ID from the table → Create → price → App Store localization
   (display name and description) → review screenshot (any picture of the shop) → Save. All 12
   are reviewed together with version 1.0.
6. **App Privacy:** your app → App Privacy → see "Privacy answers" below. Privacy policy URL:
   `https://cuemaster-api.onrender.com/legal/privacy`.
7. **Age rating:** App Information → Age Rating. Apple's ratings are now 4+, 9+, 13+, 16+ and
   18+. Answer truthfully: no violence, sexual content or drugs; no real-money gambling; the free
   daily prize wheel and earned reward crates are mild simulated gambling; chat is six preset
   lines only. Then choose **18+**, which matches the game's own age gate.
8. **Version 1.0 page:** the 8 screenshots under "iPhone 6.9″ Display"; subtitle, description
   and keywords from "Store text"; support URL `https://cuemaster-api.onrender.com/legal/support`;
   copyright `2026 Bonhomie LLC`; Build → choose the production build; In-App Purchases → add all
   12; App Review Information → sign-in required **No**, your name, phone and email, and paste
   the review notes; Version Release → **Manually release this version**. Also App Information →
   category Games → Sports (secondary Board), and Pricing and Availability → Free. Then **Add
   for Review → Submit for Review**. Review usually takes one to three days.

## 4. Send me

1. The four AdMob IDs (two app IDs, two rewarded unit IDs).
2. Whether your Play account is personal or organization.
3. "Products are created" for each store, so purchases can be switched on.
4. Later, if you turn on sign-in: the Google iOS client ID and URL scheme (section 6).

With the AdMob IDs I put them in the app, build the production Android file (version code 3),
and you run `npx eas-cli build -p ios --profile production` then `submit` again.

## 5. Switching purchases on (after the products exist)

- **Android:** Google Cloud Console → APIs & Services → Library → enable **Google Play Android
  Developer API** → IAM & Admin → Service Accounts → create one → Keys → Add key → JSON. Then
  Play Console → Users and permissions → Invite new users → the service account's email, with
  **View financial data** and **Manage orders and subscriptions** for CueMaster. Put the whole
  JSON file's contents in Render → `cuemaster-api` → Environment → `GOOGLE_PLAY_SERVICE_ACCOUNT`.
- **Both:** Render → Environment → `STORE_BILLING` = `ios,android` (or only the one that is
  ready). The starter pack, the pass's unlock button and the shop's packs then appear on that
  platform with no app update.
- **Test with fake money first:** iOS: buy on the TestFlight build; TestFlight purchases are
  sandbox purchases, nothing is charged and no sandbox tester is needed. Android: Play Console →
  Settings → License testing → add your Gmail, then buy on the testing-track build. Buy one of each kind, and close
  the app in the middle of a purchase once: it must still arrive, once.

## 6. Google and Apple sign-in

Guest play stays: both stores accept it, and a guest keeps their progress on their own phone.
Sign-in lets a player keep it across phones. The buttons appear by themselves once the server
has the keys below; on iPhone, Google shows only beside Sign in with Apple, which is Apple's
rule (4.8).

**Google: done 15 Nov.** Its own Google Cloud project `cuemaster-514818` carries the consent
screen (app name CueMaster, external audience, published) and four OAuth clients: a web client
(the server's audience, `GOOGLE_WEB_CLIENT_ID`), two Android clients for
`com.bonhomie.cuemaster` (the upload key SHA-1 for builds installed by hand and the Play
app-signing SHA-1 `F0:BA:67:…:F1:4B` for anything Play installs), and an iOS client whose
reversed id is the `iosUrlScheme` in `app.json` and whose id is
`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` in `eas.json`. Render already has `GOOGLE_CLIENT_IDS` and
`GOOGLE_WEB_CLIENT_ID`. Build 5 lacks the iOS URL scheme, so Google on iPhone needs the build
that followed; Android works from the Play-installed build.

**Apple: one step left, yours.** Render has `APPLE_CLIENT_IDS` and `APPLE_TEAM_ID`
(`S9XX65426W`); the capability is on the App ID and in build 5. The server also needs a Sign in
with Apple key, which only the Account Holder can create and which Apple lets you download once:

1. developer.apple.com → Certificates, Identifiers & Profiles → **Keys** → + → name
   `CueMaster Sign in with Apple` → tick **Sign in with Apple** → Configure → App ID
   `com.bonhomie.cuemaster` → Save → Continue → Register → **Download** the `.p8` and note the
   **Key ID**.
2. Render → `cuemaster-api` → Environment: `APPLE_KEY_ID` = the key id, `APPLE_PRIVATE_KEY` =
   the whole text of the `.p8`, and, if it is not there yet, `TOKEN_ENCRYPTION_KEY` = 64 hex
   characters (`openssl rand -hex 32`). Paste the key only into Render, never into chat or
   email: the server uses it to cancel a player's Apple sign-in when they delete their account,
   which Apple requires. The Apple button appears on iPhone as soon as the redeploy finishes.

## Products

The same ids in both stores, all **Consumable** in App Store Connect and one-time products in
Play. The server enforces "once per account" for the starter pack and "this season" for the pass.

| Product id       | Gives                                                            | Price  |
| ---------------- | ---------------------------------------------------------------- | ------ |
| `rubies.handful` | 20 rubies                                                        | $0.99  |
| `rubies.pouch`   | 110 rubies (+10%)                                                | $4.99  |
| `rubies.chest`   | 240 rubies (+20%)                                                | $9.99  |
| `rubies.vault`   | 650 rubies (+30%)                                                | $24.99 |
| `rubies.hoard`   | 1,400 rubies (+40%)                                              | $49.99 |
| `coins.pile`     | 2,000 coins                                                      | $0.99  |
| `coins.stack`    | 11,000 coins (+10%)                                              | $4.99  |
| `coins.bag`      | 24,000 coins (+20%)                                              | $9.99  |
| `coins.vault`    | 65,000 coins (+30%)                                              | $24.99 |
| `starter.pack`   | 5,000 coins + 60 rubies, once per account                        | $1.99  |
| `pass.premium`   | The pass's premium track for the current season                  | $4.99  |
| `piggy.break`    | Every coin in the player's piggy bank (sold from 1,000 coins up) | $0.99  |

## Store text

- **Name (both):** `CueMaster: 3D Pool Billiards`
- **Motto:** `The world is your table` (8 Dec, the owner's call: the game is for the world, so no copy leads with one city or country; it replaced "From Lagos to Monaco" everywhere)
- **Play short description:** `8-ball pool around the world: win your way up to the billion-coin table.`
- **App Store subtitle:** `Pool: the world is your table` (set 8 Dec while 1.0 waited for review, which it did not disturb; it replaced "Pool from Lagos to Monaco". Never "8 ball" in the subtitle: a 4.3(a) rejection on 14 Nov)
- **App Store keywords:** `pool,cue,billiards,snooker,multiplayer,friends,trick,shot,spin,offline,daily,league,cities,physics`
- **App Store promotional text:** `Fourteen landmark tables around the world, a Daily Shot everyone plays on the same layout, and online racks refereed by the server. Physics built from scratch.`
- **Category:** Games → Sports (App Store secondary: Board)
- **Never** use another game's name (such as "8 Ball Pool") in store text.

**Full description (both stores; Play still shows the 11 Nov wording until the next `tools/play-upload.mjs` run):**

```
The world is your table. CueMaster is 3D pool across fourteen real cities, each with its own table, landmark and trick shots. Coins alone do not open the next city: you have to win there first, and the climb ends at a Monaco table where the entry is a billion coins.

THE DAILY SHOT
One layout for every player in the world each day. Fewest shots wins.

FOURTEEN CITIES, ONE BILLION-COIN TABLE
Lagos, London, Paris, Tokyo, Dubai, New York, Cape Town, Rio de Janeiro, Cairo, Mumbai, Rome, Sydney, Singapore and Monaco. Each city has its own felt, its own landmark and its own trick shots to learn.

PHYSICS, NOT ANIMATION
Every shot behaves the way it would on the felt: draw, follow and side spin change each rebound, cushions grip, and a ball struck slightly off line rattles in the jaws. Slow-motion instant replay shows exactly how your best shot went in.

PLAY ONLINE, REFEREED BY THE SERVER
• 1v1 online: the winner takes the pot, and every shot is ruled on the server, so nobody can cheat their way to a win
• Invite a friend to a private table with a code or a link
• Rematch, quick chat and trophies for every win
• Weekly leagues from Bronze to Diamond: win the most pots by Sunday to move up

PLAY YOUR WAY
• House rivals that adapt to your form when you want a quick rack
• 2-player pass & play on one phone
• Practice drills for cut shots, spin and clearing the table, and free play offline

PROPER 8-BALL RULES
Groups, fouls, ball in hand and break choices are all here, so a smart safety matters as much as a long pot.

SOMETHING TO WIN EVERY DAY
Daily login rewards, free coins every four hours, a free spin, the Lucky Shot at the prize rings, three daily missions, the season CueMaster Pass, a reward crate for every win and a piggy bank that fills with every match.

SIMPLE CONTROLS, DEEP GAME
Drag to aim, set spin with a touch, pull back for power. Easy to pick up, hard to master.

Reward videos are always your choice, and nothing interrupts a rack.

Chalk your cue, pick a city and break.

Optional in-app purchases. Optional reward videos. Coins and rubies are virtual items with no cash value.
```

**Review notes (paste into both consoles):**

```
1. No account is needed: tap "I am 18 or older", then "Play as guest". Everything can be
   reviewed as a guest.
2. Online matches pair two players waiting at the same venue. When nobody arrives within about
   ten seconds, the player is seated against a computer-controlled opponent from a roster of
   named player profiles, on the same server under the same rules; the Terms of Service state
   this ("Online opponents"). The separate Vs Computer mode is labelled HOUSE in the game.
3. Purchases: coin packs, ruby packs, a one-time starter pack, the season pass (premium track)
   and breaking the piggy bank, which pays the exact coin amount shown in the shop. Crates are
   earned by winning; rubies or a rewarded video only shorten the timer, and a crate's contents
   are fixed when it is earned.
4. The Lucky Shot (Daily rewards → Lucky Shot) is a skill shot: the prize depends only on where
   the cue ball stops, as our server replays the shot. Nothing is drawn at random. The prize
   wheel is free (one spin a day, more for an optional video). Odds and rules for every reward:
   https://cuemaster-api.onrender.com/legal/odds
5. No real-money prizes, no cash-out, no crypto. Coins and rubies have no value outside the game.
6. Account deletion: Profile → Delete account, or
   https://cuemaster-api.onrender.com/legal/delete-account
```

## Privacy answers

**CueMaster's own data:** display name; player ID; game progress and match records; reports a
player writes about another; purchase records (the store's transaction id; no card details ever
reach us). All of it is collected, linked to the player, used for app functionality, never sold
and never used for tracking. Encrypted in transit: yes. Players can delete it: in the app
(Profile → Delete account) and at the delete-account link.

**The Google Mobile Ads SDK** (rewarded video) collects its own data and shares it with Google
for advertising, analytics and fraud prevention, even with non-personalised ads. Declare what
Google lists on its own pages:

- Google Play: https://developers.google.com/admob/android/privacy/play-data-disclosure
- App Store: https://developers.google.com/admob/ios/privacy/data-disclosure

**Apple App Privacy form**, matching the app's privacy manifest: Name, User ID, Purchase History,
Gameplay Content, Other User Content, Payment Info and Other Data, each linked to the user and
used for App Functionality; Advertising Data, not linked, for Third-Party Advertising; plus the
SDK's types from Google's iOS page. Nothing is used for tracking.

## Sources checked 2026-11-09

- Apple age ratings: https://developer.apple.com/news/?id=ks775ehf
- Play testing for new personal accounts: https://support.google.com/googleplay/android-developer/answer/14151465
- Play target API level (API 36 for new apps): https://support.google.com/googleplay/android-developer/answer/11926878
