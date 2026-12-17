# OpenChamber Roblox 2.10.2 review

This work continues the personal desktop from `9c2f6ce0e5b17bd8114fa4015dd87a948ef72275` in Hjgyhfyh/openchamber. The reviewer should start with the existing chat, composer, sidebar, settings and right panel. The upstream desktop, the public SDK and adjacent OpenCode checkout are unchanged by this stage.

A Linux host built an unsigned Windows x64 NSIS installer. The app ran in Electron on Linux. External acceptance remains open for the owner's Roblox bridge, Go account, TypeSafe account, full Executor RAG data and Windows installation. No public release, update signing or owner account operation took place.

## Scope and evidence

Use `U` for `packages/ui/src/personal`, `W` for `packages/web/server/personal` and `E` for `packages/electron/personal`. All desktop actions cross the original preload and top-frame IPC boundary. The original Profile SQLite table owns event order. There is one working loop. The personal renderer uses OpenChamber's MainLayout. The app's extension registry has no suitable panel. SDK selection lacks timing, session export can be truncated and host.generate has no model selector. A private action was needed to bind an explanation to the selected DeepSeek.

| Requirement | Where to inspect | How to check |
| --- | --- | --- |
| P1.1 MCP work area | U/useMcpWorkspace.tsx, W/bridge.mjs and engine.mjs | E/runtime.cases.mjs negotiates Streamable HTTP, selects an approved client, validates signatures and rejects a changed target. E/intelligence-smoke.mjs uses the real client against a controlled server. |
| P1.2 One connections dialog | U/Settings.tsx, E/main.mjs, W/runtime.mjs | Cold start E/ui-smoke.mjs. Go, Zen, OpenAI API, OpenRouter, JEV, MCP profile and reference setup share settings. A fixture covers secret replacement. Windows vault acceptance is open. |
| P1.3 Separate conversation | U/context.ts, Panels.tsx and useMcpWorkspace.tsx | Inspect the first chat preview, switch account or model, add one selected summary and detach it. No worker tool is present. P1 media limitations are listed in PROGRESS.md. |
| P1.4 Executor commentary | W/engine.mjs and runtime.mjs | Only visible model text produces assistant messages. The mock streams a wait comment with each tool call. Neither a service status nor an explanation is inserted as executor commentary. |
| P1.5 One worker | E/main.mjs, W/engine.mjs | The single-instance lock and working loop guard coexist with independent cancellation of a selected explanation. The runtime suite rejects competing work. |
| P1.5.1 Request inspector | U/Panels.tsx, W/engine.mjs | Inspect the full first body, schemas, origins, subsequent attempts and receipts. Check the preview against the test receiver. This boundary cannot see provider-side additions. |
| P1.5.2 and P2.1.1 Prompts and meters | U/Settings.tsx, W/explanation.mjs, filter.mjs, knowledge.mjs and meter.mjs | Check the version identifier, work comment rule, opt-in chat prompt, independent explanation and merge instructions, classifier task and local card templates. The queue test compares actual system messages to the preview. Plain reference retrieval and memory insertion have no generation step. |
| P1.6 Costs and quotas | U/Panels.tsx, W/meter.mjs and storage.mjs | Check the per-attempt ledger, duplicate billing guard, account changes, a rate-limited quota refresh and the header. Simulated JEV charges total USD 0.000004 in the Electron run. Go quota reads 42% in that fixture. |
| P1.7 Windows updates | E/update.mjs, sign.mjs, update.test.mjs and windows-ab.mjs | See RELEASE.md. P2 retains the application identity, profile and fork-only channel. A local unsigned build has no pinned release key and cannot auto-update. |
| P2.1 Live selection | U/Trace.tsx and AnalysisPanel.tsx, W/explanation.mjs | Select a run, a pair, individual messages or inclusive time or sequence bounds. Drag, zoom and use the time sliders. Selection holds IDs. The 10,000-event test checks isolation during streaming. It exercises storage and the adapter, with no claim about renderer frame rate. |
| P2.2, P2.2.1 and P2.2.2 Filtering | U/Filters.tsx and Trace.tsx, W/filter.mjs and engine.mjs | Check display folding separately from context modes. The eight-row fixture in EVENTS.md preserves protected content, records two local repeats and restores the optional wait. The deliberate classifier errors cause zero protected losses. Priorities are editable attention scores. |
| P2.3 Memory | U/Project.tsx, W/project.mjs | Reopen a P1-shaped database. Reconfirm project identity, compare a decision with an unsuccessful attempt, change version and client, test a sensitive session, delete a record during review. A stale record or project card blocks dispatch. |
| P2.4 References | U/KnowledgePanel.tsx, W/knowledge.mjs, indexDetails.mjs and weights.mjs | Source recovery, profile fallback, trace, cancellation, failure isolation, WAL backup, snapshot import, export, rollback and the card queue have separate checks below. |
| P2.5 Coverage | U/Project.tsx, W/bridge.mjs and project.mjs | Use the example in EVENTS.md. Only a confirmed executed access counts. A duplicated child produces one green leaf. The parent stays gray. The Electron test compares the computed theme colors for the touched leaf, its untouched sibling and the parent. A different run or game clears live coverage. |
| P2.6 Answer diagnostics | U/Why.tsx and AnalysisPanel.tsx | Open the last worker answer, follow its attempts and results, replay with an explicitly chosen reference, then explain a single partial call without additions. The bridge counter stays at three. |
| P2.7 Integration | E/intelligence-smoke.mjs, profile-smoke.mjs, ui-smoke.mjs and runtime.cases.mjs | Run the checks and walkthrough below. The package and profile checks are independent of live-service acceptance. |

## Reproduce the desktop checks

Use the repository root, Node 24, Bun 1.4.5 and the pinned Electron 45.6.1 runtime. The commands below are for review on a Linux host. The installed app has GUI controls for daily use.

```sh
bun install --frozen-lockfile
bun run --cwd packages/electron ensure:electron
PERSONAL_VERSION=2.10.2 bun run build:personal
bun run test:personal
bun run --cwd packages/electron test:updater
bun run check:changed
bun run verify -- --changed
e=packages/electron/node_modules/electron/dist/electron
p=packages/electron/personal
PATH="" "$e" --ozone-platform=headless --disable-gpu "$p/ui-smoke.mjs"
PATH="" "$e" --ozone-platform=headless --disable-gpu "$p/intelligence-smoke.mjs"
```

The regular web scenario selector picked zero of 570 scenarios for these desktop files. Use the actual Electron runs as UI evidence. The checks passed on the headless runtime, including an empty executable search path. The updater suite passed 47 cases with one platform skip. The full personal suite passed 19 cases including three optional data-dependent tests. Without fixtures those cases are skipped.

For the full local fixture, set `PERSONAL_RAG_FIXTURE` to an isolated, trusted Executor RAG 0.1.0 installation with its Python environment, source, configuration, cached Luau documents and test database. Use the Luau site and RFC source definitions to build the fixture with 25 and 91 documents. The incremental test expects 25 unchanged site files and an unavailable Potassium source. Use `PERSONAL_RAG_SNAPSHOT` for the separate 731-document public database. These are review inputs. Never point a test at a live user profile. With the fixture service running on the configured loopback address, rerun `bun run test:personal` and `"$e" --ozone-platform=headless --disable-gpu "$p/intelligence-smoke.mjs"`. Set `PERSONAL_SHOTS` to an existing empty directory to save the four synthetic screenshots.

## Walk through the first work session

1. Start the isolated Electron test. The test uses a mock provider and JEV endpoint, the real OpenCode request loop, a real HTTP connection to a synthetic Roblox MCP server and, when selected, the real Executor RAG plugin endpoint. No owner key is needed.
2. Select the Studio profile, client A and a listed DeepSeek fixture. Enable first-message review, per-session context review, visual folding and automatic reference retrieval. The first preview makes no provider or JEV request. Edit the input and reopen it. The obsolete reference disappears. The new preview contains exactly one reference.
3. Confirm the preview. The first received JSON body must match. Wait for the worker comment and tool result. At each context pause check that the next provider request has not started. Restore the offered wait and continue. Compare the third pause with `review.png`. The fourth received body must contain all three tool replies and all three restored comments, with no repeated invocation.
4. Open the map and expand the root. Compare with `map.png`. Two observed accesses to the same child count once. Inspect the final worker response menu as in `why.png`. Replay with a reference. Inspect the single-result explanation as in `analysis.png`. It must identify the incomplete pair, exclude the task and private rule, and leave the working history alone.
5. Transfer the summary to a clean conversation. Preview two turns and zero tools. Select an explanation again through the context picker, forget its source session, then return to the conversation. The next preview must omit both temporary attachments. Start another explanation, change panels and return. Cancellation must still work.
6. In the runtime suite inspect the deliberate eight-row classification fault, unchanged view-mode request, no-key path, pending memory deletion, account isolation, stale schemas and interrupted-run handling. See [event contracts and the sanitized comparison](EVENTS.md). The working trace, optional memory and local reference database have different retention rules.

## Profile and Windows regression

Extract the six files from the trusted P1 app.asar into an isolated folder. Use the old installer whose SHA-256 appears in PROGRESS.md. The test runs the previous main process first and opens the same temporary profile with the new main process.

```sh
export PERSONAL_BASELINE=/absolute/path/to/extracted-p1
export PERSONAL_TEST_ROOT="$(mktemp -d)"
PATH="" "$e" --ozone-platform=headless --disable-gpu "$p/profile-smoke.mjs" --seed
PATH="" "$e" --ozone-platform=headless --disable-gpu "$p/profile-smoke.mjs"
node packages/electron/personal/package.mjs --win
cd packages/electron/personal/build/release
node ../../../scripts/verify-update-manifest.mjs latest.yml 2.10.2 OpenChamber-Roblox-2.10.2-x64.exe
```

The old conversation, reply, unsent draft, cost record and user prompt survived. The new app issued no inference request on reopen. The account was supplied by the fixture again because the Linux test has no Windows vault. The previous and new builds use the same storage schema.

The Linux cross-build used electron-builder, NSIS, Wine64 for resources and electron-builder's uninstaller reader. The outer NSIS launcher is PE32. The installed Electron application is PE32+ x86-64. The manifest verifier checked the installer bytes. The embedded archive was extracted and compared against win-unpacked. The six ASAR files matched the built app. No owner credentials, fixture servers, private RAG source, model weights, user conversations or reference database are shipped in the installer.

Use the Windows workflow in [RELEASE.md](RELEASE.md) for native A/B testing with test data, DPAPI, rollback, notifications, sleep and the signed update path. Check those on an authorized Windows runner before a production release.

## Executor RAG inventory and fresh measurements

The integration uses Executor RAG 0.1.0, SQLite schema 1, the existing service and the original Python CLI from a trusted local installation. PROGRESS.md records the baseline inventory. No private code was added to the fork. The owner database, raw cache, previously enriched cards, model weights and live model endpoints were unavailable. The older STATUS.md numbers cannot be used to establish the current totals.

The isolated expanded test index `v20261217-111326-cd5d` used the original loader types. On blocked discovery endpoints the fixture pointed the same loaders at verified public files via local_glob. Roblox YAML was obtained from the official classes and datatypes directories and checked against the GitHub tree. Six OpenCode pages were obtained from its official documentation tree. The Luau site and RFC files were from the official project archives. The benchmark includes these local sources. The downloadable snapshot is a separate, smaller database with public HTTPS source links.

| Expanded test source | Documents | API entities | Chunks | Primary claims | Enriched cards |
| --- | ---: | ---: | ---: | ---: | ---: |
| Roblox Creator Docs YAML | 698 | 6,059 | 6,293 | 47,218 | 0 |
| Luau site | 25 | 0 | 419 | 0 | 0 |
| Luau RFCs | 91 | 1 | 899 | 1 | 0 |
| Luau repository | 2 | 0 | 13 | 0 | 0 |
| OpenCode | 6 | 0 | 137 | 0 | 0 |
| Potassium, separate Roblox HTML and datatype feeds, separate Luau web feed | 0 | 0 | 0 | 0 | 0 |
| **Total** | **822** | **6,060** | **7,761** | **47,219** | **0** |

The audit matched 698/698, 25/25, 91/91, 2/2 and 6/6 discovered documents. It counted one duplicate entity and zero duplicate documents. The alternate Roblox datatype discovery reported 15 missing URLs. A source with failed discovery has an unknown total. The database contained 33,710 relations, 212 examples, no vector rows and no card records. Primary entities cannot recover the 353 enriched cards reported in the earlier status file.

Use an isolated copy with `EXECUTOR_RAG_HOME` set to its root, `PYTHONPATH` set to its src folder and `EXECUTOR_RAG_OPENCODE_BINARY` pointing to OpenCode 2.5.1. Run the following inside that copy using its Python environment. Keep real credentials out of the test environment.

```sh
python -m unittest discover -s tests -v
python -m executor_rag.cli audit
python tests/integration_opencode.py
python -m executor_rag.cli benchmark --json
python "$OPENCHAMBER_ROOT/packages/electron/personal/rag-check.py" --core
python "$OPENCHAMBER_ROOT/packages/electron/personal/rag-check.py"
```

The native suite passed 16 of 18 cases. `test_exact_getgc` and `test_enrich_dry_run` need material absent from the partial index. The official Potassium endpoint returned a proxy denial. The native OpenCode integration launched its mock provider but failed the expected reference injection for that missing API. The Electron plugin-context test on Luau passed independently. These failures remain open until the required data is available.

The full benchmark ran all 120 questions with every native configuration. Its exact + BM25 Recall@5 was 0.0463, MRR@10 was 0.0389 and mean positive latency was 49 ms. Negative injection was 5/12. The names of dense and hybrid configurations in the benchmark output do not establish that the models ran. Only CPU fast was available. Both deeper choices explicitly fall back to fast without compatible vectors and healthy model services.

The two measurements below used the native fast search and context formatter, cache bypassed. The added questions include Russian phrasing, precise symbols, a nonexistent version and unrelated questions. Core positives use the native relevance function. Document positives require the expected title in the top five. A false injection means the formatter returned reference text on a negative query. It does not measure a generated answer.

| Set | Positive / negative | Recall@5 | MRR@5 | False injection | p50 / p95 | Mean context tokens | CPU / wall seconds |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- |
| Native 120 | 108 / 12 | 4.63% | 0.0389 | 41.67% | 96.38 / 243.17 ms | 421.87 | 6.54 / 12.81 |
| Document 24 | 20 / 4 | 10% | 0.0292 | 25% | 50.17 / 64.73 ms | 715.21 | 1.02 / 1.19 |

Timing is specific to this shared Linux host. The poor scores warrant checking each inserted source. The earlier smaller Luau-only test yielded 25% Recall@5 on the document questions. The expanded index reduced it to 10%.

## Restore the portable snapshot

Unpack the separate public reference archive. In Connections open Executor RAG. Select a trusted local Executor RAG installation with its Python environment, then select the extracted database and restore the copy. A running service can also be detected without selecting a folder. The trusted local installation is required to manage a copied database. The GUI operates the private engine and reads its configured model paths. No private engine, weights or proprietary account setup is included in the archive.

The portable index `v20261217-111954-fbe9` has 731 documents, 6,059 API entities and 6,862 chunks. It contains Roblox YAML, the Luau site and repository, and six OpenCode pages. The 91 RFCs were used only for the expanded test. The snapshot contains no card rows, vectors, conversation logs or trace history. The SQLite backup passed integrity validation and was restored by the desktop adapter. Search for `TweenService:Create` and expand the source evidence. Select maximum without local weights to check the visible fast fallback. Export a copy before testing updates and confirm that rollback restores the old version.

## Review findings and limits

A second review found stale memory across a pending context approval, loss of a confirmed client after restart, stale automatic reference attachments, abandoned temporary databases, lost cancellation controls and forgotten explanations surviving in another draft. Regression checks now cover all six paths. The queue fixture also reproduced a fourth inference caused by changing version between verification and synthesis. The new staged version stays fixed for the three operations. A synthetic loopback model confirmed the order, matching templates and absence of tools and authorization headers. Its responses do not validate real model quality.

- A real owner session still needs a compatible structured response, approved read tool, connected client and the selected Go model. The adapter does not invent telemetry or trigger extra reads. Its support for server-specific selectors is limited to the P1 binding contract.
- Verification, RAG enrichment and summary citations are limited by the actual server and model outputs. Long explanations use bounded segments and a final merge, with at most nine calls. Above the limit the user must narrow the selection. Missing local data stays unavailable. Dollar estimates remain unknown where the account supplies no tariff.
- Session memory privacy prevents additional project records. Normal chat history, explicit notes and saved drafts retain their P1 behavior. Raw snapshots are volatile. A prior transmission cannot be recalled.
- The GUI reads local templates and uses the existing versioned enrichment cache with up to 20 queued candidates at a time. Pauses take effect at source boundaries. The host can cancel an active job. Live GGUF downloads, embeddings, reranking and real generative enrichment were not exercised.
- GitHub document import accepts individual public HTTPS Markdown, MDX and text files. Recovery from raw cache without a database lacks original attribution and enhanced history. Use the owner's compatible database first. No remote paid enrichment or global OpenCode configuration change is made.
- A complete owner-side run must repeat the walkthrough with verified live services and compare actual bills, quotas, model commentary and client identity. Preserve only redacted evidence.
