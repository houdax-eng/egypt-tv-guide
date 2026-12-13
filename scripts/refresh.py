"""Refresh the TV guide data file.

Run from the repo root (CI) or the File project: python3 scripts/refresh.py
Writes src/data.ts; then run scripts/make-schedule-json.py to rebuild the feed.

Reads elcinema.com channel pages, writes src/data.ts.
"""
import base64, os, re, html, json, subprocess, sys, time
from datetime import datetime, timedelta, timezone

import sattv_merge

PROJECT = os.environ.get('TVGUIDE_PROJECT') or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Sat.tv (Eutelsat) grid, refreshed by scripts/fetch-sattv.py. Missing or empty
# means "no Sat.tv data this run", and every channel stays on elcinema.
SATTV = sattv_merge.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sattv.json'))
CAIRO = timezone(timedelta(hours=2))
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

MONTHS = {
    'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'مايو': 5, 'يونيو': 6,
    'يوليو': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10,
    'نوفمبر': 11, 'ديسمبر': 12,
}

# id, name, subtitle, stream, source, trust
#   source: where the grid came from ('elcinema', 'niletc')
#   trust:  'ok'  = no evidence the times are wrong
#           'low' = the published grid is known not to match what airs
# Nile Drama: niletc.tv (the operator) does publish a grid, but it is a fixed
# template (identical rows for every day, no المصراوية, no بالحجم العائلي) and the
# site's own news ticker is from 2014, so it was rejected and elcinema is used
# with trust 'low'. No operator grid exists for the other three channels.
import mena as mena_src

# How long a menachannels answer is reused before asking them again.
MENA_MIN_GAP_MINUTES = 25

CHANNELS = []
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'channels.json'), encoding='utf-8') as fh:
    for c in json.load(fh):
        CHANNELS.append((c['id'], c['name'], c.get('genre', ''), c.get('stream', ''),
                         c.get('country', ''), c.get('source', 'elcinema'), c.get('trust', 'ok')))

# Calibration: minutes to ADD to every elcinema time to get the time the channel
# really airs it. Zero means "not measured yet". If elcinema lists a programme at
# 06:00 and the channel actually started it at 05:00, the value is -60.
# Measure with:  python3 calibrate.py <channel-id> --title "<programme>" --started HH:MM
OFFSETS = {}


def apply_offset(days, minutes):
    """Shift every entry by `minutes`, keeping the order the page listed them in."""
    if not minutes:
        return days
    shift = timedelta(minutes=minutes)
    for d in days:
        for e in d['entries']:
            e['iso'] = (datetime.fromisoformat(e['iso']) + shift).isoformat()
    return days


def label_date(label, today):
    m = re.search(r'(\d{1,2})\s+(\S+)', label)
    if not m:
        return None
    day = int(m.group(1))
    mon = MONTHS.get(m.group(2).strip())
    if not mon:
        return None
    d = datetime(today.year, mon, day, tzinfo=CAIRO)
    if abs((d - today).days) > 40:
        d = d.replace(year=d.year - 1 if d > today else d.year + 1)
    return d


MONTH_AR = {1: 'يناير', 2: 'فبراير', 3: 'مارس', 4: 'أبريل', 5: 'مايو', 6: 'يونيو',
            7: 'يوليو', 8: 'أغسطس', 9: 'سبتمبر', 10: 'أكتوبر', 11: 'نوفمبر', 12: 'ديسمبر'}
WD_AR = {0: 'الإثنين', 1: 'الثلاثاء', 2: 'الأربعاء', 3: 'الخميس', 4: 'الجمعة', 5: 'السبت', 6: 'الأحد'}


def to_calendar_days(blocks):
    """Regroup elcinema's 17:00-16:59 broadcast blocks into plain calendar days.

    elcinema labels a block with the date of the morning it contains, so Saturday
    evening sits inside the block labelled Sunday. The page shows a calendar day,
    which means the evening rows have to come out of the next block.
    """
    buckets = {}
    for b in blocks:
        for e in b['entries']:
            d = datetime.fromisoformat(e['iso']).date()
            buckets.setdefault(d, []).append(e)
    out = []
    for d in sorted(buckets):
        entries = sorted(buckets[d], key=lambda e: e['iso'])
        out.append(dict(label='%s %d %s' % (WD_AR[d.weekday()], d.day, MONTH_AR[d.month]),
                        entries=entries))
    return out


def parse(h, today):
    parts = re.split(r'class="\s*dates"\s*>\s*([^<]+?)\s*<', h)
    days = []
    for i in range(1, len(parts), 2):
        label = parts[i].strip()
        base = label_date(label, today)
        if base is None:
            continue
        # elcinema sometimes carries a stale or prepublished block far from today
        # (DMC listed a lone 31 December block); keep only the live window.
        delta = (base.date() - today.date()).days
        if delta < -1 or delta > 3:
            continue
        seg = parts[i + 1]
        blocks = re.split(r'<div class="boxed-category-\d+ padded-half">', seg)
        # elcinema's broadcast day starts at 17:00 the previous calendar day
        cursor = base.replace(hour=17, minute=0) - timedelta(days=1)
        entries = []
        for b in blocks[1:]:
            t = re.search(r'<li>\s*(\d{1,2}):(\d{2})\s*([^\s<]+)', b)
            if not t:
                continue
            hh, mm, suf = int(t.group(1)), int(t.group(2)), t.group(3)
            if 'مساء' in suf and hh != 12:
                hh += 12
            if 'صباح' in suf and hh == 12:
                hh = 0
            cand = cursor.replace(hour=hh, minute=mm, second=0)
            if cand < cursor:
                cand += timedelta(days=1)
            dur = re.search(r'\[(\d+)\s*دقيقة\]', b)
            dur = int(dur.group(1)) if dur else 0
            title = re.search(r'<li><a href="(?:/work/|/program/|/series/)(\d+)/">([^<]+)</a></li>', b)
            simple = re.search(r'<li>([^<]{2,90})</li>\s*<li>\s*\d{1,2}:\d{2}', b)
            typ = re.search(r'<li>\s*(مسلسل|فيلم|برنامج)', b)
            if title:
                name = html.unescape(title.group(2)).strip()
                work = 'https://elcinema.com/work/%s/' % title.group(1)
            elif simple:
                name = html.unescape(simple.group(1)).strip()
                work = None
            else:
                name = 'بدون عنوان'
                work = None
            entries.append(dict(iso=cand.isoformat(), dur=dur, title=name,
                                kind=(typ.group(1) if typ else ''), work=work))
            cursor = cand + timedelta(minutes=max(dur, 1))
        if len(entries) < 3:
            continue
        days.append(dict(label=label, entries=entries))
    days.sort(key=lambda d: label_date(d['label'], today) or today)
    return days


def merge_today(days, slots):
    """menachannels wins inside the window it covers; elcinema keeps everything else."""
    start = min(s[0] for s in slots)
    end = max(s[0] + timedelta(minutes=s[1]) for s in slots)
    lo, hi = start.isoformat(), end.isoformat()
    removed = 0
    for d in days:
        kept = [e for e in d['entries'] if not (lo <= e['iso'] < hi)]
        removed += len(d['entries']) - len(kept)
        d['entries'] = kept
    target = days[0]
    for s in slots:
        target['entries'].append({'iso': s[0].isoformat(), 'dur': s[1],
                                  'title': s[2], 'kind': 'برنامج', 'work': None})
    target['entries'].sort(key=lambda e: e['iso'])
    return removed


def main():
    now = datetime.now(CAIRO)
    age = sattv_merge.age_hours(SATTV, now)
    if age is None:
        print('NOTE: no Sat.tv snapshot, every channel uses elcinema', file=sys.stderr)
    elif age > 36:
        print('WARN: scripts/sattv.json is %.0f hours old, Sat.tv days will run out soon'
              % age, file=sys.stderr)

    def grab(row):
        cid = row[0]
        url = 'https://elcinema.com/tvguide/%d/' % cid
        body = ''
        # elcinema answers a burst of parallel requests with short or empty pages,
        # so each channel gets a few tries before it counts as missing.
        for attempt in range(3):
            p = subprocess.run(['curl', '-sS', '-m', '40', '-A', UA, url], capture_output=True)
            body = p.stdout.decode('utf-8', 'replace')
            if len(body) > 5000:
                return cid, body
            time.sleep(2 + attempt * 3)
        return cid, body

    from concurrent.futures import ThreadPoolExecutor
    pages = {}
    with ThreadPoolExecutor(max_workers=3) as ex:
        for cid, h in ex.map(grab, CHANNELS):
            pages[cid] = h

    # The last published feed, so a channel whose scrape comes back thin keeps the
    # grid it already had instead of vanishing from the app. A channel a day behind
    # is better than a channel that silently disappears.
    PREV = {}
    prev_path = PROJECT + '/docs/data/schedule.json'
    try:
        with open(prev_path, encoding='utf-8') as fh:
            for ch in json.load(fh).get('channels', []):
                PREV[ch.get('id')] = ch
        print('carry-forward: %d channels available from the last published feed' % len(PREV))
    except Exception as e:
        print('carry-forward: no previous feed (%s), a thin scrape will drop the channel' % e,
              file=sys.stderr)

    # menachannels gives the next few hours with real titles, one request for all of
    # them, and rate-limits hard: four requests in a minute earned a 429 that was still
    # there eight minutes later. So the result is cached in the repo and reused, and the
    # site is only asked again once the cache is older than MENA_MIN_GAP_MINUTES. The
    # slots are absolute times, so a cache half an hour old still covers most of them.
    mena_by_id = {}
    cache_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mena.json')
    cache = None
    try:
        with open(cache_path, encoding='utf-8') as fh:
            cache = json.load(fh)
    except Exception:
        cache = None
    age_min = None
    if cache and cache.get('fetchedAt'):
        try:
            age_min = (now - datetime.fromisoformat(cache['fetchedAt'])).total_seconds() / 60
        except Exception:
            age_min = None
    if cache and age_min is not None and 0 <= age_min < MENA_MIN_GAP_MINUTES:
        for cid, rows in (cache.get('slots') or {}).items():
            mena_by_id[int(cid)] = [
                (datetime.fromisoformat(r[0]), int(r[1]), r[2]) for r in rows]
        print('menachannels: reusing the cache from %.0f minute(s) ago, %d channel(s)'
              % (age_min, len(mena_by_id)))
    else:
        try:
            fetched = mena_src.match(
                mena_src.parse(mena_src.fetch(), now.date()),
                {c[0]: c[1] for c in CHANNELS})
            mena_by_id = fetched
            with open(cache_path, 'w', encoding='utf-8') as fh:
                json.dump({'fetchedAt': now.isoformat(),
                           'slots': {str(cid): [[s[0].isoformat(), s[1], s[2]] for s in slots]
                                     for cid, slots in fetched.items()}},
                          fh, ensure_ascii=False)
            print('menachannels: %d channel(s) matched for today' % len(mena_by_id))
        except Exception as e:
            mena_by_id = {}
            print('menachannels: unavailable (%s), elcinema alone this run' % e, file=sys.stderr)

    out = []
    carried = 0
    for cid, name, sub, stream, country, source, trust in CHANNELS:
        h = pages.get(cid, '')
        elc_ok = len(h) >= 5000
        if not elc_ok:
            print('FETCH FAILED', cid, name, '(elcinema)', file=sys.stderr)
        days = to_calendar_days(apply_offset(parse(h, now), OFFSETS.get(cid, 0))) if elc_ok else []
        days, sat_source = sattv_merge.merge_channel(cid, days, SATTV)
        if sat_source:
            source = sat_source
        elif days and not elc_ok:
            # elcinema has nothing for this one, so the Sat.tv grid is the channel.
            # Without this the Nile channels and تين and صدى البلد 2 would be dropped
            # for having no elcinema page at all.
            source = 'sattv'
        slots = mena_by_id.get(cid)
        if slots and days:
            replaced = merge_today(days, slots)
            if replaced:
                print('MENA', cid, name, 'replaced %d elcinema entr(ies) for today' % replaced)
        total = sum(len(d['entries']) for d in days)
        if total < 8:
            prev = PREV.get(cid)
            if prev and prev.get('days'):
                kept = dict(prev)
                kept.update(name=name, sub=sub, stream=stream, country=country,
                            offsetMin=OFFSETS.get(cid, 0), trust=trust)
                out.append(kept)
                carried += 1
                print('CARRY', cid, name, total, 'rows this run, kept the last published grid (%d days)'
                      % len(prev['days']), file=sys.stderr)
                continue
            print('SKIP thin', cid, name, total, file=sys.stderr)
            continue
        print(cid, name, country, 'days', len(days), 'entries', total,
              '| offset', OFFSETS.get(cid, 0), 'min', '| source', source)
        logo = ''
        lp = PROJECT + '/src/logos/%d.webp' % cid
        if os.path.exists(lp):
            with open(lp, 'rb') as fh:
                logo = 'data:image/webp;base64,' + base64.b64encode(fh.read()).decode()
        out.append(dict(id=cid, name=name, sub=sub, stream=stream, country=country,
                        offsetMin=OFFSETS.get(cid, 0), source=source, trust=trust, logo=logo,
                        url='https://elcinema.com/tvguide/%d/' % cid, days=days))

    # A run that lost a chunk of the channels must not publish: the previous feed
    # is better than a grid missing a quarter of the list.
    if carried:
        print('carry-forward: %d channel(s) kept their last published grid' % carried)
    need = max(1, int(len(CHANNELS) * 0.9))
    if len(out) < need:
        print('FAIL: only %d of %d channels came back (need %d). data.ts left untouched.'
              % (len(out), len(CHANNELS), need), file=sys.stderr)
        sys.exit(1)

    ts = 'export type Entry = { iso: string; dur: number; title: string; kind: string; work: string | null };\n'
    ts += 'export type Day = { label: string; entries: Entry[] };\n'
    ts += 'export type Channel = { id: number; name: string; sub: string; stream: string; country: string; offsetMin: number; source: string; trust: string; logo: string; url: string; days: Day[] };\n'
    ts += 'export const FETCHED_AT = %s;\n' % json.dumps(now.replace(microsecond=0).isoformat())
    ts += 'export const channels: Channel[] = ' + json.dumps(out, ensure_ascii=False) + ';\n'
    open(PROJECT + '/src/data.ts', 'w', encoding='utf-8').write(ts)
    print('wrote src/data.ts', len(ts), 'bytes at', now.isoformat())


if __name__ == '__main__':
    main()
