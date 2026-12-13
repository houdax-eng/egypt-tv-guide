import { MENU } from './menu';

// The Sat.tv guide can only be read from a real browser on an ordinary connection.
// sat.tv answers GitHub runners, Cloudflare's own egress and other datacenters with a
// block page, so the reading happens in a WebView inside this app, on whatever network
// the phone is on. The reading is a native plugin; the upload is here; the commit and
// the feed rebuild happen in the worker, which is the only place the repo token lives.
type SatTvResult = { rowsJson: string; daysJson: string };
type SatTvNative = {
    run(opts: { days?: number }): Promise<SatTvResult>;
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
    return plugin && typeof plugin.run === 'function' ? plugin : null;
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
    onProgress({ phase: 'running', text: MENU.sattv.opening, detail: MENU.sattv.openingHint });
    // The native side reports what it is doing, day by day, and the row shows it. This
    // is a poll rather than a callback so nothing is pushed across threads natively.
    let last = '';
    const timer = window.setInterval(() => {
        if (!plugin.progress) return;
        plugin.progress()
            .then((res) => {
                const text = String(res?.text || '');
                const detail = String(res?.detail || '');
                const line = text + '|' + detail;
                if (text && line !== last) {
                    last = line;
                    onProgress({ phase: 'running', text, detail });
                }
            })
            .catch(() => {});
    }, 1500);
    let scraped: SatTvResult;
    try {
        scraped = await plugin.run({ days: 4 });
    } catch (err) {
        window.clearInterval(timer);
        return { phase: 'error', text: messageFor(err as Failure) };
    }
    window.clearInterval(timer);
    let rows: string[] = [];
    let days: string[] = [];
    try {
        rows = JSON.parse(scraped?.rowsJson || '[]') as string[];
        days = JSON.parse(scraped?.daysJson || '[]') as string[];
    } catch {
        rows = [];
    }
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
