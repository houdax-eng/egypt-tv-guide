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
