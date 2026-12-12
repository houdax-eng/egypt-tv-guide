// NowOn reminders worker.
//
// Holds one reminder per programme a reader taps «ذكّرني» on, and sends a Web Push a few
// minutes before it starts. The browser cannot schedule a notification on the phone, so
// this is the smallest thing that can: one worker, one KV namespace, one cron a minute.
//
// Routes:
//   GET  /vapid-key  -> { key }        the public key the app subscribes with
//   POST /subscribe  -> { ok, id }     { subscription, reminder }
//   POST /cancel     -> { ok }         { id }
//   GET  /health     -> { ok, pending }
//   cron             -> sends everything now due, deletes it, prunes dead subscriptions
//
// Secrets: VAPID_PRIVATE_KEY (base64url, 32-byte P-256 scalar), VAPID_SUBJECT (mailto:...).
// Vars:    VAPID_PUBLIC_KEY (base64url, uncompressed P-256 point), APP_ORIGIN (CORS).

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

// The only hosts we will ever POST to. A subscription's endpoint comes from the client,
// so without this the worker would fetch whatever URL it was handed (SSRF). Exact hosts,
// plus Apple's own push subdomains, which vary.
const PUSH_HOSTS = new Set([
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'web.push.apple.com',
]);

function pushEndpointAllowed(raw) {
    let url;
    try {
        url = new URL(String(raw));
    } catch {
        return false;
    }
    if (url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    if (url.port && url.port !== '443') return false;
    const host = url.hostname.toLowerCase();
    return PUSH_HOSTS.has(host) || host.endsWith('.push.apple.com');
}

const b64uToBytes = (s) => {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
};
const bytesToB64u = (b) =>
    btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const concat = (...parts) => {
    const len = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
};

async function hkdf(ikm, salt, info, length) {
    const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
    return new Uint8Array(bits);
}

// VAPID: an ES256 JWT for the push service, signed with the private key.
async function vapidHeaders(endpoint, env) {
    const aud = new URL(endpoint).origin;
    const header = bytesToB64u(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const claims = bytesToB64u(
        new TextEncoder().encode(JSON.stringify({ aud, exp, sub: env.VAPID_SUBJECT || 'mailto:noreply@example.com' }))
    );
    const unsigned = `${header}.${claims}`;
    // The stored secret is the raw private scalar; wrap it as a JWK for WebCrypto.
    const pub = b64uToBytes(env.VAPID_PUBLIC_KEY);
    const jwk = {
        kty: 'EC',
        crv: 'P-256',
        d: env.VAPID_PRIVATE_KEY,
        x: bytesToB64u(pub.slice(1, 33)),
        y: bytesToB64u(pub.slice(33, 65)),
    };
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
    const jwt = `${unsigned}.${bytesToB64u(sig)}`;
    return { Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`, TTL: '600' };
}

// RFC 8291 aes128gcm body for a single record.
async function encryptPayload(subscription, message) {
    const uaPublic = b64uToBytes(subscription.keys.p256dh);
    const authSecret = b64uToBytes(subscription.keys.auth);
    const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
    const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const ikm = await hkdf(shared, authSecret, concat(new TextEncoder().encode('WebPush: info\x00'), uaPublic, asPublic), 32);
    const cek = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: aes128gcm\x00'), 16);
    const nonce = await hkdf(ikm, salt, new TextEncoder().encode('Content-Encoding: nonce\x00'), 12);
    const plaintext = concat(new TextEncoder().encode(JSON.stringify(message)), new Uint8Array([2]));
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plaintext));
    const rs = new Uint8Array(4);
    new DataView(rs.buffer).setUint32(0, 4096);
    return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, sealed);
}

async function sendPush(subscription, message, env) {
    const body = await encryptPayload(subscription, message);
    const headers = {
        ...(await vapidHeaders(subscription.endpoint, env)),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
    };
    if (!pushEndpointAllowed(subscription.endpoint)) return 400;
    const res = await fetch(subscription.endpoint, { method: 'POST', headers, body, redirect: 'manual' });
    // A redirect is not a success and is never followed.
    return res.status;
}

// The hosted app, plus the origins a wrapped build uses. This only decides whether a
// browser lets the response through; it is not an access check.
const ALLOWED_ORIGINS = new Set([
    'https://houdax-eng.github.io',
    'https://localhost',
    'capacitor://localhost',
]);

const cors = (request, env) => {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.has(origin) ? origin : env.APP_ORIGIN || 'https://houdax-eng.github.io';
    return {
        'access-control-allow-origin': allowed,
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
        vary: 'Origin',
    };
};

const MAX_PENDING_PER_DEVICE = 40;

const sha256b64u = async (text) =>
    bytesToB64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const subKey = (hash) => `sub:${hash}`;
const remKey = (hash, id) => `rem:${hash}:${id}`;
const newToken = () => bytesToB64u(crypto.getRandomValues(new Uint8Array(24)));

// Reminder ids come from the client, so keep them boring: no separators that could
// collide with our key layout, no control characters, bounded length.
function cleanId(raw) {
    const id = String(raw || '').replace(/[\u0000-\u001f:|]/g, '').trim();
    return id.length >= 3 && id.length <= 160 ? id : '';
}

async function readJson(req) {
    try {
        return await req.json();
    } catch {
        return null;
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (request.method === 'OPTIONS') return new Response(null, { headers: cors(request, env) });

        if (url.pathname === '/vapid-key' && request.method === 'GET') {
            return new Response(JSON.stringify({ key: env.VAPID_PUBLIC_KEY }), { headers: { ...JSON_HEADERS, ...cors(request, env) } });
        }

        if (url.pathname === '/health' && request.method === 'GET') {
            const list = await env.REMINDERS.list({ prefix: 'rem:', limit: 1000 });
            return new Response(JSON.stringify({ ok: true, pending: list.keys.length }), {
                headers: { ...JSON_HEADERS, ...cors(request, env) },
            });
        }

        if (url.pathname === '/subscribe' && request.method === 'POST') {
            const body = await readJson(request);
            const sub = body && body.subscription;
            const reminder = body && body.reminder;
            const id = reminder && cleanId(reminder.id);
            if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth || !id) {
                return new Response(JSON.stringify({ ok: false, error: 'bad request' }), {
                    status: 400,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            if (!pushEndpointAllowed(sub.endpoint)) {
                return new Response(JSON.stringify({ ok: false, error: 'unsupported push service' }), {
                    status: 400,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            const start = +new Date(reminder.startIso);
            const lead = Number(reminder.leadMin);
            if (!Number.isFinite(start) || start < Date.now() || start > Date.now() + 30 * 86400000) {
                return new Response(JSON.stringify({ ok: false, error: 'reminder time out of range' }), {
                    status: 400,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            const hash = await sha256b64u(sub.endpoint);
            const pending = await env.REMINDERS.list({ prefix: `rem:${hash}:`, limit: MAX_PENDING_PER_DEVICE + 1 });
            if (pending.keys.length >= MAX_PENDING_PER_DEVICE) {
                return new Response(JSON.stringify({ ok: false, error: 'too many reminders' }), {
                    status: 429,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            const cancelToken = newToken();
            await env.REMINDERS.put(subKey(hash), JSON.stringify(sub));
            await env.REMINDERS.put(
                remKey(hash, id),
                JSON.stringify({
                    reminder: {
                        id,
                        title: String(reminder.title || '').slice(0, 120),
                        channel: String(reminder.channel || '').slice(0, 80),
                        startIso: new Date(start).toISOString(),
                        leadMin: Number.isFinite(lead) ? Math.min(60, Math.max(0, Math.round(lead))) : 5,
                    },
                    endpoint: sub.endpoint,
                    cancelToken,
                }),
                { expirationTtl: Math.max(60, Math.ceil((start - Date.now()) / 1000) + 86400) }
            );
            return new Response(JSON.stringify({ ok: true, id, cancelToken }), {
                headers: { ...JSON_HEADERS, ...cors(request, env) },
            });
        }

        if (url.pathname === '/cancel' && request.method === 'POST') {
            const body = await readJson(request);
            const id = body && cleanId(body.id);
            const endpoint = body && body.endpoint;
            const token = body && body.cancelToken;
            if (!id || !endpoint || !token || !pushEndpointAllowed(endpoint)) {
                return new Response(JSON.stringify({ ok: false, error: 'bad request' }), {
                    status: 400,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            const hash = await sha256b64u(endpoint);
            const raw = await env.REMINDERS.get(remKey(hash, id));
            if (!raw) {
                // Already gone, or never ours: nothing to say and nothing to delete.
                return new Response(JSON.stringify({ ok: true }), { headers: { ...JSON_HEADERS, ...cors(request, env) } });
            }
            const record = JSON.parse(raw);
            if (record.cancelToken !== token) {
                return new Response(JSON.stringify({ ok: false, error: 'forbidden' }), {
                    status: 403,
                    headers: { ...JSON_HEADERS, ...cors(request, env) },
                });
            }
            await env.REMINDERS.delete(remKey(hash, id));
            return new Response(JSON.stringify({ ok: true }), { headers: { ...JSON_HEADERS, ...cors(request, env) } });
        }

        return new Response(JSON.stringify({ ok: false, error: 'not found' }), {
            status: 404,
            headers: { ...JSON_HEADERS, ...cors(request, env) },
        });
    },

    async scheduled(event, env, ctx) {
        const now = Date.now();
        const list = await env.REMINDERS.list({ prefix: 'rem:', limit: 1000 });
        for (const key of list.keys) {
            const raw = await env.REMINDERS.get(key.name);
            if (!raw) continue;
            const { reminder, endpoint } = JSON.parse(raw);
            if (!pushEndpointAllowed(endpoint)) {
                await env.REMINDERS.delete(key.name);
                continue;
            }
            const start = +new Date(reminder.startIso);
            const due = start - (reminder.leadMin || 5) * 60000;
            if (due > now) continue;
            if (now > start + 30 * 60000) {
                await env.REMINDERS.delete(key.name);
                continue;
            }
            const sub = await env.REMINDERS.get(subKey(await sha256b64u(endpoint)));
            if (!sub) {
                await env.REMINDERS.delete(key.name);
                continue;
            }
            const minutes = Math.max(1, Math.round((start - now) / 60000));
            try {
                const status = await sendPush(
                    JSON.parse(sub),
                    {
                        title: reminder.title,
                        body: `على ${reminder.channel} بعد ${minutes} دقيقة`,
                        tag: reminder.id,
                        url: './',
                    },
                    env
                );
                if (status === 404 || status === 410) {
                    await env.REMINDERS.delete(subKey(await sha256b64u(endpoint)));
                    await env.REMINDERS.delete(key.name);
                } else if (status >= 200 && status < 300) {
                    await env.REMINDERS.delete(key.name);
                }
            } catch {
                // Leave it for the next minute; it is deleted once it is well past due.
            }
        }
    },
};
