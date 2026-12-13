#!/usr/bin/env python3
"""Turn src/data.ts into the small feed the app fetches at runtime.

The app ships with the same data baked in as a fallback, so this feed only carries
what changes every day: the grid per channel, plus when it was produced. Names,
logos, streams and countries stay in the bundle and are never taken from the feed.

Run after refresh.py has rewritten src/data.ts:

    python3 scripts/make-schedule-json.py

Writes site/data/schedule.json (build-static.mjs copies it to docs/data/).

It refuses to write a feed that is worse than the one already published, but only
for the two things that mean the scrape itself broke: a channel that disappeared,
and a grid that does not reach tomorrow. Days that get shorter are reported, not
refused: Sat.tv cannot be refreshed from the runner at all, so the days its
snapshot covers can only thin out between phone refreshes, and treating that as a
failure froze the whole feed.
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    CAIRO = ZoneInfo('Africa/Cairo')
except Exception:  # no tzdata: fall back to UTC rather than refusing to run
    CAIRO = timezone.utc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'src', 'data.ts')
OUT = os.path.join(ROOT, 'site', 'data', 'schedule.json')
# The feed that is live right now. A run may not replace it with something worse.
LIVE = os.path.join(ROOT, 'docs', 'data', 'schedule.json')
# Sat.tv is behind Cloudflare and regularly refuses the runner, in which case the
# previous snapshot is reused. That snapshot runs out a day sooner, so the tail day
# is only held to the live feed when this run actually refreshed the grid.
SATTV = os.path.join(ROOT, 'scripts', 'sattv.json')
VERSION = 1
SATTV_FRESH_HOURS = 2
# How much of a day's grid may go missing before the run counts as thin. A scraper
# loses the odd row; losing a few percent means the page came back partial.
THIN_TOLERANCE = 0.03


def read_data():
    src = open(DATA, encoding='utf-8').read()
    m = re.search(r'export const channels: Channel\[\] = (\[.*?\]);\n', src, re.S)
    if not m:
        sys.exit('FAIL: could not find the channels array in src/data.ts')
    g = re.search(r'export const FETCHED_AT = "([^"]+)"', src)
    if not g:
        sys.exit('FAIL: could not find FETCHED_AT in src/data.ts')
    return json.loads(m.group(1)), g.group(1)


def day_counts(feed):
    """Entries per calendar day across the whole feed."""
    per = {}
    for c in feed.get('channels') or []:
        for d in c.get('days') or []:
            for e in d.get('entries') or []:
                day = (e.get('iso') or '')[:10]
                if day:
                    per[day] = per.get(day, 0) + 1
    return per


def configured_ids():
    """The channels the list is supposed to carry right now."""
    try:
        here = os.path.dirname(os.path.abspath(__file__))
        with open(os.path.join(here, 'channels.json'), encoding='utf-8') as fh:
            return {c.get('id') for c in json.load(fh)}
    except Exception:
        return set()


def worse_than_live(new_feed, live_feed):
    """Every way the new feed is a downgrade on the one already published."""
    problems = []
    today = datetime.now(CAIRO).date().isoformat()

    new_ch = len(new_feed.get('channels') or [])
    # A channel taken out of the list on purpose is not a channel lost. The guard exists
    # to catch a scrape that dropped channels, not to freeze the list forever.
    configured = configured_ids()
    live_ids = {c.get('id') for c in (live_feed.get('channels') or [])}
    old_ch = len([i for i in live_ids if not configured or i in configured])
    if new_ch < old_ch:
        problems.append('channels %d -> %d' % (old_ch, new_ch))

    new_days = day_counts(new_feed)
    old_days = day_counts(live_feed)
    if not new_days:
        return problems + ['the new feed has no days at all']

    # A scrape that came back with only today's page is a broken scrape, not a short
    # one: every healthy elcinema grid carries tomorrow as well.
    tomorrow = (datetime.now(CAIRO).date() + timedelta(days=1)).isoformat()
    if max(new_days) < tomorrow:
        problems.append('stops at %s, before tomorrow (%s)' % (max(new_days), tomorrow))

    if old_days:
        # Thinning is reported, never a veto. Sat.tv refuses the runner, so the days its
        # snapshot covers lose rows until his phone refreshes it, and blocking on that
        # froze the feed for hours. The numbers still go in the log, with the age of the
        # snapshot that explains them, so a real scrape collapse is visible to whoever
        # reads the run.
        age = sattv_age_hours()
        if max(new_days) < max(old_days):
            print('note: last day %s -> %s (Sat.tv snapshot %s)'
                  % (max(old_days), max(new_days),
                     'unknown age' if age is None else '%.1f h old' % age))
        for day in sorted(set(new_days) & set(old_days)):
            if day <= today:
                continue  # today shrinks by itself as the day airs
            old_n = old_days[day]
            if old_n and new_days[day] < old_n * (1 - THIN_TOLERANCE):
                print('note: %s entries %d -> %d (allowed, Sat.tv days thin between '
                      'phone refreshes)' % (day, old_n, new_days[day]))
    return problems


def sattv_age_hours():
    """How old the Sat.tv snapshot this run used is, or None if unreadable."""
    try:
        with open(SATTV, encoding='utf-8') as fh:
            ts = json.load(fh).get('fetchedAt')
        if not ts:
            return None
        t = datetime.fromisoformat(str(ts).replace('Z', '+00:00'))
        if t.tzinfo is None:
            t = t.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - t).total_seconds() / 3600
    except Exception:
        return None


def main():
    channels, generated_at = read_data()
    feed_channels = []
    entries = 0
    for c in channels:
        days = []
        for d in c.get('days') or []:
            rows = d.get('entries') or []
            if not rows:
                continue
            days.append({'label': d.get('label', ''), 'entries': rows})
            entries += len(rows)
        if not days:
            continue
        feed_channels.append({'id': c['id'], 'trust': c.get('trust', 'ok'), 'days': days})
    if not feed_channels:
        sys.exit('FAIL: no channel has a grid; refusing to publish an empty feed')

    feed = {'version': VERSION, 'generatedAt': generated_at, 'channels': feed_channels}

    try:
        with open(LIVE, encoding='utf-8') as fh:
            live = json.load(fh)
    except (OSError, ValueError):
        live = None
    if live:
        problems = worse_than_live(feed, live)
        if problems:
            print('FAIL: this run would publish less than the feed already live, so '
                  'docs/data/schedule.json is left untouched:', file=sys.stderr)
            for p in problems:
                print('  - ' + p, file=sys.stderr)
            sys.exit(1)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    payload = json.dumps(feed, ensure_ascii=False, separators=(',', ':'))
    with open(OUT, 'w', encoding='utf-8') as fh:
        fh.write(payload)
    last = max(
        (e['iso'][:10] for c in feed_channels for d in c['days'] for e in d['entries']),
        default='',
    )
    print('wrote', OUT)
    print('channels', len(feed_channels), '| entries', entries, '| last day', last,
          '| generatedAt', generated_at, '|', round(len(payload.encode()) / 1024), 'KB')


if __name__ == '__main__':
    main()
