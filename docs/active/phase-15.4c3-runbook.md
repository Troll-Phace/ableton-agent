# C3 credential-free installed-host proof — operator runbook

Do not install or exercise this fixture until Anthony explicitly approves the exact final reviewed artifacts. PR merge alone is not the operator approval. No sign-in, provider request, actual Set access, tool calls or historical budget changes. Use a disposable empty Set and the distinct synthetic fixture, not production Ableton Agent. Prior host durability denial remains unresolved; this exercise doesn't perform durable writes.

1. Verify reviewed package and companion SHA-256 and matching build IDs against final results. Start the reviewed standalone companion manually using Node 24.14.1 or newer; open only the printed nonsecret loopback control URL. Do not issue a ticket until the extension is ready.
2. Explicitly install reviewed distinct .ablx and launch Live on new disposable empty Set. Open the bridge-proof fixture modal through its own command/context action. Run capability checks; any blocked stage stops dependent work, no alternate transport or host workaround.
3. Create a fresh marker ticket via the companion's fixed button, manually copy it into the masked fixture field and Connect/Run; clear clipboard immediately. Do not share the ticket or include it in any screenshot, log or report. Ticket expires after short fixed window. Confirm fixed synthetic marker, final commit ACK and cleanup on both sides; record sanitized flags and matching build IDs, no raw messages.
4. With explicit fresh pairing, pending mode; cancel after its fixed first delta, confirm cancellation and cleanup, no replay. With another fresh pairing, stop companion pairing or close modal during pending operation; confirm disconnection and cleanup. Do not reuse old tickets or automatically retry.
5. Close modal, stop companion and verify owned listeners closed. Report sanitized build/Live/host versions, exact stage outcomes and flags, known/unknown teardown. If any stage fails, stop and report. No storage/account operations, production rollout or real provider test implied.

## Exact reviewed offline artifacts (operator authorization required)

Version 0.0.1; build `c3-7aebc2c8e9e93ae3`. Local stage `dist/companion-bridge-proof/stage-0.0.1-c3-7aebc2c8e9e93ae3-rFxWNx`. `ableton-companion-bridge-proof-0.0.1.ablx` SHA256 `88502790f85f56f1d23588fe2f35f73dfa33f4b15bd9065e5e531b343fb638c5`; `companion/companion.cjs` SHA256 `58c08a76424af0804d61d0776e86de30509edcde57e560f81d83ee6b3751d380`. Independent reviewer verified these exact package members, sources and hashes. Offline actual packaged synthetic marker/cancellation/disconnect passed. Do not install or issue a ticket without separate owner authorization.

## First authorized installed exercise (2026-11-28)

Owner approved the exact artifacts after PR #23 merged, and the recorded hashes matched. Installation and restart on Live 12.4.25b2 passed with a disposable empty Set. The distinct Extensions context-menu command was visible. `ExtensionHost.txt` filtered to exact build `c3-7aebc2c8e9e93ae3` showed one `activation/ready`, two `control/control_failed` and two `cleanup/closed` reports: both command callbacks dispatched but failed control setup before `showModalDialog`. No matching fixture lines appeared in Live `Log.txt`. The cleanup statuses are fixture reports only; precise failing operation, root cause and actual listener state are unverified. A dynamic-import difference in the built fixture is the leading unconfirmed hypothesis, not established cause. Host capability checks did not run; the companion was not started, no tickets issued, no provider/account/credential or fixture Set operations occurred. The runbook stopped at control setup before modal launch; later steps are unverified. See [results](phase-15.4-results.md#154c3-installed-host-operator-checkpoint--blocked). Do not resume dependent steps or retry automatically while this blocker remains unresolved.


## Reviewed launch-only diagnostic fixture (owner approval required)

Version 0.0.2; build `c3-b76dd9313a69935e`. Local stage
`dist/companion-bridge-proof/stage-0.0.2-c3-b76dd9313a69935e-LN8a7m`.
`ableton-companion-bridge-proof-0.0.2.ablx` SHA256
`38b7e8feefff135a960000ba16abff961320fc24b95e39d3be93ffa07e5eab94`;
`companion/companion.cjs` SHA256
`5497b8bf08a5ba3c0eb268062ca46b3e49f4d1f9733f1904505e879ab24033a4`.
The exact artifact passed the offline suite and independent close review
(17/17 selected package tests, including all 13 new cases; hashes matched before
and after review). Owner subsequently merged PR #25 and separately authorized
a single exact launch-only exercise, now completed and blocked (see result
below). Do not install or exercise it again without separate authorization.
The companion package is included only for identity and regression verification;
it is not needed for a launch-only diagnostic.

The approved procedure for the completed launch-only exercise was: verify the
exact `.ablx` hash, install it normally, restart Live on a disposable empty Set,
and invoke the distinct
command once. Capture only records with prefix `[ableton-bridge-proof]` and
exact build ID `c3-b76dd9313a69935e` in `ExtensionHost.txt`. Do not start the
companion, press Prepare/Run, issue a ticket, or access provider/account/Set data.
If the modal opens, close it normally; otherwise stop at the failure. Do not
retry automatically. Preserve the ordered fixed diagnostic and status codes
only; do not report URLs, ports, nonces, raw error text or unrelated log lines.

The existing status records are unchanged. Separate `{buildId, diagnostic}`
records identify the normal startup operations:

| Operation | Fixed diagnostic codes |
| --- | --- |
| Command/controller/template | `launch_started`, `controller_ready`, `template_check_started`, `template_checked` |
| Concurrent lazy imports | `imports_started`, `http_import_ready` / `http_import_failed`, `crypto_import_ready` / `crypto_import_failed`, `imports_ready` |
| Transient nonce generation | `csrf_started`, `csrf_ready`, `script_nonce_started`, `script_nonce_ready` |
| Handler and HTTP setup | `handler_create_started`, `handler_created`, `http_create_started`, `http_created`, `http_configured` |
| Binding and address | `bind_started`, `listen_call_started`, `listen_call_returned`, `bind_confirmed`, `address_validated` |
| SDK modal | `modal_setup_started`, `modal_call_started`, `modal_call_returned` |
| Listener teardown | `listener_not_acquired`, `listener_close_confirmed`, `listener_close_unconfirmed` |

The per-import observations may arrive in either order, including a late
completion after the other import rejects. `bind_confirmed` records the existing
successful listen path; `modal_call_returned` records that the SDK call returned,
not that the modal rendered. `listener_not_acquired` means the launch did not
retain a server handle, not independent proof of the host's listener state.
`listener_close_confirmed` records the existing close callback, `!listening`
and tracked-sockets-empty check; `listener_close_unconfirmed` records the
existing failed/unknown close path. These are fixture observations, not an
independent installed-host verification. Record actual modal visibility and
cleanup separately. The original 0.0.1 failing operation and root cause, and all dependent
installed checks remain unverified.


## Authorized launch-only diagnostic exercise (2026-11-28)

Owner merged PR #25 (`a6b6411` verified) and separately authorized the exact 0.0.2
artifacts; both SHA-256 hashes matched. Initial install reported target already
exists; only the distinct old 0.0.1 fixture was uninstalled with Live Settings,
then 0.0.2 installed successfully. Restart on empty Untitled passed; audio-disabled
notice dismissed without changing settings. The command was invoked once and
no modal appeared.

Exact build `c3-b76dd9313a69935e` log sequence: `activation/ready`,
`launch_started`, `controller_ready`, `template_check_started`,
`template_checked`, `imports_started`, `http_import_failed`,
`crypto_import_failed`, `listener_not_acquired`, `control/control_failed/blocked`,
`cleanup/closed`. Both lazy imports reported failure; no later setup stage was
reached. Actual listener state and rejection reason remain unknown. Stop here;
no retry, Prepare/Run, capability check, companion start, ticket or further
installed exercise. No provider/account/credential, tool or fixture Set
operations occurred and historical allowances are unchanged. See
[installed diagnostic result](phase-15.4-results.md#154c3-installed-launch-only-diagnostic--blocked-at-builtin-imports).
