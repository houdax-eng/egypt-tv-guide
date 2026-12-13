#!/usr/bin/env python3
"""The next few hours from menachannels.com, for today only.

Their tv-guide page carries three upcoming slots for each of 77 channels, in one
response, which is why it is fetched once per refresh and never per channel: the
site answers a burst with 429. What it gives is short and real, so it wins over
elcinema for the window it covers and elcinema keeps everything else.
"""
import html
import re
import urllib.request
from datetime import datetime, timedelta, timezone

URL = 'https://menachannels.com/tv-guide/'
UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
# The board is printed in the site's own timezone, which is UTC+2 all year.
SITE_TZ = timezone(timedelta(hours=2))


def fetch(timeout=25):
    req = urllib.request.Request(URL, headers={
        'User-Agent': UA,
        'Accept-Language': 'ar,en;q=0.9',
        'Accept': 'text/html,application/xhtml+xml',
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:
        if r.status != 200:
            raise RuntimeError('menachannels answered HTTP %d' % r.status)
        return r.read().decode('utf-8', 'replace')


def _clean(s):
    return html.unescape(re.sub(r'<[^>]+>', ' ', s)).strip()


def parse(page, today):
    """{channel name: [(datetime start, minutes, title), ...]} for the given day."""
    out = {}
    for row in page.split('class="epg-row"')[1:]:
        m = re.search(r'class="epg-mark__name">([^<]+)<', row)
        if not m:
            continue
        name = _clean(m.group(1))
        times = re.findall(r'class="epg-time[^"]*">([^<]+)<', row)
        titles = re.findall(r'class="epg-title[^"]*">([^<]+)<', row)
        slots = []
        for t, title in zip(times, titles):
            t = _clean(t).replace('\u2013', '-').replace('\u2014', '-')
            mm = re.match(r'\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})', t)
            if not mm:
                continue
            sh, sm, eh, em = (int(x) for x in mm.groups())
            start = datetime(today.year, today.month, today.day, sh, sm, tzinfo=SITE_TZ)
            end = datetime(today.year, today.month, today.day, eh, em, tzinfo=SITE_TZ)
            if end <= start:
                end += timedelta(days=1)
            title = _clean(title)
            if not title:
                continue
            slots.append((start, int((end - start).total_seconds() // 60), title))
        if slots:
            out[name] = slots
    return out


# Their Latin names against our Arabic ones. Anything not here matches by name.
ALIASES = {
    'CBC': 1198,
    'CBC دراما': 1199,
    'ON': 1203,
    'DMC': 1290,
    'DMC دراما': 1292,
    'مصر ق1': 1101,
    'MBC مصر': 1239,
    'MBC مصر 2': 1278,
}


def _norm(s):
    s = s.replace('أ', 'ا').replace('إ', 'ا').replace('آ', 'ا').replace('ة', 'ه')
    return re.sub(r'\s+', ' ', s).strip().lower()


def match(names, channels):
    """Map menachannels names onto our channel ids, by normalised name."""
    by_norm = {}
    for cid, name in channels.items():
        by_norm.setdefault(_norm(name), cid)
    found = {}
    for name, slots in names.items():
        cid = ALIASES.get(name.strip())
        if cid is None:
            cid = by_norm.get(_norm(name))
        if cid is not None:
            found[cid] = slots
    return found
