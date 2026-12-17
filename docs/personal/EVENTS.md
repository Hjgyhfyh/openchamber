# Personal desktop events

The owner is `Runtime` in `packages/web/server/personal/runtime.mjs`. Its `Profile` persists ordinary history, identifiers and safe status data in one SQLite events table. The privileged process owns the database. The isolated renderer receives only the preload actions and events from its own top frame. This entry point exposes no web listener.

## Read and follow

Subscribe before loading a snapshot. Buffer new entries until the first read finishes, merge by event ID and sort by sequence. After a reload, read again and merge. The sequence is global, so a gap between consecutive events of one session can be another session. Entries with no sequence are live UI signals. Use the full text in `delta` as a replacement for the partial message of that run. Drop it when a message or the end arrives.

```js
const rows = new Map()
const remember = item => {
  if (item.session === session && item.seq) rows.set(item.id, item)
}
const unsubscribe = window.personal.listen(remember)
const reply = await window.personal.action('history', session)
if (reply.error) throw new Error(reply.error)
reply.value.forEach(remember)
const range = (after, through) => Array.from(rows.values())
  .filter(row => row.seq > after && row.seq <= through)
  .sort((a, b) => a.seq - b.seq)
```

Here `session` is a selected UUID from the state action. Call `unsubscribe()` when leaving the view. In main-process code `profile.list(session, after, through)` applies the same exclusive lower and inclusive upper bounds directly in SQLite. An interrupted run receives a terminal interruption record when the store opens. No interrupted action is replayed. A crash can lose in-flight deltas and uncommitted results.

## Link the evidence

- Join `session` to the state session record for profile and target. A target is a server-provided identifier or an explicitly confirmed single-client endpoint. A profile identifies a bridge. It does not establish a Roblox project ID.
- Group events by `run` and order by `seq`. Each saved entry has a unique `id` and a UTC epoch time in milliseconds. Use `mode` to separate work, conversation, manual explanation, classification and imported text.
- A `request` identifies an outgoing provider attempt at the adapter fetch boundary. Its `confirmed` flag is true when the first body matched a confirmed preview. A `receipt` with that attempt reports the HTTP response. Pending means delivery is unknown. A response alone does not establish successful model generation or a tool call.
- A `message` contains visible model text. The OpenCode stream is its only source. A `step` records technical completion or an explicit classifier result. No timer fabricates comments. `end` records run outcome. A successful response may contain no tool use.
- Match `tool` to `result` by run and call ID. Use the attempt to find the triggering request. A successful read has a named tool, a nonempty response and a duration. The next request contains the tool result when the provider loop continues. Inspect each attempt separately.
- Join usage by account and attempt. The costs table deduplicates operations and allows a later confirmation to replace an estimate. A key fingerprint identifies a local credential. Key rotation can start a distinct scope. UI costs only include currently connected credentials. Missing measurements stay unknown.
- The request body, source labels, attached file names and raw tool response are memory-only. The forget action removes these snapshots for one session. Restart removes all. Ordinary inputs, visible messages, local prompts, notes and text drafts persist separately in the app profile. Use fictional material for diagnostics. Do not copy real bodies or the profile into tickets.

## Reproduce locally

Run `bun run test:personal` from the repository root. The test compiles the same OpenCode engine and MCP SDK used by the desktop. A loopback HTTP server implements initialize, tools/list and tools/call. A controlled provider supplies a visible text delta, requests one approved read for target a and receives its result in the next request. The test checks preview equality, the unchanged single system message on both attempts, denial of a concurrent worker, target changes and removal of the tool.

For P2, select only entries that have visible text and present their ordered range before sending. Manual explanation uses only the selected text and its own prompt, with no tool schemas. Treat missing in-memory results as unavailable. The absence of a stored body is never evidence that a provider saw an empty request.

## P2 evidence and decisions

The original event sequence remains authoritative. Select by event ID. The interval includes both endpoints and freezes the IDs. A tool or result without its selected peer is partial. Entries from a different session do not indicate missing events. A missing volatile argument, result or message is identified before sending. Manual generation uses separate cancellation and an attempt for each chunk and merge. Its message never becomes worker history. Window selection uses a synthetic [#1] in the preview.

TypeSafe JEV receives a choice task (state.version, items with hashed IDs and text, questions per ID) through the existing client. The answers object must match the IDs from that version. Each answer has a choice of noise, keep or unclear and may have a reason. The ID key changes with text. The application measures elapsed time and reads optional usage.cost_usd, input_tokens and output_tokens. No probability is inferred. The header uses the same account and attempt ledger. The local cache keys the task, account, model, route, rights, session and content. The call budget and rate limit constrain requests, not dollars. Labels cannot authorize an exclusion.

The renderer can fold exact repeated wait statuses independently. Only original assistant events with matching text in the same working run and version qualify for context removal. An exact repeat links to its first occurrence. Automatic mode only drops repeats. Review mode can also drop a JEV-recommended optional status after consent. A tool-bearing message keeps its call IDs and arguments. Only the optional text may be cleared. A pending review owns the unsent fetch. Cancel aborts that attempt. Switching off invalidates pending decisions. The adapter parses the outgoing request again to compare it. Occurrences elsewhere are reported. This boundary cannot see a provider's cache or private processing.

The eight-row fixture in runtime.cases.mjs has the following sanitized snapshot.

| Block | Local rule | Review receiver | View receiver |
| --- | --- | --- | --- |
| Wait 1 | original | kept | kept |
| Wait 2 and 3 | repeat | removed | kept |
| Wait plus detail | protected | kept | kept |
| Optional wait | noise recommendation | restored | kept |
| Error, correction and unique fact | protected | kept | kept |

The explicit assessment includes only the selected optional wait, error and fact. The deliberately incorrect classifier returned three noise labels. Two were false. The application proposed zero unsafe removals. All three optional blocks were identified. One was intentionally restored.

## Project observation contract

A successful response from an approved working MCP tool may include the following `structuredContent`. The field names below describe the desktop adapter. The owner's live bridge contract has not been confirmed.

```json
{
  "projectId": "demo",
  "projectVersion": "1",
  "clientId": "a",
  "tree": {
    "complete": true,
    "nodes": [
      {"id":"p","name":"Root"},
      {"id":"a","name":"Platform","parentId":"p"},
      {"id":"b","name":"Water","parentId":"p"}
    ]
  },
  "telemetry": {"executed":true,"actor":"executor","accessedObjectIds":["a","a"]},
  "verification": {"passed":true,"id":"check-1"}
}
```

The example shows 1 of 3, 33.33%. The verification field is optional. Its presence records a server check. It cannot establish the truth of every statement by a model. Unknown coverage is displayed separately from an observed empty list. A child visit never adds an ancestor. A tree-only update keeps the current run's observed IDs and intersects them with the current tree. The same profile, client, project and run must match. A new run starts without live coverage. The app never asks for an extra tool call to populate the map.

Connection loss clears the verified identity. After restart the user can confirm the project or wait for structured evidence. A manually confirmed scope does not prove a live connection. A context block from memory is checked against the selected project, version, current record and role before dispatch, including after a review pause. Edited project cards also carry a revision of their source records. Explicitly saved ideas and ordinary conversation history have their own lifetime. Forgetting a session clears volatile bodies, comparisons, tool output and explanations, including their attachments in other drafts.

## Reference provenance

The existing Executor RAG plugin context endpoint owns automatic retrieval on the service path. The local adapter calls the same engine's search with context formatting on a trusted installation. There is no second plugin hook on the model loop. A selected reference block has its own version, profile and trace ID. Its presence in a preview is a proposal. Look for its source and text in the corresponding outgoing request for dispatch evidence. Automatic attachments are invalidated on edit, target change and disconnection. The ordinary conversation starts with retrieval disabled.

The application accepts only loopback model services for optional card enrichment. It reads the live instruction builders from the trusted installation. A local fixture verified the three actual system messages against those shown in settings. The private loader runs extraction and verification, reuses their cache for synthesis and final application, and advances a staged version after validation. The owner database is never opened for writing by this adapter. The selected loopback service controls its own logs and caches.
