'use strict';
// Compress, then AES-256-GCM with a key from the password (PBKDF2). Same code in Node and in the browser.
const ROUNDS = 600000;

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

async function keyFrom(password, salt) {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// Layout: 16 bytes salt, 12 bytes iv, ciphertext with tag.
async function encrypt(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const packed = await pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), packed));
  const out = new Uint8Array(28 + body.length);
  out.set(salt); out.set(iv, 16); out.set(body, 28);
  return out;
}

async function decrypt(bytes, password) {
  const key = await keyFrom(password, bytes.slice(0, 16));
  const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  return new TextDecoder().decode(await pipe(packed, new DecompressionStream('gzip')));
}

if (typeof module !== 'undefined') module.exports = { encrypt, decrypt };
