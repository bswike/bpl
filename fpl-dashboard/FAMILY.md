# Family archive

The standalone page at `/family` shares the Vercel project with the sports dashboard. Vite reassembles the encrypted parts in `family-assets/` as individually retrievable files in `public/family-files/sealed/` and verifies their checksums before copying the static site. The generated directory is ignored by Git. The rewrite in `vercel.json` handles the bare URL and the trailing slash before the sports app fallback. No new server function or build secret is needed.

The entrance, illustration, fonts and client loader are public. The catalog and objects use authenticated encryption (AES-256-GCM, a fresh random 96-bit nonce per object and a path-specific authenticated label). The code is a random 32-byte key in unpadded base64url format. It never belongs in the source tree, a URL, logs, a public issue or a Vite environment variable. The browser decrypts the catalog and requested files locally. Bookmarks are encrypted separately. The archive menu provides a lock action.

Anyone holding the code can read the entire edition, including private notes. The private research toggle is only a display preference. Use a separate, redacted edition for wider distribution. Treat changes to the public loader as sensitive, since an altered page could collect codes. Changing the current code cannot revoke access to past copies or Git history.

## Update from the private source

Run these commands from `fpl-dashboard` using Node 22 or newer. Keep the original project and the code file outside the checkout. The code file contains only the access code.

```sh
node scripts/pack-family.mjs /absolute/path/to/source/dist /absolute/path/to/code-file
npm run build
node scripts/check-family.mjs /absolute/path/to/code-file
```

The packer keeps unchanged encrypted assets and verifies decrypted bytes against the private original. Commit the updated encrypted parts, file manifest and encrypted catalog together. A wrong code will stop an update. To rekey a release, keep a backup, remove only the generated catalog, then repack from the original with a newly generated random key. Never use an ordinary password as the key.

Before merging, check the locked entrance, a direct link to a profile, newspaper scans and lock action on the preview. Check the dashboard and college football routes as well. An ordinary deployment can verify the public files without any keys using `node scripts/check-family.mjs`.
