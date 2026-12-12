import { useEffect, useState } from 'react';
import { feedUrl } from './schedule';

// The web app updates itself through its service worker (updates.ts). The APK
// cannot: Android only installs a downloaded file when the user taps it. So the
// app asks the published version.json whether a newer build exists, and if one
// does it shows a bar that opens the download. The install stays in the user's
// hands, and a check that fails stays silent: no error, no spinner.
//
// Bump APP_VERSION_CODE in the same commit that publishes a new APK.
export const APP_VERSION_CODE = 2;

const DISMISS_KEY = 'nowon.update.dismissed.v1';
const APK_PAGE = 'https://github.com/houdax-eng/egypt-tv-guide/raw/main/apk/egypt-tv-guide.apk';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

type Latest = { code: number; url: string };

function onDevice(): boolean {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; platform?: string } }).Capacitor;
    if (!cap) return false;
    if (typeof cap.isNativePlatform === 'function') return cap.isNativePlatform();
    return !!cap.platform && cap.platform !== 'web';
}

function versionUrl(): string {
    try {
        return new URL('version.json', feedUrl()).toString();
    } catch {
        return '';
    }
}

export function useApkUpdate() {
    const [latest, setLatest] = useState<Latest | null>(null);

    useEffect(() => {
        if (!onDevice()) return;
        const url = versionUrl();
        if (!url) return;
        let alive = true;
        let dismissed = '';
        try {
            dismissed = window.localStorage.getItem(DISMISS_KEY) || '';
        } catch {
            /* storage blocked: it just asks again next launch */
        }

        const check = async () => {
            try {
                const res = await fetch(url, { cache: 'no-store' });
                if (!res.ok) return;
                const data = (await res.json()) as { apk?: { versionCode?: number; url?: string } };
                const code = Number(data?.apk?.versionCode || 0);
                if (!alive || !code || code <= APP_VERSION_CODE) return;
                if (String(code) === dismissed) return;
                const target =
                    typeof data.apk?.url === 'string' && /^https:\/\//.test(data.apk.url)
                        ? data.apk.url
                        : APK_PAGE;
                setLatest({ code, url: target });
            } catch {
                /* offline, blocked, or no file yet: nothing to say */
            }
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
    };

    const open = () => {
        const url = latest?.url || APK_PAGE;
        // The Browser plugin ships inside the APK (Chrome Custom Tab, which can
        // download a file). On anything else, hand the link to the platform.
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
    };

    return { latest, dismiss, open };
}
