# Family archive

The standalone page at `/family` shares the Vercel project with the sports dashboard. Vite reassembles the encrypted parts in `family-assets/` as individually retrievable files in `public/family-files/sealed/` and verifies their checksums before copying the static site. The generated directory is ignored by Git. The rewrite in `vercel.json` handles the bare URL and the trailing slash before the sports app fallback. Building the site needs no private inputs. The short code uses a same-origin server function at runtime.

The entrance, illustration, fonts and client loader are public. The catalog and objects use authenticated encryption (AES-256-GCM, a fresh random 96-bit nonce per object and a path-specific authenticated label). The private recovery code is a random 32-byte key in unpadded base64url format. It never belongs in the source tree, a URL, logs, a public issue or a Vite environment variable. The browser decrypts the catalog and requested files locally. Bookmarks are encrypted separately. The archive menu provides a lock action.

Anyone who knows or guesses the short code can read the entire edition, including private notes. The private research toggle is only a display preference. Use a separate, redacted edition for wider distribution. Treat changes to the public loader as sensitive, since an altered page could collect codes. Changing the current code cannot revoke access to past copies or Git history.

## Family access

The original recovery code remains valid for the encrypted catalog, media, and bookmarks. Keep it separately. Visitors can also enter the shared short code. Its spelling is case-sensitive. A short code that is easy to guess offers limited privacy.

The browser uses PBKDF2-SHA256 with 600,000 iterations and a random salt. Only the SHA-256 digest of that derived value goes to `/api/family-access`. The server answers with an HMAC under a key specific to this archive. The browser combines that answer with the local value using HKDF and opens the AES-GCM envelope in `code.json`. A wrong code fails locally. Neither code is sent to the function. The per-instance request limit slows rapid attempts but is not a global limit.

The function uses `FAMILY_ACCESS_SECRET` when configured, otherwise it derives an isolated subkey from the existing server-side project signing secret (`BLOB_READ_WRITE_TOKEN` in production). Changing that secret requires a fresh envelope. The recovery code works independently of the service.

To set a new short code, run the following in Bash from `fpl-dashboard`. Use the production service and keep the recovery file outside the checkout. Commit the updated `public/family-files/code.json` only after verification.

```bash
read -rs -p 'New family code ' short_code
printf '%s' "$short_code" | node scripts/set-family-code.mjs /private/path/to/recovery-key
unset short_code
node --test scripts/family-code.test.mjs
```

Old copies of the envelope may remain usable with old codes and the same server secret. If access needs to be revoked, rotate the server secret, create a new archive key for future editions, and regenerate the envelope. Previously downloaded copies cannot be recalled.

## Update from the private source

Run these commands from `fpl-dashboard` using Node 22 or newer. Keep the original project and the code file outside the checkout. The code file contains only the access code.

```sh
node scripts/pack-family.mjs /absolute/path/to/source/dist /absolute/path/to/code-file
npm run build
node scripts/check-family.mjs /absolute/path/to/code-file
```

The packer keeps unchanged encrypted assets and verifies decrypted bytes against the private original. Commit the updated encrypted parts, file manifest and encrypted catalog together. A wrong code will stop an update. The current catalog also contains private additions in its encrypted edition data. Keep the catalog in place while repacking from the original source. The packer stops if the source no longer matches these edits. Back up the catalog, recovery key and correspondence separately before any key rotation. Changing the archive key requires migrating the private edition and re-encrypting all letters. Removing the catalog would lose the edition and disconnect the book. Never use an ordinary password as the key. Regenerate the short-code envelope whenever the recovery key changes.

Before merging, check the locked entrance, a direct link to a profile, newspaper scans and lock action on the preview. Check the dashboard and college football routes as well. An ordinary deployment can verify the public files without any keys using `node scripts/check-family.mjs`.

## Family letters

Visitors can open the book at `/family#letters` once they unlock the archive. Everyone with archive access can read and contribute. Signatures are supplied by the writers and do not authenticate their identities. One local draft per browser profile is encrypted in local storage. Saving to the book creates an immutable entry. Printing or saving a text copy produces a readable, unencrypted copy.

The browser encrypts each entry with the archive key, a fresh nonce and authenticated data bound to its random UUID. Only the encrypted box, random ID and server timestamp are stored in Vercel Blob. The API accepts a separate random bearer credential from the encrypted edition. Its SHA-256 verifier is in the function. Keep the original credential and the same Blob store across releases. A fresh credential produces a different storage prefix. Server logs, public repository files, and URLs must never contain the credential or the recovery key.

A repository backup does not include the live letters. Preserve the journal objects in Blob along with their paths, then verify the backup by reading the book with the corresponding edition. No user-facing update or delete method is exposed.

Run the client and server checks from `fpl-dashboard`.

```sh
node --test scripts/family-code.test.mjs scripts/family-letters.test.mjs
npm test -- src/__tests__/familyLetters.test.js
```
