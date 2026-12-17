# OpenChamber Roblox for Windows x64

## Distribution boundary

This variant uses app ID `io.github.hjgyhfyh.openchamber.roblox`, executable and shortcut `OpenChamber Roblox`, user data under `%APPDATA%\OpenChamber Roblox`, and its own updater cache. It is installed per user. Do not select the original application's installation directory. The regular OpenChamber builds, identifiers, upstream source and release workflows are unchanged.

The only update metadata URL is `https://github.com/Hjgyhfyh/openchamber/releases/latest/download/personal.json`. The client accepts stable versions and derives the installer path from the verified version and repository. No Canary channel, upstream mirror, npm package or source merge is involved. Keep the latest public stable release in this repository a personal release with the signed manifest. Private assets and a different release marked latest will break discovery. This app does not request GitHub credentials.

## One-time owner setup

1. Review the changes, put the workflow and sources on the trusted main branch of the fork and enable GitHub Actions. Restrict changes to main, workflow files and signing secrets to trusted maintainers. The workflow accepts manual runs from this repository's main branch.
2. On an owner-controlled device generate an Ed25519 key pair once. An example with OpenSSL follows. Keep the private key outside this checkout and out of chat and build logs. Back up the key pair securely. A new signing key cannot silently replace the key pinned by installed clients.

   ```sh
   openssl genpkey -algorithm Ed25519 -out personal-private.pem
   openssl pkey -in personal-private.pem -pubout -out personal-public.pem
   ```

3. In GitHub **Settings → Secrets and variables → Actions**, add the complete SPKI public PEM as a repository **variable** named `PERSONAL_PUBLIC_KEY`. Add the complete private PKCS#8 PEM as a repository **secret** named `PERSONAL_PRIVATE_KEY`. Include the PEM delimiters and real line breaks. Only the signing step receives the secret. No signing material is checked in.
4. Allow the trusted workflow to use the repository token for draft releases. No external publishing credentials are needed. Run **Actions → OpenChamber Roblox • Windows x64 → Run workflow** on main. Choose a stable three-component version and **artifacts** for a packaging test. Download the run's artifact. This mode does not produce a signed update manifest. An installer built without the public key has updates disabled. It needs one manual replacement with a trusted build to join the stable channel.
5. Run **install-test** on the fresh Windows runner. This uses synthetic versions 1.0.0 and 1.0.1, a loopback feed and an ephemeral key pair confined to that test. It builds both installers, installs A silently, verifies discovery and one download of B, requests installation on exit and checks that B relaunched with a saved preference and history. It fails on timeout, loss of data or a second download. These test builds are never release artifacts. Inspect the runner's installed A/B success line. Desktop coexistence, native credential persistence and system notifications still merit a manual Windows check.

## First install and each stable update

1. Use **Run workflow → signed-draft** on main with a fresh stable SemVer, higher than the installed release. Example version 2.10.2 uses tag `roblox-v2.10.2`. The version field sets the packaged application version independently of the upstream baseline. Personal tags do not match the existing `v*` workflow.
2. Review the tests and generated GitHub draft. Check the target commit and four matching assets. For the example these are `OpenChamber-Roblox-2.10.2-x64.exe`, its `.blockmap`, `latest.yml` and `personal.json`. The workflow runs Node 24, Bun 1.4.5, the lockfile install, personal and updater tests, the bundled OpenCode AI build and electron-builder native rebuild. The NSIS manifest verifier hashes the actual bytes before signing. Missing or mismatched keys stop staging.
3. With separate owner authorization, publish the reviewed stable draft and mark it latest. The workflow never publishes a release. No public release was requested or performed here.
4. For the first installation, obtain the installer through a trusted channel and independently verify the signed manifest and file. With the reviewed source and the pinned public key available, the following Node command verifies the envelope and the exact local bytes. Run it at the repo root, with the downloaded files in the current directory and `PERSONAL_PUBLIC_KEY` set to the trusted public PEM.

   ```sh
   node --input-type=module -e "import {authenticate} from './packages/electron/personal/update.mjs'; import {readFileSync} from 'node:fs'; import {createHash} from 'node:crypto'; const m=authenticate(JSON.parse(readFileSync('personal.json')),process.env.PERSONAL_PUBLIC_KEY); const b=readFileSync(m.name); if(b.length!==m.size || createHash('sha512').update(b).digest('hex')!==m.sha512) throw Error('Mismatch'); console.log(m.name)"
   ```

5. Open the verified installer once. No Git, checkout or terminal is required for daily use. The signature authenticates update metadata. Windows Authenticode and SmartScreen reputation are separate. No Authenticode certificate was supplied for the local test.
6. On startup, resume and every four hours, supported builds check for updates. The app validates the Ed25519 signature, repository, app identity, version, architecture, filename, length and SHA-512. It reuses verified cache entries and checks the file again before installation. The app offers a restart or installation at next exit. Finish active work, save edits in open dialogs and keep original attachment files before restarting. Only text drafts persist. A failed download can be retried from settings. If an installer fails after the application has quit, reopen the installed version and check again. Automatic recovery from an external NSIS failure has not been demonstrated.

## Backups and rollback

Close both apps before copying data. Back up the entire personal profile directory privately, including browser storage and SQLite. The user-selected OpenCode 2.5.1 database is opened read-only. Before importing it, the app makes a separate `before-import-*.sqlite` backup of the personal database. Import creates read-only text archives. To restore the database, close the personal app and move its current SQLite files together, including any WAL and SHM sidecars, to a safe location before putting a backup at `personal.sqlite`. Vault entries can require the same OS user. For a full rollback restore the matching complete profile backup. Prefer an owner-signed forward fix. The updater refuses downgrades. The original OpenChamber profile is independent.

## Evidence boundary

The local cross-build used electron-builder and NSIS on Linux. A temporary Wine64 helper used the x64 resource editor from electron-builder's tool bundle and its NSIS UninstallerReader to extract the uninstaller. These host adaptations are outside the repository. No generated manifest was hand-edited. The Windows job uses native packaging. The cross-build proves artifact creation and byte verification. The local updater tests also exercised altered bytes, wrong keys, metadata tampering, an older version, cache reuse, an offline restart and an altered cache. A real Windows installation, a live signed feed and the Windows A/B workflow remain unverified. The stock upstream updater fixture targets Linux AppImage and cannot validate this NSIS path.
