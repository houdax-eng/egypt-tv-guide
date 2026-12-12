// Prints a fresh VAPID key pair. Run once, then keep the private key out of the repo:
//   node server/keys.mjs
//   npx wrangler secret put VAPID_PRIVATE_KEY     (paste the private value)
//   put the public value in wrangler.toml and in the app's REMINDER_ENDPOINT step.
import { webcrypto as crypto } from 'node:crypto';

const b64u = (b) => Buffer.from(b).toString('base64url');

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);

console.log('VAPID_PUBLIC_KEY =', b64u(pub));
console.log('VAPID_PRIVATE_KEY =', jwk.d);
console.log('\nPublic key is safe to commit. The private key is a secret: never commit it.');
