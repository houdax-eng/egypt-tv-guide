import { MENU } from './menu';

// The Sat.tv guide can only be read from a real browser on an ordinary connection.
// sat.tv answers GitHub runners, Cloudflare's own egress and other datacenters with a
// block page, so the reading happens in a WebView inside this app, on whatever network
// the phone is on. The reading is a native plugin; the upload is here; the commit and
// the feed rebuild happen in the worker, which is the only place the repo token lives.
type SatTvResult = { rowsJson: string; daysJson: string };
type SatTvNative = {
    fetchDay(opts: { date: string }): Promise<{
        status?: number;
        body?: string;
        warm?: number;
        retryAfter?: string | null;
    }>;
    markDone?(): Promise<unknown>;
    progress?(): Promise<{ text?: string; detail?: string }>;
    lastCrash?(): Promise<{ crashed?: boolean; at?: number; why?: string }>;
    clearCrash?(): Promise<unknown>;
};

type CapWindow = {
    Capacitor?: {
        isNativePlatform?: () => boolean;
        platform?: string;
        Plugins?: { SatTv?: SatTvNative };
    };
};

// Read the plugin the same way version.ts reaches SelfUpdate: through the bridge the
// APK injects. On the plain web build there is no bridge, so the menu row is hidden.
function nativePlugin(): SatTvNative | null {
    const cap = (window as unknown as CapWindow).Capacitor;
    if (!cap) return null;
    const native = typeof cap.isNativePlatform === 'function'
        ? cap.isNativePlatform()
        : !!cap.platform && cap.platform !== 'web';
    if (!native) return null;
    const plugin = cap.Plugins?.SatTv;
    // fetchDay, not run: this gate still tested run after the WebView was replaced, so
    // the row hid itself on a build whose plugin was perfectly fine.
    return plugin && typeof plugin.fetchDay === 'function' ? plugin : null;
}

const INGEST_URL = 'https://nowon-sattv-ingest.houda-x.workers.dev/ingest';
// Shared key that only filters casual abuse. It is not a security boundary: the worker
// validates the payload and the feed guard refuses anything thinner than what is live.
const INGEST_KEY = 'f809a9e75bc1adc472b96f0e1a4c6bf543d2c9d777e55002';

export type SatTvPhase = 'idle' | 'running' | 'uploading' | 'done' | 'error';

export type SatTvState = {
    phase: SatTvPhase;
    text: string;
    detail?: string;
};

export const sattvAvailable = () => nativePlugin() !== null;

/**
 * Whether the last sat.tv run died before it finished. A WebView whose renderer is killed
 * takes the app with it, so this is the only way the app can say what happened.
 */
export async function readLastCrash(): Promise<boolean> {
    const plugin = nativePlugin();
    if (!plugin || !plugin.lastCrash) return false;
    try {
        const res = await plugin.lastCrash();
        const crashed = !!res?.crashed;
        if (crashed && plugin.clearCrash) await plugin.clearCrash();
        return crashed;
    } catch {
        return false;
    }
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Between day requests: slow enough that sat.tv has no reason to answer 429. */
const DAY_GAP_MS = 6000;
/** First backoff when it does answer 429 and sends no Retry-After. */
const BACKOFF_MS = 15000;
/** How many times one day is retried before the run gives up and says when to return. */
const MAX_TRIES_PER_DAY = 3;
/** A Retry-After longer than this is not worth holding the menu open for. */
const MAX_INLINE_WAIT_MS = 45000;

const RETRY_KEY = 'nowon.sattv.retryAt.v1';

/** How long sat.tv has asked us to wait, in minutes, or 0 if we are clear. */
export function satTvWaitMinutes(): number {
    try {
        const at = Number(window.localStorage.getItem(RETRY_KEY) || 0);
        if (!at) return 0;
        const left = at - Date.now();
        return left > 0 ? Math.ceil(left / 60000) : 0;
    } catch {
        return 0;
    }
}

function setWait(seconds: number) {
    try {
        window.localStorage.setItem(RETRY_KEY, String(Date.now() + seconds * 1000));
    } catch {
        /* storage blocked: the deadline just is not remembered */
    }
}

function clearWait() {
    try {
        window.localStorage.removeItem(RETRY_KEY);
    } catch {
        /* storage blocked */
    }
}

/** Retry-After is either seconds or an HTTP date; anything else is ignored. */
function retrySeconds(header: string | null | undefined): number | null {
    if (!header) return null;
    const raw = String(header).trim();
    if (/^[0-9]+$/.test(raw)) return Number(raw);
    const at = Date.parse(raw);
    if (!Number.isNaN(at)) {
        const secs = Math.round((at - Date.now()) / 1000);
        return secs > 0 ? secs : 0;
    }
    return null;
}

/** The next four Cairo days, as yyyy-mm-dd, the way the sat.tv guide asks for them. */
function nextDays(count: number): string[] {
    const out: string[] = [];
    const now = new Date();
    for (let i = 0; i < count; i++) {
        const d = new Date(now.getTime() + i * 86400000);
        // Cairo is UTC+2 all year, and the guide wants the local calendar day.
        const cairo = new Date(d.getTime() + 2 * 3600000);
        out.push(cairo.toISOString().slice(0, 10));
    }
    return out;
}

/**
 * The guide page's own markup, read in the app: one tab-joined row per programme, which is
 * the shape the ingest worker already expects.
 */
function parseRows(html: string): string[] {
    if (!html || html.indexOf('Attention Required') >= 0) return [];
    const rows: string[] = [];
    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const blocks = Array.from(doc.querySelectorAll('.container-channel-events'));
        for (const block of blocks) {
            const name = (block.querySelector('.channel-title')?.textContent || '').trim();
            if (!name) continue;
            const events = Array.from(block.querySelectorAll('.container-event'));
            for (const ev of events) {
                const d = (ev.querySelector('.event-data-date')?.textContent || '').trim();
                const t = (ev.querySelector('.event-data-title')?.textContent || '').trim();
                const n = (ev.querySelector('.event-data-info')?.textContent || '').trim();
                rows.push([name, d, t, n].join('\t'));
            }
        }
    } catch {
        return [];
    }
    return rows;
}

type Failure = { code?: string; message?: string };

function messageFor(err: Failure): string {
    const code = err && err.code;
    if (code === 'BLOCKED') return MENU.sattv.blocked;
    if (code === 'EMPTY') return MENU.sattv.empty;
    if (code === 'TIMEOUT') return MENU.sattv.timeout;
    if (code === 'CANCELLED') return MENU.sattv.cancelled;
    if (code === 'BUSY') return MENU.sattv.busy;
    return MENU.sattv.failed;
}

async function upload(rows: string[], days: string[]): Promise<SatTvState> {
    const res = await fetch(INGEST_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + INGEST_KEY },
        body: JSON.stringify({ rows, days }),
    });
    let body: Record<string, unknown> = {};
    try {
        body = (await res.json()) as Record<string, unknown>;
    } catch {
        body = {};
    }
    if (!res.ok || body.ok !== true) {
        const reason = String(body.error || 'HTTP ' + res.status);
        // The scrape succeeded even when the upload does not, so say which half failed.
        return {
            phase: 'error',
            text: MENU.sattv.uploadFailed,
            detail: reason,
        };
    }
    const channels = Number(body.channels || 0);
    const entries = Number(body.entries || 0);
    const last = String(body.last || '');
    return {
        phase: 'done',
        text: MENU.sattv.done,
        detail: `${channels} ${MENU.sattv.channels} · ${entries} ${MENU.sattv.entries} · ${MENU.sattv.until} ${last}`,
    };
}

export async function refreshSatTv(onProgress: (s: SatTvState) => void): Promise<SatTvState> {
    const plugin = nativePlugin();
    if (!plugin) {
        return { phase: 'error', text: MENU.sattv.needsApp };
    }
    // sat.tv asked us to come back at a particular time. Tapping again before then only
    // re-arms the block, so the app refuses the request itself and says when to return.
    const waitNow = satTvWaitMinutes();
    if (waitNow > 0) {
        return {
            phase: 'error',
            text: MENU.sattv.slowDown,
            detail: MENU.sattv.tryIn.replace('{min}', String(waitNow)),
        };
    }
    onProgress({ phase: 'running', text: MENU.sattv.opening, detail: MENU.sattv.openingHint });
    // The native side reports what it is doing, day by day, and the row shows it. This
    // is a poll rather than a callback so nothing is pushed across threads natively.
    const days = nextDays(4);
    const rows: string[] = [];
    for (let i = 0; i < days.length; i++) {
        // sat.tv is somebody else's server and it answers 429 when asked too quickly.
        // One day at a time, with a real gap, is what keeps it answering at all.
        if (i > 0) await sleep(DAY_GAP_MS);
        onProgress({
            phase: 'running',
            text: MENU.sattv.dayOf.replace('{n}', String(i + 1)).replace('{all}', String(days.length)),
            detail: days[i],
        });
        let got = false;
        for (let attempt = 1; attempt <= MAX_TRIES_PER_DAY && !got; attempt++) {
            let res:
                | { status?: number; body?: string; warm?: number; retryAfter?: string | null }
                | undefined;
            try {
                res = await plugin.fetchDay({ date: days[i] });
            } catch (err) {
                return { phase: 'error', text: MENU.sattv.failed, detail: String(err).slice(0, 120) };
            }
            const status = Number(res?.status || 0);
            if (status === 200) {
                rows.push(...parseRows(String(res?.body || '')));
                got = true;
                break;
            }
            if (status === 429 || status === 503) {
                const asked = retrySeconds(res?.retryAfter);
                if (asked !== null && asked * 1000 > MAX_INLINE_WAIT_MS) {
                    setWait(asked);
                    return {
                        phase: 'error',
                        text: MENU.sattv.slowDown,
                        detail: MENU.sattv.tryIn.replace('{min}', String(Math.max(1, Math.ceil(asked / 60)))),
                    };
                }
                const waitMs = asked !== null ? asked * 1000 : BACKOFF_MS * attempt;
                onProgress({
                    phase: 'running',
                    text: MENU.sattv.slowDownWait.replace('{s}', String(Math.round(waitMs / 1000))),
                    detail: '',
                });
                await sleep(waitMs);
                continue;
            }
            if (status === 403) {
                // A 403 is Cloudflare refusing, not the endpoint being busy. Tapping again
                // digs deeper, so the app stands down for hours and says which request was
                // refused: the page that sets the cookies, or the day request itself.
                setWait(6 * 3600);
                return {
                    phase: 'error',
                    text: MENU.sattv.blocked,
                    detail: MENU.sattv.detailWithWarm
                        .replace('{code}', String(status))
                        .replace('{warm}', res?.warm ? String(res.warm) : '-'),
                };
            }
            return {
                phase: 'error',
                text: MENU.sattv.failed,
                detail: MENU.sattv.detailWithWarm
                    .replace('{code}', String(status))
                    .replace('{warm}', res?.warm ? String(res.warm) : '-'),
            };
        }
        if (!got) {
            setWait(600);
            return {
                phase: 'error',
                text: MENU.sattv.slowDown,
                detail: MENU.sattv.tryIn.replace('{min}', '10'),
            };
        }
    }
    clearWait();
    await plugin.markDone?.();
    if (!rows.length) {
        return { phase: 'error', text: MENU.sattv.empty };
    }
    onProgress({
        phase: 'uploading',
        text: MENU.sattv.uploading,
        detail: `${rows.length} ${MENU.sattv.rows}`,
    });
    try {
        return await upload(rows, days);
    } catch {
        return { phase: 'error', text: MENU.sattv.uploadFailed, detail: MENU.sattv.offline };
    }
}
