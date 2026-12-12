# NowOn reminders worker

The app cannot wake itself when it is closed: the web has no on-device scheduling
(Chrome's Notification Triggers was abandoned). So a reminder is a push: the phone
subscribes, this worker holds the reminder and sends it a few minutes before the
programme starts.

## What it stores

- `sub:<endpoint>` — the push subscription, so a dead one can be pruned.
- `rem:<id>` — one reminder: title, channel, start time, lead time. It expires on its own.

Nothing else: no names, no accounts, no schedule. The reminder id is
`startIso|channel|title`, so the same programme tapped twice is one reminder.

## Deploy, once the Cloudflare account exists

    cd server
    npm init -y && npm i -D wrangler
    npx wrangler login                       # or: export CLOUDFLARE_API_TOKEN=...
    npx wrangler kv namespace create REMINDERS   # paste the id into wrangler.toml
    node keys.mjs                            # prints VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY
    npx wrangler secret put VAPID_PRIVATE_KEY    # paste the private value
    # put the public value in wrangler.toml, then:
    npx wrangler deploy

Then set the worker URL in `src/reminders.ts` (`REMINDER_ENDPOINT`), rebuild the site,
the APK and the File, and check `/health` returns `{ ok: true }`.

## Test

    curl https://<worker>/vapid-key        # {"key":"..."}
    curl https://<worker>/health           # {"ok":true,"pending":0}

On Android, with the app closed: tap «ذكّرني» on a programme starting in the next ten
minutes, close the app completely, and the notification should arrive at start minus
five minutes, with the app's icon and name.

On iPhone the same works, but only from the icon on the home screen: a Safari tab
cannot receive push, so the app must be added to the home screen first.

## Security

- The worker only ever posts to a fixed list of push services over HTTPS, matched by exact
  hostname (plus Apple's `*.push.apple.com`), and it never follows a redirect. A subscription
  endpoint comes from the client, so without this the worker would fetch whatever URL it was
  handed.
- A reminder is keyed by the hash of the subscription endpoint, so two devices tapping the
  same programme get two separate reminders.
- Cancelling needs the endpoint and the per-reminder token the worker returned when it stored
  it. Knowing a reminder id alone deletes nothing.
- Reminder times are limited to the next 30 days, ids are sanitised, and one device may hold
  at most 40 pending reminders.
- `APP_ORIGIN` only sets the CORS header; it is not an access check, and nothing relies on it.

## Known limits

- The cron runs every minute, so a reminder can land up to a minute late.
- A reminder is dropped once it is half an hour past its start.
- Every push must show a notification; a silent one is not allowed, and three of them
  make the phone drop the subscription.
- A phone that deletes the home-screen app, or revokes notifications, stops receiving
  them; the worker prunes the subscription when the push service says it is gone.
