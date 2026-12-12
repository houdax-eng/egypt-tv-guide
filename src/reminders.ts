// Reminders: «ذكّرني» asks the phone to tell him before a programme starts, with the
// app closed. The browser cannot schedule a notification on the device, so the phone
// subscribes to push and a small worker holds the reminder and sends it at the time.
// Everything here works without that worker except the last step, and when it is not
// configured the app says so instead of pretending a reminder exists.

// Filled in when the worker is deployed. Empty means reminders are not live yet.
export const REMINDER_ENDPOINT = 'https://nowon-reminders.houda-x.workers.dev';

export const remindersLive = REMINDER_ENDPOINT !== '';

// A reminder is a Web Push, and a WebView does not have the Push API: Android's
// WebView (which is what the installed APK runs in) has no PushManager at all, so the
// APK can never receive one. The site in Chrome can, and so can the site added to the
// home screen on iOS. The button is only offered where it can actually work.
// Inside the installed app the web Push API does not exist; the native push plugin
// (Firebase Cloud Messaging) does the same job there. This is the only difference
// between the two routes: which one delivers the notification.
type NativePush = {
    addListener: (event: string, cb: (data: { value?: string }) => void) => unknown;
    requestPermissions: () => Promise<{ receive?: string }>;
    register: () => Promise<void>;
};

const nativePush = (): NativePush | null => {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: Record<string, unknown> } }).Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return null;
    const plugin = cap.Plugins && (cap.Plugins.PushNotifications as NativePush | undefined);
    return plugin && typeof plugin.register === 'function' ? plugin : null;
};

export const remindersSupported = () =>
    typeof window !== 'undefined' && (!!nativePush() || ('serviceWorker' in navigator && 'PushManager' in window));

const TOKEN_KEY = 'nowon.fcm.v1';
let fcmToken: string | null = null;
let tokenWaiters: ((token: string | null) => void)[] = [];

const settle = (token: string | null) => {
    fcmToken = token;
    const waiting = tokenWaiters;
    tokenWaiters = [];
    for (const resolve of waiting) resolve(token);
};

// Asks for the notification permission the app needs on Android 13 and later, then
// registers with FCM. Called when the app opens, so the token is ready before a tap.
export async function primeNativePush() {
    const plugin = nativePush();
    if (!plugin) return;
    plugin.addListener('registration', (data) => {
        if (data && data.value) {
            try {
                window.localStorage.setItem(TOKEN_KEY, data.value);
            } catch {
                /* storage blocked */
            }
            settle(data.value);
        }
    });
    plugin.addListener('registrationError', () => settle(null));
    try {
        const permission = await plugin.requestPermissions();
        if (permission.receive === 'granted') await plugin.register();
    } catch {
        /* no permission, no token; addReminder reports it */
    }
}

function waitForToken(timeoutMs = 8000): Promise<string | null> {
    if (fcmToken) return Promise.resolve(fcmToken);
    try {
        const saved = window.localStorage.getItem(TOKEN_KEY);
        if (saved) {
            fcmToken = saved;
            return Promise.resolve(saved);
        }
    } catch {
        /* storage blocked */
    }
    return new Promise((resolve) => {
        tokenWaiters.push(resolve);
        window.setTimeout(() => resolve(fcmToken), timeoutMs);
    });
}

const STORE_KEY = 'nowon.reminders.v1';
const LEAD_MIN = 5;

export type Reminder = {
    id: string;
    title: string;
    channel: string;
    startIso: string;
    leadMin: number;
    // Filled in once the worker accepts it: which device it belongs to, and the token
    // that proves this device may cancel it. Both stay on this phone.
    endpoint?: string;
    fcmToken?: string;
    token?: string;
    // The id the worker stored it under, when it differs from ours (it sanitises ids).
    serverId?: string;
};

export type ReminderResult =
    | 'ok'
    | 'not_live'
    | 'unsupported'
    | 'needs_home_screen'
    | 'denied'
    | 'failed';

export const reminderId = (startIso: string, title: string, channel: string) =>
    `${startIso}|${channel}|${title}`.slice(0, 180);

export function loadReminders(): Reminder[] {
    try {
        const raw = window.localStorage.getItem(STORE_KEY);
        const list = raw ? (JSON.parse(raw) as Reminder[]) : [];
        if (!Array.isArray(list)) return [];
        const now = Date.now();
        // Keep only reminders that are still ahead of us.
        return list.filter((r) => r && r.id && +new Date(r.startIso) + 3600000 > now);
    } catch {
        return [];
    }
}

function saveReminders(list: Reminder[]) {
    try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch {
        /* storage blocked: the reminder still exists on the server */
    }
}

export function forgetReminder(id: string) {
    saveReminders(loadReminders().filter((r) => r.id !== id));
}

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// A web app on iOS receives push only from the home screen, never from a Safari tab.
export const runningStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

export const needsHomeScreen = () => isIOS() && !runningStandalone();

// The service worker and the push key are fetched once at launch so that the tap itself
// does no slow work: Safari only allows the permission prompt inside the gesture.
let primePromise: Promise<{ reg: ServiceWorkerRegistration; key: Uint8Array } | null> | null = null;
let primed: { reg: ServiceWorkerRegistration; key: Uint8Array } | null = null;

function urlBase64ToBytes(base64: string): Uint8Array {
    const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(padded);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
}

export function primeReminders() {
    if (!remindersLive || primePromise) return primePromise;
    primePromise = (async () => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
        try {
            const reg = await navigator.serviceWorker.ready;
            const res = await fetch(`${REMINDER_ENDPOINT}/vapid-key`, { cache: 'no-store' });
            if (!res.ok) return null;
            const body = (await res.json()) as { key?: string };
            if (!body.key) return null;
            primed = { reg, key: urlBase64ToBytes(body.key) };
            return primed;
        } catch {
            return null;
        }
    })();
    return primePromise;
}

async function subscribe(): Promise<PushSubscription | null> {
    const ready = primed || (await primeReminders());
    if (!ready) return null;
    const existing = await ready.reg.pushManager.getSubscription();
    if (existing) return existing;
    try {
        return await ready.reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: ready.key as unknown as BufferSource,
        });
    } catch {
        return null;
    }
}

export async function addReminder(reminder: Reminder): Promise<ReminderResult> {
    if (!remindersLive) return 'not_live';
    const plugin = nativePush();
    if (plugin) return addNativeReminder(plugin, reminder);
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
    if (needsHomeScreen()) return 'needs_home_screen';
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return 'denied';

    const sub = await subscribe();
    if (!sub) {
        return typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'denied' : 'failed';
    }
    try {
        const res = await fetch(`${REMINDER_ENDPOINT}/subscribe`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ subscription: sub.toJSON(), reminder }),
        });
        if (!res.ok) return 'failed';
        const body = (await res.json()) as { id?: string; cancelToken?: string };
        // The token is this device's proof that it may cancel this reminder later, and the
        // worker's id is the one it will look the reminder up by.
        saveReminders([
            ...loadReminders().filter((r) => r.id !== reminder.id),
            {
                ...reminder,
                endpoint: sub.endpoint,
                token: body.cancelToken || '',
                serverId: body.id || reminder.id,
            },
        ]);
    } catch {
        return 'failed';
    }
    return 'ok';
}

// The installed app's route: the phone's FCM token stands in for a push subscription.
async function addNativeReminder(plugin: NativePush, reminder: Reminder): Promise<ReminderResult> {
    try {
        const permission = await plugin.requestPermissions();
        if (permission.receive !== 'granted') return 'denied';
        await plugin.register();
    } catch {
        return 'failed';
    }
    const token = await waitForToken();
    if (!token) return 'denied';
    try {
        const res = await fetch(`${REMINDER_ENDPOINT}/subscribe`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ reminder, device: { kind: 'fcm', token } }),
        });
        if (!res.ok) return 'failed';
        const body = (await res.json()) as { id?: string; cancelToken?: string };
        saveReminders([
            ...loadReminders().filter((r) => r.id !== reminder.id),
            {
                ...reminder,
                token: body.cancelToken || '',
                serverId: body.id || reminder.id,
                fcmToken: token,
            },
        ]);
    } catch {
        return 'failed';
    }
    return 'ok';
}

export async function cancelReminder(reminder: Reminder): Promise<void> {
    // The stored copy carries the endpoint and token the worker needs to accept a cancel.
    const stored = loadReminders().find((r) => r.id === reminder.id) || reminder;
    forgetReminder(reminder.id);
    if (!remindersLive || !stored.token) return;
    const target = stored.fcmToken
        ? { device: { kind: 'fcm', token: stored.fcmToken } }
        : { endpoint: stored.endpoint };
    try {
        await fetch(`${REMINDER_ENDPOINT}/cancel`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: stored.serverId || stored.id, cancelToken: stored.token, ...target }),
        });
    } catch {
        // The row is already cleared locally; the worker drops it once it is due.
    }
}

export const reminderFor = (startIso: string, title: string, channel: string): Reminder => ({
    id: reminderId(startIso, title, channel),
    title,
    channel,
    startIso,
    leadMin: LEAD_MIN,
});

export function resultMessage(result: ReminderResult): string {
    switch (result) {
        case 'ok':
            return 'هنفكّرك قبل البرنامج بخمس دقايق.';
        case 'not_live':
            return 'التذكيرات مش مفعّلة لسه.';
        case 'unsupported':
            return 'المتصفح ده مش بيدعم التنبيهات.';
        case 'needs_home_screen':
            return 'على الآيفون: ضيف التطبيق للشاشة الرئيسية الأول، وبعدها التنبيهات تشتغل.';
        case 'denied':
            return 'التنبيهات مقفولة. افتحها من إعدادات المتصفح للتطبيق ده.';
        default:
            return 'معرفناش نسجّل التذكير. جرّب تاني.';
    }
}
