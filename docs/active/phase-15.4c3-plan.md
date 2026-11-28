# Phase 15.4C3 — credential-free installed-host channel feasibility

2026-11-28: coordinator approved offline implementation/package proof after PR #22 owner merge 522b7f2. Separate reviewed fixture only, not production wiring. Owner must separately authorize exact reviewed artifact installation and local operation. No real OAuth/provider/account/credential/user data, actual Set inspection/mutation, tools, historical budgets or paid fallback. User-started companion remains separate; no launch from Live, storage/fallback/permission workaround. Prior durability denial unchanged.

Backend owns new `src/shared/companion-bridge-proof.ts`, `src/extension/bridge-proof/{index.ts,controller.ts,host-capabilities.ts,view.html}`, `src/companion/bridge-proof/{main.ts,runtime.ts,control-server.ts,view.html,synthetic-provider.ts}`. Coordinator `scripts/build-companion-bridge-proof.ts`, explicit composite config, docs/runbook. Independent tester `tests/companion-bridge-proof-{contract,host,runtime,package}.test.ts`, `tests/fixtures/companion-bridge-proof.ts`. Contract first; separate stages when needed. Ordinary SDK context-menu/modal only, ignore selection/arguments, no Song API. Existing C2 client/provider and server with injected fixed synthetic marker only; no tool calls/snapshot. Run precise fixed request, validate exact text/completion, final assistant commit ACK/flush then close. Pending mode fixed delta and wait for cancel/disconnect; bounded deadlines, close and cleanup; no retry or replay.

Explicit fixture-only manual short-lived ticket: exact validated C2 descriptor and one-use synthetic capability, canonical 2KiB max fixed host/path/version port/expiry/selection; no arbitrary URL, file, command or options, no real credential. Create after explicit action, manual copy to masked field, clear both displays on consume/expiry/replacement/close; never log/persist/place in URL or read clipboard automatically. 30s capability, 3 attempts, 120s channel. User explicitly clears clipboard. Replacements only via user action after close. No raw material in sanitized evidence. No actual ticket until operator gate.

Fixture host capability checks lazy and caught: normal required Node crypto, Buffer/UTF8, timers/native cancellation and bundled ws dependency closure. Denied import/operation -> fixed BLOCKED stage, do not patch globals or ws, alternate transport, permissions, storage or host behavior. Existing SDK modal control server separate from C2, fixed bounded routes exact loopback Host and same-origin action, restrictive CSP/no-store, in-memory anti-CSRF, no CORS or generic RPC. One operation/channel, terminal cleanup, modal settlement, 10-minute bound. User-started standalone companion control page fixed actions marker/pending/stop; no auto launch/browser; print only build ID/non-secret URL; synthetic selection, in-memory sanitized flags, no storage; SIGINT/TERM ordinary cleanup.

Separate package script, ignored dist/companion-bridge-proof with versioned .ablx and companion.cjs, licenses/source+dependency+required builtin inventories and SHA; exact build identity, graph allowlist excludes OAuth/actual provider/credential/storage/tool runtime/production paths; no modified production manifest or executable. Lazy loading retained, normal bundled ws documented dependency closure. Packaging uses existing library; no Extensions CLI launch, no new dependency. Offline fake SDK and packaged Node-to-Node synthetic checks, ordinary defensive constraints, no vulnerability reproduction. Independent tests for strict ticket/no secrets, capability failure classification, marker/ACK, no tools, cancel/closure/expiry/timeout, no replay, spy Song/storage/launch forbidden, control request bounds and package identity/graph. Full lint/composite/Vitest/framework/dev build plus independent close review; owner PR gate. Separate exact artifact approval before installed exercise on disposable empty Set; run marker, cancellation, closure, cleanup and no real service calls. Results checkpoint/owner review, later real provider/production separate authorization.

## Offline checkpoint

C3 isolated packaged proof passes 1914/1914 aggregate (+85), 82 C3 and 14 framework; independent teardown correction/re-review PASS, exact package identities in results/runbook. This offline checkpoint did not authorize actual installed-host or real provider operation. Owner PR gate, then separate operator authorization.

## Installed operator checkpoint (2026-11-28)

Owner merged PR #23 (`3781112`) and separately authorized the exact reviewed 0.0.1 artifacts and disposable empty Set. Artifact hashes, installation/restart on Live 12.4.25b2 and context-menu command visibility passed. Exact-build `ExtensionHost.txt` (`c3-7aebc2c8e9e93ae3`) showed one `activation/ready`, two `control/control_failed` and two `cleanup/closed` reports. Both command callbacks dispatched but control setup BLOCKED before `showModalDialog`; no matching fixture lines in Live `Log.txt`. The cleanup statuses are fixture reports only; the precise failed operation, actual listener state and root cause remain unverified. The built fixture's dynamic-import difference is a leading unconfirmed hypothesis, not an observed failure. Capabilities not run; companion not started; no ticket, marker/final ACK, cancellation, disconnection, verified cleanup, provider/account/credential or fixture Set operation. See [installed results](phase-15.4-results.md#154c3-installed-host-operator-checkpoint--blocked). The installed-host gate remains blocked; no implementation workaround or dependent production work.


## Follow-up launch-only diagnostic (2026-11-28)

Owner-merged installed results PR #24 verified (`be95fc1`). The owner requested
investigation of the existing control startup, with no transport or dynamic
import build-setting change. Diagnostic fixture 0.0.2 adds only fixed build-tagged
checkpoints around normal startup and existing close outcomes, with offline
actual package/fake SDK success and controlled operation failure tests. Do not
infer root cause from offline tests. Independent close review PASS; owner PR
review/merge pending. Any installed launch-only diagnostic requires separate exact artifact
authorization, and no companion launch, pairing, capability check or provider
operation is included. [Offline checkpoint](phase-15.4-results.md#154c3-launch-diagnostic--reviewed-offline-checkpoint)
and [launch-only runbook](phase-15.4c3-runbook.md#reviewed-launch-only-diagnostic-fixture-owner-approval-required).


## Installed launch-only diagnostic result (2026-11-28)

Owner merged PR #25 (`a6b6411` verified), separately approved exact version
0.0.2 `c3-b76dd9313a69935e`, and both artifact hashes matched. Normal replacement
of only the distinct old fixture, installation and restart passed. A single
command invocation reached controller/template validation; both concurrent lazy
builtin imports reported failure (`http_import_failed`, `crypto_import_failed`).
No `imports_ready` or later startup checkpoint, modal or capability stage was
reached. `listener_not_acquired` and `cleanup/closed` are fixture observations,
not independent host listener evidence. This identifies the failing operations
in 0.0.2, not the rejection cause or the uninstrumented 0.0.1 operation. The
[installed diagnostic result](phase-15.4-results.md#154c3-installed-launch-only-diagnostic--blocked-at-builtin-imports)
is a results-only checkpoint; C3 remains blocked. No runtime/build/transport
change, workaround, automatic retry, companion, ticket or dependent work.
