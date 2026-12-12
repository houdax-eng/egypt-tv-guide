# قنوات مصرية — Egyptian TV guide

A single-page Arabic RTL TV schedule for Egyptian satellite channels, sourced from
elcinema.com, plus a PWA manifest and service worker so it installs on a phone and
opens offline.

## What is here

    main.standalone.tsx   entry point that mounts the app on its own (no Instinct shell)
    build-static.mjs      build script: syncs src/, bundles with esbuild, copies site/
    site/index.html       page shell: RTL, theme colour, manifest link, SW registration
    site/manifest.webmanifest  name, short name, dark theme, icons, standalone
    site/sw.js            service worker: caches the shell, network-first for page loads
    site/icons/           192, 512, 512 maskable, apple-touch 180
    src/                  the app itself (App.tsx, style.css, data.ts, logos/)
    dist/                 build output, this is what gets served

## Build

    npm install
    npm run build

Locally, `src/` is copied from `../tvguide2/src` at the start of the build when that
directory exists, so the Instinct File and this repo never drift while both are live.
In CI the committed `src/` is used. Run `python3 ../tvguide2/refresh.py` first to refresh
the schedule data, then rebuild.

## Deploy on GitHub Pages

Push the repo, then Settings > Pages > Deploy from a branch > `main` / `/docs`, and move
`dist/` to `docs/`, or add an Actions workflow that runs `npm ci && npm run build` and
uploads `dist/`. Either way the site must sit at the root of the served path: the
manifest, the service worker and `start_url: "./"` are all relative, so a project page
at `username.github.io/repo/` works unchanged.

## Android APK (next step, not staged yet)

    npm i -D @capacitor/cli
    npm i @capacitor/core @capacitor/android
    npx cap init "قنوات مصرية" com.mahmoud.tvguide --web-dir=dist
    npx cap add android

then a GitHub Actions workflow on ubuntu-latest with the Android SDK that runs
`npx cap sync android && cd android && ./gradlew assembleDebug` and uploads
`android/app/build/outputs/apk/debug/app-debug.apk` as an artifact. A debug APK is
signed with the debug keystore and installs with "install unknown apps" allowed.

## Decisions still open

- app name: قنوات مصرية (short name قنوات)
- Android application id: com.mahmoud.tvguide (permanent, cannot change after release)
- icon: the green TV mark in site/icons is a placeholder

## Where the grid comes from

Two sources, merged per channel:

- **elcinema.com** for every channel, and the only source for the 78 channels Sat.tv
  does not carry.
- **Sat.tv (Eutelsat)**, the 7/8 West guide, for the 21 Egyptian channels in
  `scripts/sattv-channels.json`. It supplies full calendar days with Arabic titles and
  episode numbers.

`scripts/fetch-sattv.py` writes `scripts/sattv.json` (the Sat.tv grid, 4 days).
`scripts/refresh.py` scrapes elcinema and then merges: a Sat.tv entry replaces every
elcinema entry it overlaps, and the elcinema rows outside that span are kept, so a
channel keeps its morning and gains the rest of the day. Channels whose day came
mostly from Sat.tv are marked `source: "sattv"` in `src/data.ts`.

`scripts/sattv.json` shape:

    {"fetchedAt": "2026-12-12T19:15:20+02:00", "lineup": "1#38",
     "channels": {"1239": {"name": "ام بي سي مصر", "days": [
        {"date": "2026-12-13", "label": "الأحد 13 ديسمبر",
         "entries": [{"iso": "2026-12-13T00:00:00+02:00", "dur": 30,
                      "title": "الحكاية (حلقة163)", "kind": "برنامج", "work": null}]}]}}}

Channel ids are elcinema ids, the same ids the feed already uses. `kind` stays in the
app's three values (مسلسل, فيلم, برنامج); Sat.tv's finer genres are folded into them.

**The Sat.tv fetch needs a real browser and an address Sat.tv accepts.** The site is
behind Cloudflare: a plain request, and also a headless Chromium on a datacenter IP
(measured 12 Dec 2026: HTTP 403, "Attention Required"), gets the block page. So
`fetch-sattv.py` drives headless Chromium through Playwright, posts to the site's own
guide endpoint from the loaded page, and needs an egress address Cloudflare accepts.
Set the repository secret `SATTV_PROXY` (`http://user:pass@host:port`) and the script
routes the browser through it; each run pulls about 4 MB per day of guide.

Without a working proxy the fetch step fails, `scripts/sattv.json` is left untouched
and the feed publishes with the last good Sat.tv grid while elcinema keeps refreshing.
