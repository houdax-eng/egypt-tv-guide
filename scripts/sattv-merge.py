"""Merge Sat.tv (Eutelsat) rows into the elcinema grid.

refresh.py builds the elcinema grid first, then hands each channel to
merge_channel(). Sat.tv rows win wherever they overlap an elcinema row, and the
elcinema rows outside that span are kept, so a channel never loses the morning
it already had.

scripts/sattv.json (written by fetch-sattv.py) has this shape:

    {"fetchedAt": "...", "lineup": "1#38",
     "channels": {"1239": {"name": "ام بي سي مصر", "days": [
         {"date": "2026-12-13", "label": "الأحد 13 ديسمبر",
          "entries": [{"iso": "...", "dur": 30, "title": "...", "kind": "برنامج",
                       "work": null}]}]}}}

Only channels listed in scripts/sattv-channels.json appear there, and only
channels whose Sat.tv grid came back non-empty.
"""
import json
import os
from datetime import datetime, timedelta


def load(path):
    """Read scripts/sattv.json; a missing or broken file just means "no Sat.tv data"."""
    try:
        with open(path, encoding='utf-8') as fh:
            doc = json.load(fh)
    except (OSError, ValueError):
        return {'channels': {}}
    if not isinstance(doc.get('channels'), dict):
        return {'channels': {}}
    return doc


def _span(entry):
    start = datetime.fromisoformat(entry['iso'])
    dur = max(int(entry.get('dur') or 0), 1)
    return start, start + timedelta(minutes=dur)


def merge_day(elc_entries, sat_entries):
    """Sat.tv entries replace every elcinema entry whose span they touch."""
    spans = [_span(e) for e in sat_entries]
    kept = []
    for e in elc_entries:
        start, stop = _span(e)
        if any(start < s_stop and stop > s_start for s_start, s_stop in spans):
            continue
        kept.append(e)
    return sorted(kept + sat_entries, key=lambda e: e['iso'])


def merge_channel(cid, days, doc):
    """Return (days, source) where source is 'sattv' when Sat.tv filled the day."""
    sat = (doc.get('channels') or {}).get(str(cid))
    if not sat:
        return days, None
    by_date = {d['date']: d for d in sat.get('days') or [] if d.get('entries')}
    if not by_date:
        return days, None

    out = []
    full_days = 0
    for d in days:
        entries = d.get('entries') or []
        date = entries[0]['iso'][:10] if entries else None
        s = by_date.pop(date, None)
        if not s:
            out.append(d)
            continue
        merged = merge_day(entries, s['entries'])
        if len(s['entries']) >= 0.8 * max(len(merged), 1):
            full_days += 1
        out.append({'label': d.get('label') or s.get('label') or date, 'entries': merged})

    for date, s in by_date.items():
        out.append({'label': s.get('label') or date, 'entries': s['entries']})

    out.sort(key=lambda d: d['entries'][0]['iso'] if d.get('entries') else '')
    return out, ('sattv' if full_days else None)


def counts(doc):
    """(channels, entries, first day, last day) for a quick report line."""
    chans = doc.get('channels') or {}
    entries = 0
    dates = []
    for c in chans.values():
        for d in c.get('days') or []:
            entries += len(d.get('entries') or [])
            if d.get('entries'):
                dates.append(d['entries'][0]['iso'][:10])
    return len(chans), entries, (min(dates) if dates else ''), (max(dates) if dates else '')


def age_hours(doc, now=None):
    """How old the snapshot is, so a broken fetch is visible in the job log."""
    stamp = (doc or {}).get('fetchedAt')
    if not stamp:
        return None
    try:
        then = datetime.fromisoformat(stamp)
    except ValueError:
        return None
    return ((now or datetime.now(then.tzinfo)) - then).total_seconds() / 3600.0


def default_path(script_dir=None):
    base = script_dir or os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base, 'sattv.json')
