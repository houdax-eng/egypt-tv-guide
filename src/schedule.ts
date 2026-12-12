import { useEffect, useState } from 'react';
import { channels as bundledChannels, FETCHED_AT as BUNDLED_AT, type Channel, type Day } from './data';

// The schedule is no longer only what was baked in at build time. The app keeps the
// bundled snapshot as its last resort, asks the feed for a newer one on launch, and
// keeps the last good answer on the device so a phone with no network still has a
// grid to show.
export type ScheduleSource = 'network' | 'cache' | 'bundled';

export type ScheduleData = {
    channels: Channel[];
    generatedAt: string;
    source: ScheduleSource;
};

const CACHE_KEY = 'nowon.schedule.v1';
const DEFAULT_FEED = 'https://houdax-eng.github.io/egypt-tv-guide/data/schedule.json';
const TIMEOUT_MS = 8000;
// How old a snapshot may get before the app says so, even when it still covers today.
export const SAY_STALE_AFTER_H = 12;
// A failed fetch is retried when the app comes back to the foreground, not more often.
const RETRY_AFTER_MS = 15 * 60 * 1000;

// Only a same-origin path may replace the feed, so a crafted link cannot point the
// app at someone else's data. ?schedule=/data/x.json exists to exercise the offline
// and stale paths.
export function feedUrl(): string {
    try {
        const q = new URLSearchParams(window.location.search).get('schedule');
        if (q && q.startsWith('/') && !q.startsWith('//')) return q;
    } catch {
        /* no location */
    }
    return DEFAULT_FEED;
}

type FeedChannel = { id: number; trust?: string; days: Day[] };
type Feed = { version?: number; generatedAt?: string; channels?: FeedChannel[] };

// The feed carries only what changes daily: the grid per channel. Names, logos,
// streams and countries stay in the bundle, so a feed cannot rename or relink a channel.
function merge(feed: Feed): ScheduleData | null {
    const list = feed && Array.isArray(feed.channels) ? feed.channels : null;
    if (!list || !list.length) return null;
    const byId = new Map<number, FeedChannel>();
    for (const c of list) {
        if (c && typeof c.id === 'number' && Array.isArray(c.days) && c.days.length) byId.set(c.id, c);
    }
    const channels: Channel[] = [];
    for (const base of bundledChannels) {
        const patch = byId.get(base.id);
        if (!patch) continue;
        const days = patch.days.filter((d) => d && Array.isArray(d.entries) && d.entries.length);
        if (!days.length) continue;
        channels.push({ ...base, days, trust: patch.trust || base.trust });
    }
    if (!channels.length) return null;
    const generatedAt = typeof feed.generatedAt === 'string' ? feed.generatedAt : '';
    if (!generatedAt) return null;
    return { channels, generatedAt, source: 'network' };
}

function dbg(info: Record<string, unknown>) {
    try {
        const w = window as unknown as { __nowonFeed?: Record<string, unknown> };
        w.__nowonFeed = { ...(w.__nowonFeed || {}), ...info };
    } catch {
        /* diagnostics only */
    }
}

const bundled: ScheduleData = { channels: bundledChannels, generatedAt: BUNDLED_AT, source: 'bundled' };

export function readCache(): ScheduleData | null {
    try {
        const raw = window.localStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = merge(JSON.parse(raw) as Feed);
        return parsed ? { ...parsed, source: 'cache' } : null;
    } catch {
        return null;
    }
}

function writeCache(feed: Feed) {
    try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(feed));
    } catch {
        // Full or blocked storage: the app still works, it just re-fetches next launch.
    }
}

async function fetchFeed(signal: AbortSignal): Promise<Feed | null> {
    const res = await fetch(feedUrl(), { cache: 'no-store', signal });
    if (!res.ok) return null;
    return (await res.json()) as Feed;
}

// A feed that is at least as new as what is on screen wins; an older one never replaces it.
const atLeastAsNew = (a: string, b: string) => {
    const ta = +new Date(a);
    const tb = +new Date(b);
    if (!Number.isFinite(ta)) return false;
    if (!Number.isFinite(tb)) return true;
    return ta >= tb;
};

export function useSchedule() {
    const [data, setData] = useState<ScheduleData>(() => readCache() || bundled);
    const [checking, setChecking] = useState(false);
    const [tick, setTick] = useState(0);

    useEffect(() => {
        let alive = true;
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        setChecking(true);
        dbg({ effect: true, url: feedUrl(), online: navigator.onLine });
        fetchFeed(ctrl.signal)
            .then((feed) => {
                dbg({ feed: !!feed, alive, channels: feed && feed.channels ? feed.channels.length : 0 });
                if (!alive || !feed) return;
                const next = merge(feed);
                dbg({ merged: next ? next.channels.length : 0, at: next && next.generatedAt });
                if (!next) return;
                // Keep whatever is already on screen when the feed is older than it.
                setData((prev) => (atLeastAsNew(next.generatedAt, prev.generatedAt) ? next : prev));
                // Cache it even when it matches the bundle: that cache is what the next
                // launch reads when the phone has no network.
                if (atLeastAsNew(next.generatedAt, bundled.generatedAt)) writeCache(feed);
            })
            .catch((e) => {
                dbg({ error: String(e) });
                // Offline, blocked, or slow: the cached or bundled grid stays on screen.
            })
            .finally(() => {
                window.clearTimeout(timer);
                if (alive) setChecking(false);
            });
        return () => {
            alive = false;
            window.clearTimeout(timer);
            ctrl.abort();
        };
    }, [tick]);

    // Coming back to the app is the natural moment to look for a newer grid, but at
    // most every RETRY_AFTER_MS so a phone is not polling the site all day.
    useEffect(() => {
        let last = Date.now();
        const maybe = () => {
            if (document.visibilityState !== 'visible') return;
            if (Date.now() - last < RETRY_AFTER_MS) return;
            last = Date.now();
            setTick((n) => n + 1);
        };
        document.addEventListener('visibilitychange', maybe);
        window.addEventListener('online', maybe);
        return () => {
            document.removeEventListener('visibilitychange', maybe);
            window.removeEventListener('online', maybe);
        };
    }, []);

    return { data, checking, refresh: () => setTick((n) => n + 1) };
}

const cairoDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

export function cairoToday(now: number): string {
    return cairoDate.format(new Date(now));
}

// The last calendar day any channel has a grid for, as YYYY-MM-DD.
export function lastCoveredDay(channels: Channel[]): string {
    let max = '';
    for (const c of channels) {
        for (const d of c.days) {
            for (const e of d.entries) {
                const day = e.iso.slice(0, 10);
                if (day > max) max = day;
            }
        }
    }
    return max;
}

export function scheduleAgeHours(data: ScheduleData, now: number): number {
    const t = +new Date(data.generatedAt);
    if (!Number.isFinite(t)) return Infinity;
    return (now - t) / 3600000;
}

// Two different kinds of "not current": the grid does not reach today, so the app must
// stop implying it knows what is on now; or it covers today but what we hold is old
// enough that it may already be wrong.
export type Coverage = { lastDay: string; today: string; covered: boolean; ageHours: number; softOld: boolean };

export function coverage(data: ScheduleData, now: number): Coverage {
    const lastDay = lastCoveredDay(data.channels);
    const today = cairoToday(now);
    const ageHours = scheduleAgeHours(data, now);
    const covered = !!lastDay && lastDay >= today;
    return { lastDay, today, covered, ageHours, softOld: covered && ageHours > SAY_STALE_AFTER_H };
}
