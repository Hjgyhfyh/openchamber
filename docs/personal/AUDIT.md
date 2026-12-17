# Personal Client Audit

## Scope and continuation point

This audit continues the supplied `03-OpenChamber-Review.txt` plan for the OpenChamber Roblox client. The active user requests are to make input fields in Connections visually distinct from surrounding copy and to support an HTTP MCP server that authenticates with OAuth without manual registration or a pasted Bearer token. The attachment is a review plan, not an instruction to claim unobserved acceptance.

This is a Linux x86_64 Cloud workspace, not a clean Windows installation. The checkout is `/workspace/openchamber`, branch `work`, based on `e42e547`. The recorded project baseline is OpenChamber 2.10.2, Node 24, Bun 1.4.5, Electron 45.6.1 and MCP client 2.4.0. No owner Go, JEV or Roblox credentials, private RAG data, or Windows runner are configured in this environment. No release or publication is authorized or performed.

### Surface applicability

| Surface | Applicability and behavior |
|---|---|
| Web | Regular web app does not expose the standalone Roblox Connections bridge or Electron OAuth browser handoff. No change expected. |
| Electron | Standalone OpenChamber Roblox client owns the MCP bridge and can open the system browser. OAuth callback and secret persistence are implemented behind main-process runtime wiring. |
| VS Code | Not the standalone Roblox binary; no OAuth MCP connection UI is added to the VS Code webview. |
| Hosted mobile | Not the standalone Roblox binary; native browser callback and vault behavior are out of scope. |
| Capacitor | Not the standalone Roblox binary; native browser callback and vault behavior are out of scope. |

## Evidence and status

Statuses are `Passed`, `Failed`, `Partial`, or `Not verified`. Existing project notes are historical evidence and are not represented as a fresh run in this audit. Evidence must not contain credentials, private prompts, or owner data.

| Requirement | Implementation | User action | Expected | Actual | Evidence | Status |
|---|---|---|---|---|---|---|
| Connections fields are visually separated | Added explicit labels for profile name, HTTP MCP address and sign-in mode, clearer spacing and input surfaces | Open Connections and inspect fields | Labels, spacing and input surfaces separate fields from explanatory text | Electron smoke confirmed all three labels and default OAuth mode; screenshot shows the updated dialog | [Screenshot](evidence/connections-oauth.png); `packages/electron/personal/ui-smoke.mjs` | Passed |
| HTTP MCP OAuth without manual registration or pasted Bearer | Added OAuth as the default for new profiles, SDK metadata discovery, public dynamic client registration, PKCE, a loopback callback and encrypted vault persistence/refresh; existing Bearer profiles remain supported | Enter the endpoint, choose OAuth and approve in the system browser | Sign in without registering an app manually or pasting a token; approved MCP tools become available | Local HTTP MCP fixture completed discovery, registration, PKCE, callback, tool listing, encrypted persistence/reopen and token refresh; browser cancellation, provider close during callback, issuer changes and secret redaction are covered. Real owner server/account not available here | `packages/electron/personal/oauth.cases.mjs`; `packages/web/server/personal/bridge.mjs`; owner integration not exercised | Partial |
| A0 clean profile, services, one worker, upgrade and excluded features | Added OAuth lifecycle while preserving old Bearer profiles and the existing standalone boundary | Run clean/migrated profiles and restart; check concurrency, upgrade and excluded features | One connections flow, one worker, safe secret handling and no excluded repository/IDE features | Fresh Linux personal fixtures passed lifecycle, auth, policy and worker checks. Native Windows upgrade and owner-service acceptance still need their host/data | `bun run test:personal`; `PROGRESS.md`; native Windows/owner run not available | Partial |
| A live DeepSeek Go → Roblox MCP → answer path | Local HTTP MCP/OAuth flow is covered; existing notes require the owner's endpoint, project/client and Go account | Connect a real authorized endpoint and compare the tool result with the answer | Correct selected client and fresh tool result reach the response | Local protocol fixture passed; no owner endpoint/account is configured here | `packages/electron/personal/runtime.cases.mjs`; live run remains open | Not verified |
| A1 first request and request inspector | Existing adapter and inspector tested with synthetic receiver/provider fixtures | Inspect and send a controlled first request | Preview matches recorded payload, IDs and schemas | Fresh tests passed preview, approved tool dispatch and response handling; provider-side additions cannot be observed by the adapter | `bun run test:personal`; live receiver still needed | Partial |
| A2 system prompts and outbound isolation | Existing prompt preview and outbound-boundary fixture coverage | Save a synthetic prompt and compare receiver payload | Exact saved prompt and selected sources only | Fresh tests passed synthetic system-message and outbound isolation checks; no owner prompt or live receiver was used | `bun run test:personal`; `PROGRESS.md` / `REVIEW.md` | Partial |
| B long session and selected-text explanation | Existing synthetic 10,000-event and selection coverage is exercised by the current personal suite; no real two-hour run | Run timed and real-duration sessions and compare event IDs | Correct authorship, cancellation and isolated selection | Fresh tests passed pinned selection, partial-call and 10k-event cases; no long real-time session was available | `bun run test:personal`; real-duration run remains open | Partial |
| C JEV comparison and current project tree | Existing JEV charge/validation and project-map fixture coverage | Compare live JEV and project state | Correct linked evidence and target | Fresh synthetic JEV, malformed-result and project-map tests passed; no owner account or live Roblox project available | `bun run test:personal`; live project check remains open | Partial |
| D memory, RAG and privacy | Existing local isolation and privacy checks; optional private RAG fixture tests are unavailable | Reopen the owner's data and check project boundaries | Correct restoration, isolation and no cross-project leakage | Fresh local memory/privacy tests passed; three private/optional RAG and source-data tests were skipped. No owner database was supplied or inspected | `bun run test:personal`; `REVIEW.md` documents remaining owner-data acceptance | Partial |
| E costs, speed and MCP error diagnosis | Meter, failed-provider and MCP bridge fixture coverage | Compare live provider meters and exercise server failures | Accurate live metrics; useful isolated errors; no hidden paid fallback | Fresh synthetic meter, rate-limit and failed-response tests passed; no live provider account or owner server was used | `bun run test:personal`; live meter/error comparisons remain open | Partial |
| F Windows installer and A/B auto-update | Existing release notes describe package/static verification; native A/B remains open | Install signed A, receive test B and restart | Correct signed fork-only update with preserved user data | Linux x86_64 only; no Windows runner or signing key | `docs/personal/RELEASE.md` and `PROGRESS.md` | Not verified |
| Cross-cutting release and acceptance | Added request-specific audit, local protocol/UI evidence and remaining acceptance limits | Review this audit and complete owner-side live and Windows checks | Separate fixture coverage from live acceptance and release readiness | Local tests/builds/UI smoke passed. No live owner services, private RAG data, Windows runner or signing key were available; no release/publish action taken | This audit and dated run log below | Partial |

## Setup evidence

- Installed the pinned Bun 1.4.5 package in temporary tooling using the configured npm registry and verified its version.
- Ran `bun install --frozen-lockfile`; workspace dependencies installed. Electron's postinstall download was completed separately with `XDG_CACHE_HOME` set to a writable temporary cache.
- Saved an onboarding configuration draft with a repeatable Bun/dependency/Electron setup script and web start instructions. The repository selection and restricted `package_managers` network preset were preserved. The draft is saved for review and has not been applied or published.
- This task also ran the app and OAuth fixture checks documented below; those checks establish local behavior, not owner-service acceptance.

## Detailed run log

### 2026-12-17 UTC

- `bun run test:personal` — passed: 22 tests total, 19 passed, 3 skipped, 0 failed. Includes local HTTP MCP OAuth discovery/registration, PKCE, browser callback, encrypted vault persistence/reopen, refresh, cancellation cleanup, credential redaction, issuer scoping and failed-browser/provider-close timer cleanup. The three skips require private RAG or optional source fixtures.
- `bun run --cwd packages/electron test:updater` — passed: 48 cases total, 47 passed, 1 platform-dependent case skipped, 0 failed.
- Electron headless UI smoke (`packages/electron/personal/ui-smoke.mjs`) — passed Connections field labels/default OAuth assertions and the desktop layout, model search, attachment removal and first conversation preview. Screenshot: `docs/personal/evidence/connections-oauth.png`.
- `bun run type-check` — passed across 6,728 files and 8 projects, including web server and Electron checks.
- `bun run lint` — passed across workspace packages; existing React hook lint warnings were reported.
- After the final OAuth lifecycle changes, `bun run --cwd packages/electron lint` and `bun run --cwd packages/web lint` — both passed.
- `bun run build:web` — passed. Build reported existing CSS `::highlight`, zod annotation, mixed-import and large-chunk warnings.
- `bun run build:personal` — passed. Build reported existing Base UI `use client`, CSS `::highlight` and large-chunk warnings.
- Independent code review caught OAuth issuer fallback and callback timer lifecycle edge cases; the implementation and regression tests were updated, and follow-up review found no remaining issue.
- Owner Roblox/Go/JEV service flows, private owner RAG data, Windows install/update, signing and A/B upgrade remain unverified; this Linux x86_64 environment has none of their required account data or native runner.
