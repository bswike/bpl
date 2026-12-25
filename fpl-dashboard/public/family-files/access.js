// A high-entropy recovery key still opens existing media and bookmarks.
// For a short code the same key is wrapped under a second, server-assisted key.
const utf8 = value => new TextEncoder().encode(value);
const scope = utf8('family/v1/short-code');
export const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,'0')).join('');
export function bytes(value, length) {
  if (typeof value !== 'string' || value.length !== 2 * length || !/^[a-f0-9]+$/.test(value)) {
    throw new Error('Invalid access configuration');
  }
  return new Uint8Array(value.match(/../g).map(pair => parseInt(pair, 16)));
}
export async function wrappingKey(code, salt, requestAnswer) {
  const { subtle } = crypto;
  const data = utf8(code.trim());
  if (!data.length || data.length > 256) throw new Error('Invalid code length');
  const base = await subtle.importKey('raw', data, 'PBKDF2', false, ['deriveBits']);
  const root = await subtle.deriveBits({name:'PBKDF2', salt, iterations:600000, hash:'SHA-256'}, base, 256);
  const challenge = hex(await subtle.digest('SHA-256', root));
  const answer = bytes(await requestAnswer(challenge), 32);
  const local = await subtle.importKey('raw', root, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    {name:'HKDF', hash:'SHA-256', salt:answer, info:scope},
    local, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']
  );
}
export function parameters(iv) {
  return {name:'AES-GCM', iv, additionalData:scope};
}
export async function openEnvelope(code, envelope, requestAnswer) {
  if (envelope.version !== 1) throw new Error('Unsupported access configuration');
  const key = await wrappingKey(code, bytes(envelope.salt,16), requestAnswer);
  return crypto.subtle.decrypt(parameters(bytes(envelope.iv,12)), key, bytes(envelope.sealed,48));
}
