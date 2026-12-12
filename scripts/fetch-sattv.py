#!/usr/bin/env python3
"""Fetch the Sat.tv (Eutelsat) guide for the Egyptian channels in scripts/sattv-channels.json.

Sat.tv sits behind Cloudflare and answers a plain request with a block page, so the
fetch has to run inside a real browser: this drives headless Chromium with Playwright
and posts to the site's own guide endpoint from the loaded page, the same request the
page itself makes.

    python3 scripts/fetch-sattv.py                # today .. today+3, writes scripts/sattv.json
    python3 scripts/fetch-sattv.py --days 6
    python3 scripts/fetch-sattv.py --from-rows dump.tsv   # parse a captured dump, no browser

A failed or empty fetch exits non-zero and leaves the previous scripts/sattv.json in
place, so the feed keeps the last good Sat.tv grid instead of losing it.

Output shape is documented in sattv_merge.py.
"""
import argparse
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'sattv.json')
MAP = os.path.join(HERE, 'sattv-channels.json')
CAIRO = timezone(timedelta(hours=2))
SITE = 'https://www.sat.tv/tv-channels'
ENDPOINT = '/wp-content/themes/twentytwenty-child/ajax_chaines.php'
LINEUP = ('1', '38')  # satellite 1 = Eutelsat-Nilesat 7/8W, lineup 38 = Egypt

WD_AR = {0: 'الإثنين', 1: 'الثلاثاء', 2: 'الأربعاء', 3: 'الخميس', 4: 'الجمعة', 5: 'السبت', 6: 'الأحد'}
MONTH_AR = {1: 'يناير', 2: 'فبراير', 3: 'مارس', 4: 'أبريل', 5: 'مايو', 6: 'يونيو',
            7: 'يوليو', 8: 'أغسطس', 9: 'سبتمبر', 10: 'أكتوبر', 11: 'نوفمبر', 12: 'ديسمبر'}
AR_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩', '0123456789')

# Sat.tv's genres are finer than the app's three kinds, and the app styles entries by
# kind, so anything that is not a series or a film is a programme.
KIND = {'مسلسل': 'مسلسل', 'فيلم': 'فيلم'}

# Runs in the page: same POST the site's own guide page makes, parsed in the DOM.
ROWS_JS = """
async ([date, endpoint, sat, lineup, names]) => {
  const p = new URLSearchParams();
  p.append("dateFiltre", date);
  p.append("satLineup", lineup);
  p.append("satSatellite", sat);
  p.append("userDateTime", String(Date.now()));
  p.append("userTimezone", "Africa/Cairo");
  const r = await fetch(endpoint, {method: "POST",
    headers: {"X-Requested-With": "XMLHttpRequest"}, body: p});
  const text = await r.text();
  if (r.status !== 200 || text.indexOf("Attention Required") >= 0) {
    return {status: r.status, rows: []};
  }
  const doc = new DOMParser().parseFromString(text, "text/html");
  const rows = [];
  for (const el of doc.querySelectorAll(".container-channel-events")) {
    const te = el.querySelector(".channel-title");
    if (!te) continue;
    const name = te.textContent.trim();
    if (names.indexOf(name) < 0) continue;
    for (const e of el.querySelectorAll(".container-event")) {
      const d = e.querySelector(".event-data-date");
      const t = e.querySelector(".event-data-title");
      const i = e.querySelector(".event-data-info");
      rows.push([name, d ? d.textContent.trim() : "", t ? t.textContent.trim() : "",
                 i ? i.textContent.trim() : ""].join("\\t"));
    }
  }
  // Always the same shape: fetch_live() reads .status, so returning a bare list
  // here made every successful fetch die on the type check.
  return {status: 200, rows: rows};
}
"""


def load_map():
    with open(MAP, encoding='utf-8') as fh:
        return json.load(fh)


def parse_rows(rows, mapping):
    """rows: 'sattv name<TAB>Sun 13/12 00:00<TAB>title<TAB>genre - duration : 00h30'."""
    # two app channels can point at one Sat.tv channel (elcinema lists المصرية
    # twice), so a name maps to a list of app ids and both get the same grid
    by_name = {}
    for m in mapping:
        by_name.setdefault(m['sattv'], []).append(m)
    channels = {}
    for row in rows:
        parts = row.split('\t')
        if len(parts) != 4:
            continue
        name, when, title, info = (p.strip() for p in parts)
        targets = by_name.get(name)
        if not targets:
            continue
        w = when.translate(AR_DIGITS)
        g = re.search(r'(\d{1,2})/(\d{1,2})\s+(\d{1,2}):(\d{2})', w)
        if not g:
            continue
        day, month, hh, mm = (int(x) for x in g.groups())
        genre, _, rest = info.partition(' - ')
        d = re.search(r'(\d{1,2})h(\d{2})', rest or info)
        dur = int(d.group(1)) * 60 + int(d.group(2)) if d else 0
        try:
            start = datetime(datetime.now(CAIRO).year, month, day, hh, mm, tzinfo=CAIRO)
        except ValueError:
            continue
        if not title:
            title = 'برنامج'
        entry = {'iso': start.isoformat(), 'dur': dur, 'title': title,
                 'kind': KIND.get(genre.strip(), 'برنامج'), 'work': None}
        key = start.date().isoformat()
        for m in targets:
            ch = channels.setdefault(str(m['id']), {'name': name, 'days': {}})
            ch['days'].setdefault(key, []).append(dict(entry))

    out = {}
    for cid, ch in channels.items():
        days = []
        for date in sorted(ch['days']):
            entries = sorted(ch['days'][date], key=lambda e: e['iso'])
            # A missing duration would leave the app showing a zero-length row.
            for i, e in enumerate(entries):
                if e['dur']:
                    continue
                if i + 1 < len(entries):
                    nxt = datetime.fromisoformat(entries[i + 1]['iso'])
                    e['dur'] = max(int((nxt - datetime.fromisoformat(e['iso'])).total_seconds() // 60), 1)
                else:
                    e['dur'] = 60
            d = datetime.fromisoformat(entries[0]['iso'])
            label = '%s %d %s' % (WD_AR[d.weekday()], d.day, MONTH_AR[d.month])
            days.append({'date': date, 'label': label, 'entries': entries})
        if sum(len(d['entries']) for d in days) < 8:
            continue
        out[cid] = {'name': ch['name'], 'days': days}
    return out


def write_doc(channels):
    doc = {'fetchedAt': datetime.now(CAIRO).replace(microsecond=0).isoformat(),
           'lineup': '#'.join(LINEUP), 'channels': channels}
    fd, tmp = tempfile.mkstemp(dir=HERE, prefix='.sattv-', suffix='.json')
    with os.fdopen(fd, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, OUT)
    return doc


def fetch_live(days):
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sys.exit('FAIL: playwright is not installed (pip install playwright && playwright install chromium)')
    mapping = load_map()
    names = [m['sattv'] for m in mapping]
    today = datetime.now(CAIRO).date()
    rows = []
    with sync_playwright() as pw:
        # Sat.tv answers datacenter IPs with a Cloudflare block, so the fetch needs an
        # address it accepts. Set SATTV_PROXY=http://user:pass@host:port to route it.
        proxy = os.environ.get('SATTV_PROXY')
        browser = pw.chromium.launch(headless=True, proxy={'server': proxy} if proxy else None)
        page = browser.new_page(locale='ar-EG', timezone_id='Africa/Cairo',
                                user_agent=('Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
                                            'AppleWebKit/537.36 (KHTML, like Gecko) '
                                            'Chrome/131.0.0.0 Safari/537.36'))
        page.goto(SITE, wait_until='domcontentloaded', timeout=60000)
        page.wait_for_timeout(2500)
        title = page.title()
        if 'Attention Required' in title or 'blocked' in title.lower():
            browser.close()
            sys.exit('FAIL: sat.tv blocked this IP (%s). Previous sattv.json kept.' % title)
        page.evaluate("document.cookie = 'pll_language=ar; path=/'")
        for i in range(days):
            date = (today + timedelta(days=i)).isoformat()
            args = [date, ENDPOINT, LINEUP[0], LINEUP[1], names]
            got = page.evaluate(ROWS_JS, args)
            for wait_s in (45, 90, 180):
                if got.get('status') == 200:
                    break
                # Cloudflare refuses roughly every other request from a runner and
                # clears on a retry, so back off and ask again before giving up.
                print(date, 'got HTTP %s, waiting %ds before retrying' % (got.get('status'), wait_s))
                page.wait_for_timeout(wait_s * 1000)
                got = page.evaluate(ROWS_JS, args)
            if got.get('status') != 200:
                browser.close()
                sys.exit('FAIL: sat.tv answered HTTP %s (Cloudflare). Set SATTV_PROXY to an '
                         'address it accepts. Previous sattv.json kept.' % got.get('status'))
            print(date, 'rows', len(got.get('rows') or []))
            rows.extend(got.get('rows') or [])
            # Spaced out on purpose: the day requests are what trigger the block.
            page.wait_for_timeout(20000)
        browser.close()
    return parse_rows(rows, mapping)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--days', type=int, default=4, help='days from today (default 4)')
    ap.add_argument('--from-rows', help='parse a captured TSV dump instead of fetching')
    args = ap.parse_args()

    if args.from_rows:
        with open(args.from_rows, encoding='utf-8') as fh:
            rows = [l.rstrip('\n') for l in fh if l.count('\t') == 3]
        channels = parse_rows(rows, load_map())
    else:
        channels = fetch_live(args.days)

    if not channels:
        sys.exit('FAIL: no Sat.tv channel came back. Previous sattv.json kept.')
    doc = write_doc(channels)
    total = sum(len(d['entries']) for c in channels.values() for d in c['days'])
    first = min(d['date'] for c in channels.values() for d in c['days'])
    last = max(d['date'] for c in channels.values() for d in c['days'])
    print('wrote', OUT, '| channels', len(channels), '| entries', total,
          '|', first, 'to', last, '| fetchedAt', doc['fetchedAt'])


if __name__ == '__main__':
    main()
