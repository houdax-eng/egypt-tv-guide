#!/usr/bin/env python3
"""Turn src/data.ts into the small feed the app fetches at runtime.

The app ships with the same data baked in as a fallback, so this feed only carries
what changes every day: the grid per channel, plus when it was produced. Names,
logos, streams and countries stay in the bundle and are never taken from the feed.

Run after refresh.py has rewritten src/data.ts:

    python3 scripts/make-schedule-json.py

Writes site/data/schedule.json (build-static.mjs copies it to docs/data/).

It refuses to write a feed that is worse than the one already published. A scrape
that comes back thin must fail loudly and leave the live feed alone, because the
app trusts a newer generatedAt and would swap a good grid for a bad one.
"""
import json
import os
import re
import sys
from datetime import datetime, timezone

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
VERSION = 1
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


def worse_than_live(new_feed, live_feed):
    """Every way the new feed is a downgrade on the one already published."""
    problems = []
    today = datetime.now(CAIRO).date().isoformat()

    new_ch = len(new_feed.get('channels') or [])
    old_ch = len(live_feed.get('channels') or [])
    if new_ch < old_ch:
        problems.append('channels %d -> %d' % (old_ch, new_ch))

    new_days = day_counts(new_feed)
    old_days = day_counts(live_feed)
    if not new_days:
        return problems + ['the new feed has no days at all']

    if max(new_days) < today:
        problems.append('does not cover today (%s), stops at %s' % (today, max(new_days)))

    if old_days:
        if max(new_days) < max(old_days):
            problems.append('last day %s -> %s' % (max(old_days), max(new_days)))
        # Every day the live feed still has ahead of us must survive this run, and
        # must not come back noticeably thinner.
        for day in sorted(old_days):
            if day < today:
                continue
            old_n = old_days[day]
            if day not in new_days:
                problems.append('%s dropped entirely (%d entries)' % (day, old_n))
            elif old_n and new_days[day] < old_n * (1 - THIN_TOLERANCE):
                problems.append('%s entries %d -> %d' % (day, old_n, new_days[day]))
    return problems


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
