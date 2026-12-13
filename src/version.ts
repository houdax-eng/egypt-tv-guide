import { useEffect, useState } from 'react';
import { feedUrl } from './schedule';

// The web app updates itself through its service worker (updates.ts). The APK cannot
// install itself silently, so it downloads the new APK and hands it to Android's own
// installer: the system screen is what asks for the final tap. On Android 8+ the user
// has to allow this app to install packages once, and the app says so plainly when
// that permission is missing rather than pretending the update happened.
//
// Bump APP_VERSION_CODE in the same commit that publishes a new APK.
export const APP_VERSION_CODE = 4;

const DISMISS_KEY = 'nowon.update.dismissed.v1';
const APK_PAGE = 'https://github.com/houdax-eng/egypt-tv-guide/raw/main/apk/egypt-tv-guide.apk';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export type UpdatePhase = 'idle' | 'downloading' | 'installing' | 'needsPermission' | 'failed';

type Latest = { code: number; url: string };

type SelfUpdate = {
    download?: (o: { url: string }) => Promise<{ id: number }>;
    status?: (o: { id: number }) => Promise<{ state: string; progress?: number; reason?: string }>;
    install?: (o: { id: number }) => Promise<{ needsPermission?: boolean; started?: boolean }>;
    canInstall?: () => Promise<{ allowed: boolean }>;
};

let lastKnownUrl = APK_PAGE;
let lastKnownCode = 0;

function onDevice(): boolean {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; platform?: string } }).Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function') return cap.isNativePlatform();
    return !!cap.platform && cap.platform !== 'web';
}

function selfUpdate(): SelfUpdate | null {
    const cap = (window as unknown as { Capacitor?: { Plugins?: { SelfUpdate?: SelfUpdate } } }).Capacitor;
    const plugin = cap?.Plugins?.SelfUpdate;
    if (!plugin || typeof plugin.download !== 'function') return null;
    return plugin;
}

function versionUrl(): string {
    try {
        return new URL('version.json', feedUrl()).toString();
    } catch {
        return '';
    }
}

export function openUrl(url: string) {
    // The Browser plugin ships inside the APK (a Custom Tab). Anywhere else, hand the
    // link to the platform. Used only as a fallback when the installer path is missing.
    const cap = (window as unknown as {
        Capacitor?: { Plugins?: { Browser?: { open?: (o: { url: string }) => Promise<unknown> } } };
    }).Capacitor;
    const plugin = cap?.Plugins?.Browser;
    const fallback = () => {
        try {
            window.open(url, '_blank');
        } catch {
            /* nothing else to try */
        }
    };
    if (plugin && typeof plugin.open === 'function') {
        plugin.open({ url }).catch(fallback);
        return;
    }
    fallback();
}

export function openDownload() {
    openUrl(lastKnownUrl);
}

// 'unknown' covers offline, a missing file and a blocked request: the caller says
// nothing rather than telling him something untrue.
export async function checkLatest(): Promise<'newer' | 'latest' | 'unknown'> {
    if (!onDevice()) return 'unknown';
    const url = versionUrl();
    if (!url) return 'unknown';
    try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return 'unknown';
        const data = (await res.json()) as { apk?: { versionCode?: number; url?: string } };
        const code = Number(data?.apk?.versionCode || 0);
        if (!code) return 'unknown';
        lastKnownCode = code;
        if (typeof data.apk?.url === 'string' && /^https:\/\//.test(data.apk.url)) lastKnownUrl = data.apk.url;
        return code > APP_VERSION_CODE ? 'newer' : 'latest';
    } catch {
        return 'unknown';
    }
}

export function useApkUpdate() {
    const [latest, setLatest] = useState<Latest | null>(null);
    const [phase, setPhase] = useState<UpdatePhase>('idle');
    const [progress, setProgress] = useState(0);

    useEffect(() => {
        if (!onDevice()) return;
        if (!versionUrl()) return;
        let alive = true;

        const check = async () => {
            const state = await checkLatest();
            if (!alive || state !== 'newer') return;
            try {
                if (window.localStorage.getItem(DISMISS_KEY) === String(lastKnownCode)) return;
            } catch {
                /* storage blocked: it just asks again next launch */
            }
            setLatest({ code: lastKnownCode, url: lastKnownUrl });
        };

        check();
        const timer = window.setInterval(check, CHECK_EVERY_MS);
        const onVisible = () => {
            if (document.visibilityState === 'visible') check();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            alive = false;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);

    const dismiss = () => {
        if (latest) {
            try {
                window.localStorage.setItem(DISMISS_KEY, String(latest.code));
            } catch {
                /* storage blocked */
            }
        }
        setLatest(null);
        setPhase('idle');
    };

    const install = async () => {
        const url = latest?.url || lastKnownUrl;
        const plugin = selfUpdate();
        if (!plugin || !plugin.download || !plugin.status || !plugin.install) {
            // No native installer available: the honest fallback is the download page.
            openUrl(url);
            return;
        }
        setPhase('downloading');
        setProgress(0);
        try {
            const { id } = await plugin.download({ url });
            for (let i = 0; i < 900; i++) {
                await new Promise((r) => window.setTimeout(r, 1000));
                const st = await plugin.status({ id });
                if (st.state === 'done') {
                    setPhase('installing');
                    const res = await plugin.install({ id });
                    if (res && res.needsPermission) {
                        setPhase('needsPermission');
                    } else {
                        setPhase('idle');
                        setLatest(null);
                    }
                    return;
                }
                if (st.state === 'failed') {
                    setPhase('failed');
                    return;
                }
                setProgress(st.progress || 0);
            }
            setPhase('failed');
        } catch {
            setPhase('failed');
        }
    };

    const open = () => {
        if (latest?.url) lastKnownUrl = latest.url;
        void install();
    };

    return { latest, dismiss, open, install, phase, progress };
}
