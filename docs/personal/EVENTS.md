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
