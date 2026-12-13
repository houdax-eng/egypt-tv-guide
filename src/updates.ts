import { useEffect, useState } from 'react';

// The web app updates itself. The browser downloads the new version in the background
// while the app is open; when it is ready this hook reports it and the app shows a bar.
// Tapping the bar reloads into the new version, in the same tab and on the same screen.
// Nothing is installed from a file: that is a store capability, not a web one.
const TAB_KEY = 'nowon.tab.v1';

// Reading navigator.serviceWorker throws in a sandboxed or third-party iframe
// (the File preview is one). A missing worker is not an error: the app just
// updates the way it did before service workers existed.
function swRef(): ServiceWorkerContainer | null {
    try {
        return navigator.serviceWorker || null;
    } catch {
        return null;
    }
}
const CHECK_EVERY_MS = 30 * 60 * 1000;

export function rememberTab(tab: string) {
    try {
        window.sessionStorage.setItem(TAB_KEY, tab);
    } catch {
        /* storage blocked: the app just opens on the default tab after an update */
    }
}

export function restoreTab(fallback: string): string {
    try {
        const t = window.sessionStorage.getItem(TAB_KEY);
        if (t && ['home', 'channels', 'terrestrial', 'ramadan', 'favs'].includes(t)) return t;
    } catch {
        /* storage blocked */
    }
    return fallback;
}

export function useAppUpdate() {
    const [ready, setReady] = useState(false);
    const [applying, setApplying] = useState(false);

    useEffect(() => {
        // Inside the APK the files ship with the app and the service worker only ever
        // holds an older copy. Reloading there costs him his place, so it is off on device.
        const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; platform?: string } })
            .Capacitor;
        if (cap && (cap.isNativePlatform ? cap.isNativePlatform() : !!cap.platform && cap.platform !== 'web')) {
            return;
        }
        const sw = swRef();
        if (!sw) return;
        let alive = true;
        // A page that never had a controller is the first install, not an update.
        let hadController = !!sw.controller;
        const onChange = () => {
            if (!alive) return;
            if (hadController) setReady(true);
            hadController = true;
        };
        sw.addEventListener('controllerchange', onChange);

        const check = () => {
            sw.getRegistration()
                .then((reg) => {
                    if (!alive || !reg) return;
                    reg.update().catch(() => {});
                    // A worker that finished downloading and is waiting its turn.
                    if (reg.waiting && sw.controller) setReady(true);
                })
                .catch(() => {});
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
            sw.removeEventListener('controllerchange', onChange);
        };
    }, []);

    const apply = () => {
        if (applying) return;
        setApplying(true);
        const sw = swRef();
        const reload = () => window.location.reload();
        if (!sw) {
            reload();
            return;
        }
        sw.getRegistration()
            .then((reg) => {
                if (reg && reg.waiting) {
                    // Older service worker still holding the previous version.
                    const go = () => reload();
                    sw.addEventListener('controllerchange', go, { once: true });
                    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                    window.setTimeout(go, 2500);
                    return;
                }
                reload();
            })
            .catch(reload);
    };

    return { ready, applying, apply };
}
