#!/usr/bin/env python3
"""Turn src/data.ts into the small feed the app fetches at runtime.

The app ships with the same data baked in as a fallback, so this feed only carries
what changes every day: the grid per channel, plus when it was produced. Names,
logos, streams and countries stay in the bundle and are never taken from the feed.

Run after refresh.py has rewritten src/data.ts:

    python3 scripts/make-schedule-json.py

Writes site/data/schedule.json (build-static.mjs copies it to docs/data/).
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'src', 'data.ts')
OUT = os.path.join(ROOT, 'site', 'data', 'schedule.json')
VERSION = 1


def read_data():
    src = open(DATA, encoding='utf-8').read()
    m = re.search(r'export const channels: Channel\[\] = (\[.*?\]);\n', src, re.S)
    if not m:
        sys.exit('FAIL: could not find the channels array in src/data.ts')
    g = re.search(r'export const FETCHED_AT = "([^"]+)"', src)
    if not g:
        sys.exit('FAIL: could not find FETCHED_AT in src/data.ts')
    return json.loads(m.group(1)), g.group(1)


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
