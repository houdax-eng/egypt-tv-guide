import { useEffect, useState } from 'react';
import { feedUrl } from './schedule';

// The web app updates itself through its service worker (updates.ts). The APK cannot
// install itself silently, so it downloads the new APK and hands it to Android's own
// installer: the system screen is what asks for the final tap. On Android 8+ the user
// has to allow this app to install packages once, and the app says so plainly when
// that permission is missing rather than pretending the update happened.
//
// Bump APP_VERSION_CODE in the same commit that publishes a new APK.
export const APP_VERSION_NAME = '1.12';
export const APP_VERSION_CODE = 13;

const DISMISS_KEY = 'nowon.update.dismissed.v1';
const LAST_FAIL_KEY = 'nowon.update.lastFailure.v1';
// Straight at the file, not the github.com link: that one answers 302 and sends
// DownloadManager to raw.githubusercontent.com, and one less hop is one less way
// for a phone to fail.
const APK_PAGE = 'https://raw.githubusercontent.com/houdax-eng/egypt-tv-guide/main/apk/egypt-tv-guide.apk';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export type UpdatePhase = 'idle' | 'downloading' | 'installing' | 'needsPermission' | 'failed';

type Latest = { code: number; url: string };

type SelfUpdate = {
    download?: (o: { url: string }) => Promise<{ id?: number; downloadId?: number }>;
    status?: (o: { id: number }) => Promise<{ state: string; progress?: number; reason?: string }>;
    install?: (o: { id: number }) => Promise<{ needsPermission?: boolean; started?: boolean }>;
    downloadDirect?: (o: { url: string }) => Promise<{ path?: string; bytes?: number }>;
    installFile?: (o: { path?: string }) => Promise<{ needsPermission?: boolean; started?: boolean }>;
    addListener?: (
        event: string,
        cb: (d: { percent?: number }) => void,
    ) => Promise<{ remove?: () => void }> | { remove?: () => void };
    canInstall?: () => Promise<{ allowed: boolean }>;
};

let lastKnownUrl = APK_PAGE;
let lastKnownCode = 0;
let lastKnownName = '';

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
        const data = (await res.json()) as { apk?: { versionCode?: number; versionName?: string; url?: string } };
        const code = Number(data?.apk?.versionCode || 0);
        if (!code) return 'unknown';
        lastKnownCode = code;
        lastKnownName = String(data?.apk?.versionName || '');
        if (typeof data.apk?.url === 'string' && /^https:\/\//.test(data.apk.url)) lastKnownUrl = data.apk.url;
        return code > APP_VERSION_CODE ? 'newer' : 'latest';
    } catch {
        return 'unknown';
    }
}

/** "1.5 (6)", so a build can be named out loud without opening anything. */
export function versionLabel(code = APP_VERSION_CODE, name = APP_VERSION_NAME): string {
    return name ? name + ' (' + code + ')' : String(code);
}

/** What he is on, and what the server offers when that is newer. */
export function versionLine(): { mine: string; newer: string } {
    return {
        mine: versionLabel(),
        newer: lastKnownCode > APP_VERSION_CODE ? versionLabel(lastKnownCode, lastKnownName) : '',
    };
}

/**
 * The reason a download failed, in words he can act on, with Android's own code kept
 * in brackets so a report of "it failed" becomes a code we can look up.
 */
export function reasonText(reason: string): string {
    const raw = String(reason || '').trim();
    const m = raw.match(/(\d{3,4})\s*$/);
    const code = m ? Number(m[1]) : 0;
    const known: Record<number, string> = {
        400: 'السيرفر رفض الطلب',
        401: 'السيرفر مش بيسمح بالتنزيل',
        403: 'السيرفر رفض التنزيل',
        404: 'الملف مش موجود على السيرفر',
        1000: 'خطأ غير معروف من نظام التنزيل',
        1001: 'الملف مش موجود',
        1002: 'خطأ في الشبكة',
        1004: 'الملف مش قابل للكتابة',
        1006: 'المساحة مش كفاية',
        1007: 'الشبكة مش متاحة',
        1008: 'فيه ملف قديم بنفس الاسم',
        1009: 'الشبكة اتقطعت',
    };
    if (code && known[code]) return known[code] + ' (' + code + ')';
    if (/gone/i.test(raw)) return 'نظام التنزيل ضيّع الطلب';
    if (/timeout/i.test(raw)) return 'التنزيل خد وقت أكتر من المسموح';
    if (/exception|refused|unavailable/i.test(raw)) return 'التنزيل ما بدأش أصلاً';
    if (/no download id/i.test(raw)) return 'نظام التنزيل ما رجّعش رقم للطلب';
    if (/short file|empty file/i.test(raw)) return 'الملف نزل ناقص';
    if (/could not open the installer/i.test(raw)) return 'فتح شاشة التثبيت فشل';
    return raw ? 'سبب غير متوقع: ' + raw : 'سبب غير معروف';
}

/** Open the APK in the phone's browser, for when the download itself will not start. */
export function openApkPage() {
    openUrl(APK_PAGE);
}

/** The last failure, kept so the menu can show it even after a restart. */
export function lastFailure(): string {
    try {
        return window.localStorage.getItem(LAST_FAIL_KEY) || '';
    } catch {
        return '';
    }
}

export function useApkUpdate() {
    const [latest, setLatest] = useState<Latest | null>(null);
    const [phase, setPhase] = useState<UpdatePhase>('idle');
    const [progress, setProgress] = useState(0);
    const [reason, setReason] = useState('');

    const fail = (why: string) => {
        setReason(why);
        setPhase('failed');
        try {
            window.localStorage.setItem(LAST_FAIL_KEY, why);
        } catch {
            /* storage blocked: the menu just has nothing to show */
        }
    };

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

    const finish = (res: { needsPermission?: boolean } | undefined) => {
        if (res && res.needsPermission) {
            setPhase('needsPermission');
        } else {
            setPhase('idle');
            setLatest(null);
        }
    };

    /** Our own HTTP download. '' means it took the job, anything else is why it did not. */
    const viaDirect = async (plugin: SelfUpdate, url: string): Promise<string> => {
        if (!plugin.downloadDirect || !plugin.installFile) return 'no direct download in this build';
        let handle: { remove?: () => void } | undefined;
        try {
            if (plugin.addListener) {
                const h = plugin.addListener('progress', (d) => {
                    if (typeof d?.percent === 'number') setProgress(d.percent);
                });
                handle = h instanceof Promise ? await h : h;
            }
            const res = await plugin.downloadDirect({ url });
            if (!res?.path) return 'the download gave no file';
            setProgress(100);
            setPhase('installing');
            finish(await plugin.installFile({ path: res.path }));
            return '';
        } catch (err) {
            return 'direct ' + String(err).slice(0, 80);
        } finally {
            try {
                handle?.remove?.();
            } catch {
                /* the listener dies with the page anyway */
            }
        }
    };

    /** DownloadManager, kept as the fallback for when our own request will not go through. */
    const viaManager = async (plugin: SelfUpdate, url: string): Promise<string> => {
        if (!plugin.download || !plugin.status || !plugin.install) return 'no download manager in this build';
        try {
            const res = await plugin.download({ url });
            const id = Number(res?.id ?? res?.downloadId ?? 0);
            if (!id) return 'no download id';
            for (let i = 0; i < 900; i++) {
                await new Promise((r) => window.setTimeout(r, 1000));
                const st = await plugin.status({ id });
                if (st.state === 'done') {
                    setPhase('installing');
                    finish(await plugin.install({ id }));
                    return '';
                }
                if (st.state === 'failed') return st.reason || 'failed';
                setProgress(st.progress || 0);
            }
            return 'timeout';
        } catch (err) {
            return String(err).slice(0, 80);
        }
    };

    const install = async () => {
        const url = latest?.url || lastKnownUrl;
        const plugin = selfUpdate();
        if (!plugin) {
            openUrl(url);
            return;
        }
        setPhase('downloading');
        setProgress(0);
        setReason('');
        // Our own request first: it is the path we control end to end, and the one that
        // can say why it failed. DownloadManager is the fallback, not the plan.
        const first = await viaDirect(plugin, url);
        if (first === '') return;
        setPhase('downloading');
        setProgress(0);
        const second = await viaManager(plugin, url);
        if (second === '') return;
        const useful = second && !/^no download manager/.test(second) ? second : first;
        fail(useful || 'failed');
    };

    const open = () => {
        if (latest?.url) lastKnownUrl = latest.url;
        void install();
    };

    return { latest, dismiss, open, install, phase, progress, reason };
}
