# Personal desktop progress

OpenChamber baseline 2.10.1 on main, Node 24, Bun 1.4.5, Electron 45.6.1, OpenCode 2.5.1. The source changes target the Hjgyhfyh/openchamber fork. The local test installer is unsigned. No public release was created.

## Runtimes and ownership

The Roblox distribution uses OpenChamber's main layout, sidebar, chat column and composer. The regular desktop attaches the developer tools, terminal lifecycle and workspace pages at the window boundary. The Roblox build supplies the approved HTTP tools and private sessions at that boundary, without the development runtime. It uses the OpenCode AI loop and MCP client resolved from the checkout's pinned server dependencies. The regular client continues to use the full server.

| Surface | Changed modules | How to check |
| --- | --- | --- |
| Desktop | `packages/electron/personal/` main, preload, packaging, update, signing and runner tests | Electron cold launch, IPC restrictions, Windows install and restart |
| Chat UI | `packages/ui/src/components/{layout,session,chat}`, `packages/ui/src/personal/` and `packages/ui/src/lib/i18n/personal-ru.ts` | Wizard, settings, working chat, independent conversation, request inspector, notes, tasks, RAG and cost tabs |
| Coordinator | `packages/web/server/personal/` runtime, bridge, engine, boundaries, archive, knowledge, storage and meter | Node tests, HTTP protocol fixture and local RAG smoke |
| Workspace | Root Bun scripts, Knip entries, documentation exceptions in .gitignore and `.github/workflows/personal-windows.yml` | Changed-file gate and manual workflow validation |
| Shared presentation | Web and regular desktop share the same MainLayout, reusable chat, sidebar, panel, prompt editor and settings components with this build | They keep their usual controllers and do not load the Roblox entry. No native mobile, device or VS Code acceptance run was performed. |

## P1 checklist

A check denotes local implementation and verification of the stated part. External acceptance remains open where indicated.

- [x] P1.1 • The desktop launches without a repo, Git or a managed OpenCode daemon. The real SDK negotiated a loopback HTTP bridge, listed two tools and executed one approved read. Desktop supports Streamable HTTP and legacy SSE, with anonymous or bearer authentication. HTTP is limited to loopback. For remote use supply HTTPS. The app binds known string target enums or asks the user to confirm a dedicated endpoint. It never silently picks a different target. Schema changes invalidate the connection and need a new check. This cannot infer arbitrary client discovery methods or verify that a dedicated endpoint still points at the same device.
- [ ] P1.1 live • Provide the authorized Go account, reachable owner MCP endpoint, its accepted auth and a connected test client. Confirm a sanctioned read, the client's independent project name and the model's answer. The controlled result below is not live acceptance. Actual Roblox server support for selection, transport and tool schemas is unknown.
- [x] P1.2 • One onboarding dialog, selection of enabled remote addresses from a user-chosen OpenCode JSON or JSONC file, settings, key replacement, Go, Zen, OpenAI API, OpenRouter and TypeSafe JEV. The provider model picker reads API catalogs and does not fall back to a paid model. Go working models filter to DeepSeek. Linux reported no usable protected vault, so the session-only warning was tested. A test vault covered encryption round-trip and failed replacements. Windows DPAPI persistence and account-specific catalogs remain unverified. A consumer ChatGPT subscription, Console OAuth, MCP OAuth, automatic credential import and remote RAG enrichment are not integrated.
- [x] P1.3 • Separate conversation with no tools. The controlled first preview held just its one user message. History selection is scoped to the current account, provider, model and session. The user can add earlier entries, notes, memory or RAG for one request and drop them. Changing recipients clears optional context. Text drafts and ordinary history survive restart. Attachments are memory-only. Text and inline images are supported when compatible. Audio and video have local preview, video supports explicit frame selection. There is no automatic transcription or remote media conversion.
- [x] P1.4 • Recorded real engine deltas and technical events separately. An explicit explanation sends only the selected text with the explanation prompt and no tools. No scheduled explanation or fallback author. The controlled provider emitted a comment. Whether live DeepSeek produces intermediate comments is unverified. See [events](EVENTS.md).
- [x] P1.4 local RAG • Read the private Executor RAG source, configuration, service and plugin contracts. No owner database, raw sources, snapshots, extended cards or model weights were supplied. The actual private Python implementation built a new isolated one-document Markdown test index without embeddings. The fast CLI and the actual loopback service returned two results and a 599-character context. A separate SQLite backup restored the same version, one document, zero extended cards and the same search count. No model server was used. Full external documentation ingestion and the owner's index remain unverified. No private implementation or test index is bundled.
- [x] P1.5 • Main-process single-instance lock and a separate engine worker gate. Concurrent worker, changed target, stale confirmation and removed tool tests passed. A preview is intercepted at the adapter before network dispatch. The first request matched it and the exact synthetic system text appeared once on both attempts. Sources, roles, schemas, whole body, search and differences are visible. An optional history item, selected source or attachment can be removed and the request preview rebuilt before confirmation. The diagnostics tab has a separate copy action that omits conversation text, file names and attachments. Bodies and raw results stay in memory. There is no long-term snapshot retention option, automatic summary provenance, or persistent attachment draft. The inspector cannot see provider-side additions.
- [x] P1.6 • Go API-key meters use the Quotas window format and shared progress indicator. They retain stale state across 429s and refresh on events, focus and resume. The costs panel supports filtering by profile, model, session, date and operation identifiers. For plain OpenRouter text requests with supported catalog rates, a separate estimate is possible. There is no conversion of subscription quotas to dollars. A deterministic test changed 20% to 40% then preserved it on a rate limit. The Electron fixture showed the reported five-hour, week and month values. JEV is opt-in per request. A simulated charge of USD 0.000002 updated the local ledger. Tests cover a malformed answer with usage, duplicate events, estimate replacement, paid retries, account isolation and restart. Missing charges and balances are unknown. No documented account-wide JEV balance, price table or full history was verified. The optional usage field was exercised on a fixture only. Key rotation can change the local accounting scope. There is no automatic payment policy engine.
- [x] P1.7 packaging • Separate per-user Windows x64 NSIS identity, fork-only update feed, integrity checks, pinned Ed25519 verification, staged downloads, offline cache and an Actions draft-only workflow. Local unsigned packages have no update trust anchor and cannot update themselves.
- [ ] P1.7 Windows • Run the native A/B exercise and configure the owner's long-lived signing keys before a production draft. Verify actual Windows installation, restart, preserved history, DPAPI, co-installation, notifications, sleep and rollback. See [release guide](RELEASE.md).

## Repeat the local checks

1. Install the pinned workspace dependencies with `bun install --frozen-lockfile`. Use `bun run --cwd packages/electron ensure:electron` if Electron's local runtime was skipped. Run `bun run test:personal` (13 tests passed) and `bun run --cwd packages/electron test:updater`. The latter passed 47 tests, with one platform skip. The stock `updater:e2e:fixture` stages Linux AppImages. Its staging and feed tests do not exercise NSIS.
2. Run `bun run build:personal` or `bun run dev:personal`. For a packaging test on Windows use `node packages/electron/personal/package.mjs --win`. Run the repository's `verify:update-manifest` on latest.yml and the exact installer. Check the generated app-update.yml owner and repository.
3. Run `bun run check:changed`. The local gate passed, including type-check, localization parity, lint, Knip, the ratchet and file sizes. The ordinary desktop and web client passed nine focused baseline scenarios and 14 after the layout change. The latter exercised chat.draft, composer.send, sync.search, workspace.sidebar, workspace.panel and workspace.settings. Focused UI suites passed 33 tests of settings, usage and the panel rail. In packages/web, Vitest passed 103 tests across server/opencode-proxy.test.js, server/lib/quota/providers/opencode-go.test.js and server/lib/routing/jev.test.js. Use the project's Vitest runner for those files.
4. Reproduce the local RAG checks with a trusted Executor RAG installation including its own Python environment. Open the RAG panel, select the installation, approve it and choose a temporary folder with a Markdown sample. Search in fast mode. Select the new database as a backup, restore to a fresh directory, repeat the query and compare version and result count. The trust dialog authorizes executing that installation's Python code. A running service on loopback can also be detected. The app never sends credentials to that service.

5. After building, run `bun run --cwd packages/electron test:personal:ui` from the repository root. On headless Linux run `packages/electron/node_modules/.bin/electron --ozone-platform=headless --disable-gpu packages/electron/personal/ui-smoke.mjs` instead. This launches the built app with a temporary profile. It checks the original title bar, session search, rail, context panel and CodeMirror composer. Enter in model search must not submit the form. Dropping and detaching a text file must leave the original draft as the only turn of the first preview.
6. Run `bun run verify -- --changed` to exercise the shared UI scenario selection. The private desktop runtime has dedicated Electron and protocol tests. It has no matching scenario in the standard web client.

## Standard UI coverage

All 211 scenarios selected from the 570 in the changed-file map passed across three runs. Of the 14 focused checks, 13 matched this selection and the extra session search case also passed. The first extended run was interrupted after 31 additional passes. After two cold starts exceeded the browser readiness timeout, the stand reused the project's source-hashed React compiler cache. All 167 remaining scenarios passed with the original timeouts and assertions. This is aggregate Linux coverage across runs. The Windows installation test remains outstanding.

The web scenario map reports the following files with no mapped scenario. See the dedicated tests above.

```text
  packages/electron/package.json
  packages/ui/src/components/layout/TitlebarLeftControls.tsx
  packages/ui/src/components/layout/WindowLayout.tsx
  packages/ui/src/components/views/SettingsWindow.tsx
  packages/ui/src/lib/quota/utils.ts
  packages/electron/personal/ab-probe.mjs
  packages/electron/personal/build.mjs
  packages/electron/personal/index.html
  packages/electron/personal/main.mjs
  packages/electron/personal/package.mjs
  packages/electron/personal/preload.cjs
  packages/electron/personal/renderer.mjs
  packages/electron/personal/run.mjs
  packages/electron/personal/runtime.cases.mjs
  packages/electron/personal/sign.mjs
  packages/electron/personal/ui-smoke.mjs
  packages/electron/personal/update.mjs
  packages/electron/personal/windows-ab.mjs
  packages/ui/src/components/layout/TitlebarActions.tsx
  packages/ui/src/components/views/SettingsDialog.tsx
  packages/ui/src/lib/i18n/personal-ru.ts
  packages/ui/src/personal/Panels.tsx
  packages/ui/src/personal/Settings.tsx
  packages/ui/src/personal/appearance.ts
  packages/ui/src/personal/format.ts
  packages/ui/src/personal/layoutBindings.ts
  packages/ui/src/personal/renderer.css
  packages/ui/src/personal/renderer.tsx
  packages/ui/src/personal/types.ts
  packages/ui/src/personal/useMcpWorkspace.tsx
  packages/web/server/personal/archive.mjs
  packages/web/server/personal/boundary.mjs
  packages/web/server/personal/bridge.mjs
  packages/web/server/personal/engine.mjs
  packages/web/server/personal/knowledge.mjs
  packages/web/server/personal/meter.mjs
  packages/web/server/personal/runtime.mjs
  packages/web/server/personal/storage.mjs
```

## Observations

In Linux Electron, startup with an empty executable search path, first-run dismissal, full restart, persisted draft, offline preview and failed send worked. A narrow-window overlap was reproduced and corrected. The send button was hit-tested at 850×580 and at 1366×768 and 1920×1080 with scale factors 1 and 1.25. Standard UI images used browser zoom. Personal screenshots used Chromium device emulation in the desktop renderer. These are Linux observations. A second launch against the same application profile exited while the original instance stayed alive. Under controlled provider responses the renderer loaded 12 sessions and displayed a message of more than 97,000 characters. With a worker running, a second worker returned busy while an independent chat completed. A clipboard image produced an inline image preview with zero network calls. Escape dismissed the preview in reduced-motion mode. Turning a note into a task generated no requests. The Linux smoke covered a long message, not a sustained thousands-of-turn history. A Windows visual pass, extended keyboard and assistive-technology coverage remain open.

A controlled Electron session produced event `d8988760-9ba3-4548-b0b8-4fcd18352c5c`, run `9804751c-cfe2-41dc-b8db-f49bf844774d`, provider attempt `859fcd0a-cfa0-4f2a-a315-0d7511109d14`. The loopback MCP read `projectInfo` completed at 2026-12-16T17:06:27.160Z in 56 ms with status `ok`. The connected test server received target a and returned Studio A. The controlled provider saw that text in the second request. Repeating the selection conflict sent just the checked event with one tool-free request. A simulated credential was kept out of localStorage and an ordinary draft persisted. The RAG panel showed both hits from the local service. A one-shot reference appeared once in the preview. Disconnecting cleared the reference. In a separate conversation, selecting the MCP result put it in the preview. Removing it in the inspector left exactly the new user text. The request received by the simulated provider matched that revised preview, without tools, system prompt or work history. No live model or Roblox access is implied. Public catalog requests from this environment returned 403.

Review caught stale recipient context, credential replacement, raw storage and cost accounting issues. A second review reproduced an explanation selection error when both a text selection and checked events were present. The controls now pass their own selection independently. Changing MCP credentials requires new approvals and invalidates the old route. A missing credential cannot silently reconnect anonymously. Credential-like text drafts are memory-only. Raw explanation input is omitted from SQLite. A malformed JEV classification still records reported usage once.

A separate review of the window integration found that detaching a file could leave its text in CodeMirror, Enter in model search could submit the composer, and switching sessions could restore excluded history. All three reproductions now pass. The last check compared the received messages before and after a reload and session switch.

Copying a tool result into a conversation draft and clearing the source session previously left the copy in the request. Repeating the same sequence after the fix left only the new message. For a regression check, use a conversation with history off, pick a tool result from a working session, switch back to that session, forget its raw data and return to the conversation. Compare the body with the original input. Changing history during a live response can no longer shift the source selected for exclusion. The preview waits until the active turn finishes and validates each source before removing it.

Disconnecting Executor RAG invalidates unfinished operations. Selecting a different index blocks the previous service until the new selection is connected. A delayed service response and a second database were exercised with no search requests sent to the old service. A real fast search on the copied test database still produced the same two matches.

The packaged ASAR contains index.html, main.js, package.json, preload.cjs, renderer.css and renderer.js. The compiled files match the build output. No fixture server, A/B probe string or original updater feed was found in the regular payload. Shared OpenCode schema definitions and the upstream icon map still contain development-related names. They do not register handlers, navigation, provider tools, or an executable terminal.

## Artifact

Final installer verification passed for OpenChamber-Roblox-2.10.1-x64.exe (133228974 bytes, x64 payload). SHA-256 `64b511db8a84c3f47d94eee105648bdd61599ad31642a087e5c2642895ed9c9c`. The accompanying latest.yml contains the independently checked SHA-512. This unsigned artifact is for testing only.

## Next acceptance step

Use the trusted Windows runner exercise from the release guide, then a test client whose actual identity and project can be checked independently. In the first dialog enter the authorized Go API key and the existing MCP endpoint. Check the connection, inspect and approve one actual read tool, choose its client and a listed DeepSeek model. Open the first-message preview. Ask for the current project name and client, compare the emitted tool result with the actual client, then compare both provider attempts and the final answer. Record only sanitized identifiers and status. An HTTP success alone does not close this item.

## Stage 2

The P1 notes describe the earlier build. This section and [review](REVIEW.md) describe 2.10.2. JEV now has per-session opt-in and a global stop. The project memory and reference index have separate controls. External acceptance still requires the owner’s game, accounts and a Windows runner.

- Electron Roblox uses the existing MainLayout, panels, composer, settings, protected main process and one session journal. The regular desktop has no personal entry.
- Web has no personal IPC, data or provider route.
- VS Code has no personal IPC, data or provider route.
- Hosted mobile has no personal IPC, data or provider route.
- Capacitor has no personal IPC, data or provider route.

The extension registry is empty. SDK selection has text and a message ID. Session exports have optional, possibly truncated messages with createdAt. Neither has a timed MCP call chain. Host generation accepts prompt, system and maxOutputTokens, with no model selector. The existing private adapter can select a listed DeepSeek and observe each attempt. No guest gets shell, credentials or tools.

### Executor RAG inventory before integration

| Found in 0.1.0 | Existing connection | Baseline check | Gap |
| --- | --- | --- | --- |
| Python service and SQLite | Health, version, WAL backup | No active owner DB | Source totals, atomic rollback |
| Parsers and incremental update | Trusted Python environment | Luau site 25, RFCs 91 via official repositories | Other live sources unavailable |
| Retrieval profiles and context plugin | fast via HTTP or CLI | Local FTS index of 1,318 chunks | No local weights or active model servers |
| Dashboard and traces | Search results | Service API inspected | Expose trace and gate |
| Cards, claims and enrichment | Existing DB copy | No supplied enhanced cards | Preserve evidence, explicit queue only |
| SDK and session analysis | In-process adapter | 13 tests and Electron passed before edits | Ranges, protected context, project identity |

### P2 checklist

- [x] P2.1 Timeline and independent explanation · The built renderer uses the original panel. The adapter test selected a partial call across 10,000 events. The receiver got the selected marker only. Next check the context filter before provider dispatch.
- [x] P2.2 Context review and JEV · 15 focused tests pass. Local duplicate count 2. A deliberately wrong JEV batch had two false noise labels, zero protected omissions, zero missed optional items. The review restored one. View mode matched the receiver byte for byte after JSON parsing. Next verify project memory after restart.
- [x] P2.3 Project memory · SQLite round-trip kept decisions and failed attempts. Identity verification, version change, conflict, private mode, stale drafts and removal passed. Next connect reference profiles.
- [x] P2.4 Executor RAG · A real 0.1.0 copy passed restore, trace, CPU fallback, incremental update and failed source isolation. The first Luau-only index scored 0% Recall@5 on the native benchmark and 25% on a separate document test. The expanded copy has 822 documents, 6,060 entities and 7,761 chunks. Recall@5 reached 4.63% on the 108 positives from 120 native questions and 10% on the 20 positives from 24 document questions. A separate 731-document portable snapshot passed the import and evidence test. The native card queue made three calls per candidate against a local test endpoint. See REVIEW.md for missing private data, weights and service limitations. Next verify the answer menu.
- [x] P2.5 Object coverage · The same restart test exercised repeated child IDs, a removed object, unknown telemetry and a project switch. A real game has not been connected. Next check response links.
- [x] P2.6 Response diagnostics · The answer menu linked the original request, tool results and decisions. A replay included explicitly selected reference material. The next explanation included only one result. The bridge call count stayed at three. Next verify the packaged client.
- [x] P2.7 Integrated check and Windows package · 19 desktop tests passed, including three data-dependent checks. The updater suite passed 47 with one skip. Electron passed with and without the private service. P2 reopened a real P1 test profile without replay. The changed-file gate passed. The unsigned NSIS payload and manifest matched. See [REVIEW.md](REVIEW.md) for reproduction and the remaining Windows, owner-service and private-index acceptance steps.

### Stage 2 artifact

OpenChamber-Roblox-2.10.2-x64.exe contains 116,930,180 bytes. SHA-256 is cbce675cdc3e925e6971eb9ea7f92ad2bc3b784dba9ea0e78f707505607c2017. The optional public database is separate. Its uncompressed SHA-256 is fa319e023e038c5e852080c4f127fe7f5d9be4bd573294e631e56175f1c353bc. The app code, reference archive and test evidence contain no private Executor RAG source. No release was published.
