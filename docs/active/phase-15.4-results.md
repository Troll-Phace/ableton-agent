# Phase 15.4A — provider-neutral boundary
2026-11-28, approved [phase plan](phase-15.4-plan.md). Canonical SDK-free contracts and legacy facade implemented; production continues to use Claude with identical existing request/cache/options/errors, transcript, ordering and call/result IDs. All 17 tool schemas, classifications and strictness unchanged; independently verified emitted runtime code for definitions/registry/executors identical. Canonical completed-turn execution retains confirmation, mutation batching/rollback, fresh references, cancellation and existing runAgentLoop compatibility. No provider switch, new dependencies, session/history/transport/UI/context changes; production graph contains no companion/OAuth/OpenAI/JWT inputs. No actual provider/account/Live access, credential changes or historical budget operations.

Independent test engineer: 27 additional tests, 614/614 focused, TypeScript/lint/format passed. Coordinator: 1576/1576 Vitest (43 files), 14/14 framework, lint/typecheck PASS. Configured npm run build:dev completed type/webview, but tsx CLI IPC binding was denied by sandbox; equivalent node --import tsx build.ts succeeded, existing import.meta CJS warning. No permissions changed. Independent close reviewer PASS, no blocking findings; separately built production graph and confirmed isolation. Await owner PR review before 15.4B. This checkpoint does not establish production ChatGPT integration or a Live-facing companion bridge.

[PR #18](https://github.com/Troll-Phace/ableton-agent/pull/18) merged by Anthony, a062ad9 verified 2026-11-28. Dedicated [15.4B plan](phase-15.4b-plan.md) approved for B1 schema and bound in-memory history first, then separate B2 offline SDK adapter. No actual provider/Live operation or production bridge authorized.

15.4B1 complete, 2026-11-28. All 17 canonical music-tool definitions mapped to documented live namespace with unchanged schema/name/description, explicit OpenAI wire strict:false while preserving canonical strictness. Bound immutable provider/account/conversation/model history, bounded complete private output/context, exact one-use issued continuations, transactional ordered result IDs/error pairing, no persistence/legacy import/automatic replay. No SDK transport or native wiring. Independent 34 new tests, 95/95 focused; coordinator 1610/1610 full Vitest (45 files), lint, composite typecheck, 14/14 framework and webview + node --import tsx build.ts PASS (existing CJS import.meta warning). Independent close review PASS; production graph remains legacy-only, no companion/OpenAI/OAuth/JWT. No actual provider/auth/Live/user data or historical budget access. Owner PR review pending before B2 transport integration.

[PR #19](https://github.com/Troll-Phace/ableton-agent/pull/19) merged by Anthony, a64a327 verified 2026-11-28. B2 detailed offline SDK adapter and synthetic canonical loop plan approved; no real dispatch/Live/credential operations or production bridge.

15.4B2 complete 2026-11-28: standalone offline OpenAiResponsesProvider with explicit injected SDK Fetch/account-bound credential seam, fixed public route, zero retries, bounded ordinary SDK streaming/cleanup, complete output validation/unique offered names and IDs/duplicate JSON key rejection, preserved reasoning/B1 history, no execution from deltas. Two concrete canonical-loop regressions corrected (credential loss before assistant append and history limit after local tool result); both return sanitized structured failure, no further request or replay, and completed local action/undo retained. Independent 80 added tests, 175/175 focused after corrections; coordinator 1690/1690 aggregate Vitest (47 files), 14/14 framework, lint/composite TS and webview + node --import tsx build.ts PASS (existing CJS import.meta warning). Independent close review PASS, production graph excludes companion/OpenAI/OAuth/JWT; B1 and dependencies unchanged. No actual provider, auth, credential, user data or Live operation, no native wiring or paid fallback. Owner PR review before 15.4C sanctioned bridge design/credential-free test.

[PR #20](https://github.com/Troll-Phace/ableton-agent/pull/20) merged by Anthony (d28c3ad verified). [15.4C plan](phase-15.4c-plan.md) approved; C1 in-memory proof only now, C2 gated by C1 review. No real provider, account, Live or credential operations authorized.

15.4C1 complete 2026-11-28: isolated in-memory strict versioned canonical companion channel, exact binding/order, bounded message validation, companion-private provider continuations, proxy-local one-use references, synchronous staged append/ordered acknowledged commit, terminal disconnect/cancellation/no replay, final flush. New shared protocol, companion session and extension proxy; companion composite tsconfig includes protocol. Independent 112 new tests (four targeted regressions, two reproduced pre-fix cancellation defect); coordinator full 1802/1802 (49 files), 14/14 framework, lint, composite TS, webview + node --import tsx build.ts PASS (existing CJS warning). Independent reviewer found stale completed-turn cancellation and missing fresh-reconnect proof, corrected both; targeted re-review PASS, old signal after ACK harmless, before ACK invalidates, queued turn retains own signal, fresh pairing/conversation/epoch proves rejection of old binding before dispatch. Production graph unchanged. No real provider, OAuth, account, Live, credentials, user data, sockets or budget operations. C2 separate gated local synthetic proof; owner review requested.

[PR #21](https://github.com/Troll-Phace/ableton-agent/pull/21) owner merged (9834ba0 verified); detailed C2 synthetic loopback proof approved, no production wiring or live operations.

15.4C2 complete 2026-11-28: isolated authenticated ordinary synthetic loopback transport (ephemeral local listener, one-use capability, validated bound messages, bounded resources/cleanup) beneath C1. Explicit peer descriptor only; no production composition or real provider access. Independent 27 new tests, 12 socket-free independently pass; 15 listener-dependent independently blocked by sandbox, coordinator authorized local-only full regression all 1829/1829 (51 files), 14 framework; lint, composite TS, webview + node --import tsx build.ts PASS (existing CJS warning). Fake Live canonical loop confirms ordered reads/batches, approvals/declines/cancel, rollback and preserved local transaction when ACK uncertain; no replay. Independent code review identified defensive header validation and coverage gaps, corrected, targeted re-review PASS; production graph 137 inputs, no changed or new channel modules. No production Live wiring, real account/OAuth/credential/provider/user data, installed host or real Live operations; historical budgets untouched. Owner review gate before dependent work.

[PR #22](https://github.com/Troll-Phace/ableton-agent/pull/22) merged by Anthony (522b7f2 verified); C3 isolated installed-host feasibility plan approved for offline implementation/package only.

15.4C3 offline fixture checkpoint complete 2026-11-28: distinct installed extension fixture and explicitly user-started standalone Node companion using only fixed synthetic marker/pending/cancellation, manually issued short-lived synthetic ticket, lazy host primitive checks and bounded local control/cleanup. No real provider/account/OAuth/credentials/user data, actual Set access or production wiring. Independent review found uncertain teardown overclaim and fresh run/modal eligibility; repaired C2 explicit confirmed/unknown close propagation and terminal host/companion blocking on uncertain cleanup, nine targeted regressions. Independent targeted review PASS, exact isolated packages verified (25 host/26 companion inputs, SDK/ws only by bundle, no provider/OAuth/storage/tool runtime/production graph). Coordinator full authorized local synthetic suite 1914/1914 (55 files, +85), 82 C3 tests (19 contract,31 host,25 runtime,7 package) including packaged fixed marker/final ACK, cancellation, peer disconnect and cleanup; 14 framework, configured validation, lint/composite TS and webview + node --import tsx build.ts PASS (existing import.meta CJS warning). Exact version 0.0.1 build `c3-7aebc2c8e9e93ae3`, .ablx SHA256 `88502790f85f56f1d23588fe2f35f73dfa33f4b15bd9065e5e531b343fb638c5`, standalone `companion.cjs` SHA256 `58c08a76424af0804d61d0776e86de30509edcde57e560f81d83ee6b3751d380`, local stage `dist/companion-bridge-proof/stage-0.0.1-c3-7aebc2c8e9e93ae3-rFxWNx`. Historical allowances untouched. Owner PR review and distinct operator authorization required before installing/running exact credential-free fixture in disposable empty Live Set; prior durability denial and host dependency support remain unproven. No actual operator ticket or runtime action occurred.

## 15.4C3 installed-host operator checkpoint — BLOCKED

2026-11-28: Anthony merged [PR #23](https://github.com/Troll-Phace/ableton-agent/pull/23) (`3781112` verified) and separately authorized the exact reviewed artifacts, a disposable empty Set, and discarding only the recovered Untitled Set. The reviewed 0.0.1 artifacts' SHA-256 values matched the [runbook](phase-15.4c3-runbook.md); no rebuild or implementation changes were made for this exercise.

| Stage | Observed result |
| --- | --- |
| Artifact identity and installation | PASS: reviewed artifact hashes matched; distinct `.ablx` installed in Live 12.4.25b2. Live was quit and reopened; disposable empty Set confirmed. |
| Activation and command dispatch | PASS: the distinct bridge-proof command appeared under the track context menu's Extensions submenu. `ExtensionHost.txt` filtered to exact build `c3-7aebc2c8e9e93ae3` contained one `activation/ready` report, and both selected command callbacks dispatched. |
| Control setup, before modal launch | BLOCKED: the two selections produced two `control/control_failed` reports in the exact-build host log and did not reach `showModalDialog`; only the Untitled Set remained visible. Two `cleanup/closed` reports followed; these are fixture-reported statuses, not independent verification of listener closure. The precise failing control-setup operation, root cause and actual listener state remain unverified. No matching fixture lines were found in Live `Log.txt`. |
| Host capabilities (crypto, Buffer/UTF-8, timers, cancellation, ws dependency) | NOT RUN: modal did not open; no capability stage was reached. Installed host Node version not observed in this exercise. |
| Companion start, pairing, marker, final ACK, cancellation, peer disconnect and cleanup | NOT RUN: standalone companion not started; no operator ticket issued or consumed, no C2 channel roundtrip or live teardown proof. |

The installed-host bridge gate remains blocked at control setup before modal launch. A leading diagnostic hypothesis is a difference in the built fixture's dynamic imports; this is not an observed failing operation or confirmed root cause. Offline evidence above remains valid for its exact reviewed diff, not as evidence of installed-host functionality. No sign-in, account/credential access, provider request, budget change, actual Set inspection/mutation by the fixture, tool operation, alternate transport or permission workaround occurred. No production integration or live cancellation success is established. Stop dependent work; any diagnosis or subsequent exercise is a separate bounded step, not an automatic retry or proof of a particular root cause.


## 15.4C3 launch diagnostic — reviewed offline checkpoint

2026-11-28: verified owner-merged results-only PR #24 (`be95fc1`); clean main
fast-forwarded before cutting `phase/15.4c3-launch-diagnostics`. Owner requested
bounded diagnostics only. Version 0.0.2 `c3-b76dd9313a69935e` adds fixed,
build-tagged records for template, concurrent builtin import outcomes, transient
nonce generation, HTTP handler/server setup, listen and address validation,
SDK modal call and existing listener cleanup outcomes. No raw error text,
nonces, URLs, SDK arguments, or user data; no changes to dynamic import build
settings, transport, existing status/error classification, deny behavior or
teardown decisions. The emitted host still uses native dynamic imports of
`node:http` and `node:crypto`; no workaround attempted.

Exact reviewed stage and SHA-256 values in the [launch-only runbook](phase-15.4c3-runbook.md#reviewed-launch-only-diagnostic-fixture-owner-approval-required).
Packaged tests use fake SDK activation and the actual bundled callback; local
Node module injection independently fails template, each import, each nonce,
handler creation, HTTP creation/configuration, listen, address and SDK modal
rejection. Normal default-loader setup reaches the fake modal, serves fixed
loopback status, then closes; exact listener shutdown checked offline. No
listener is opened on activation, unknown close remains terminal, and fixed
records do not contain exception details or modal URL. Exact artifact package
suite 20/20 (+13), full Vitest 1927/1927 (55 files, 12.03s), lint, composite TS,
`npm run build:dev` (existing CJS `import.meta` warning), targeted Prettier,
framework validator and 14/14 framework tests PASS. Independent close review
PASS: 17/17 selected package tests including all 13 new cases; exact artifact
hashes matched before and after review; no build-setting or host behavior
changes. Owner PR review/merge pending. No installation, operator retry,
ticket, real provider/account/credential,
Set operation or historical allowance changes. Installed C3 remains BLOCKED;
root operation and listener state on the 0.0.1 host remain unknown. Live host
behavior of 0.0.2 is unverified.


## 15.4C3 installed launch-only diagnostic — BLOCKED at builtin imports

2026-11-28: Anthony merged [PR #25](https://github.com/Troll-Phace/ableton-agent/pull/25)
(`a6b6411c28cb3a3c4239c092079d9483db4654bf` verified) and separately authorized
the exact reviewed 0.0.2 fixture `c3-b76dd9313a69935e` for launch-only diagnosis.
Both artifact hashes matched the [reviewed identities](phase-15.4c3-runbook.md#reviewed-launch-only-diagnostic-fixture-owner-approval-required).
The first installation attempt reported the target already exists. The old
0.0.1 distinct proof fixture alone was removed using Live's normal Settings
Uninstall action; 0.0.2 installed successfully. Live was restarted on an empty
Untitled Set. An audio-disabled notice was dismissed without changing settings.
The distinct command was invoked exactly once; no modal appeared.

Ordered fixed records from `ExtensionHost.txt`, filtered to the exact build
`c3-b76dd9313a69935e` (stage/code/outcome for status where recorded):

1. `activation/ready`
2. `launch_started`
3. `controller_ready`
4. `template_check_started`
5. `template_checked`
6. `imports_started`
7. `http_import_failed`
8. `crypto_import_failed`
9. `listener_not_acquired`
10. `control/control_failed/blocked`
11. `cleanup/closed`

**Interpretation:** Activation, command dispatch, controller creation and
initial template validation passed. Both concurrent lazy builtin import
operations (`node:http` and `node:crypto`) reported failure before the combined
`imports_ready` checkpoint. No later startup checkpoint was reached: nonce
generation, handler/server creation, listener binding/address validation and
SDK modal launch did not run. This establishes the observed failing operation
for 0.0.2, not the underlying reason for either rejection. The difference in
emitted dynamic import syntax remains a hypothesis about cause, not proof that
changing bundling or permissions would be supported or sufficient. The older
0.0.1 failing operation remains uninstrumented; do not retroactively label it.
`listener_not_acquired` indicates no retained server handle in this launch;
`cleanup/closed` is a fixture report, not independent evidence of actual host
listener state or closure. No new Live/host Node version measurement was supplied
for this exercise.

The launch-only exercise stopped at the observed failure. No host capability
checks, companion start, pairing/ticket, marker and final ACK, cancellation,
peer disconnect, independently verified installed cleanup, real provider,
account/credential, tool or fixture Set access/mutation occurred. Historical
allowances remain unchanged. Installed C3 remains BLOCKED, as do dependent
production work and installed Live cancellation. Independent documentation
review PASS; Anthony merged results-only [PR #26](https://github.com/Troll-Phace/ableton-agent/pull/26)
(`7c6d86f` verified). This is a results-only checkpoint;
no runtime, build or transport change, automatic retry, or host restriction
workaround is authorized by this evidence. Further disposition requires a
separately reviewed owner decision.


## SDK and CLI beta.1 upgrade (offline checkpoint)

2026-11-28: after the owner-merged results-only PR #26 (`7c6d86f`, reconciled
main `228ce33`), owner requested the updated Ableton SDK and CLI `1.0.0-beta.1`
for ongoing development. Both supplied packages were verified locally and
installed with ordinary npm resolution. Pin the two local vendor filenames and
lockfile, package engine Node `>=24.16.0`, and active fixture build/version
reporting. No unrelated dependency resolution changed; installed versions
reported by npm are both beta.1. Preserve historical beta.0 references,
standalone companion Node requirement and exact installed-fixture evidence.
SDK/CLI archives remain ignored and local; rollback archives retained.

On Node 24.16.0 / npm 11.13.0: full Vitest 1927/1927 (55 files, 12.34s),
including 20/20 C3 package cases rebuilt into an isolated test stage; ESLint,
composite TypeScript, `npm run build`, `npm run build:dev` (existing CJS
`import.meta` warning), targeted formatting, framework validator and 14/14
framework tests PASS. The prior exact 0.0.1 and 0.0.2 C3 extension and companion
artifact hashes all still match. Independent close review PASS: 779 independent
tests, production/dev builds, lint, composite TS and framework checks; exact
local package lock integrity and prior artifact hashes verified. Anthony merged
[PR #29](https://github.com/Troll-Phace/ableton-agent/pull/29) (`bf02805` verified).
No transport or
bundle configuration change, installed retry, actual host capability result,
ticket, account or provider/Set operation, or historical budget change.
The observed installed C3 import failure remains blocked; this dependency
upgrade cannot establish a fix. Any fresh installed artifacts or exercises
require separate scoped review and authorization.


Two deferred findings are separate from the upgrade acceptance:

- [#27](https://github.com/Troll-Phace/ableton-agent/issues/27) — existing historical
  feasibility packager graph-check failure independently reproduced on baseline
  beta.0 main and beta.1 branch. Not an upgrade regression; do not weaken the
  graph gate. The ordinary builds and current C3 package checks passed.
- [#28](https://github.com/Troll-Phace/ableton-agent/issues/28) — clarify the audio
  render output format contract rather than promise WAV in tool wording. Keep
  unchanged tool behavior and scope in this upgrade; address in separate work.

Both were confirmed open, medium severity, Deferred backlog milestone. No
private SDK archive or reference material is included in the issues or diff.


## Separate modal-only diagnostic (offline checkpoint)

2026-11-28: after owner-merged SDK/CLI upgrade PR #29 (`bf02805`, reconciled
main `897d0df`), owner directed a bounded diagnostic independent of C3. The
approved scope is the documented SDK command, inline original page and a
single fixed return marker only. Separate branch
`phase/15.4-modal-only-diagnostic` and distinct fixture manifest/command.
The host callback ignores selection arguments; fixed build-tagged status codes
and strict equality of the returned marker, no raw returned content. No node
builtin runtime imports, network/listener, companion, nonce, ticket, provider,
Set access or production wiring. No C3 runtime/build changes. This is not a
replacement transport or remedy for the observed import failure.

Exact reviewed version `0.0.1` build `modal-8cff2ac23c5f48c0`, archive and
entry hashes and launch-only scope in the [modal-only runbook](phase-15.4-modal-only-runbook.md).
Normal beta.1 packaging uses the separate original source and SDK entry only;
strict build graph and archive inventory verified by actual bundled entry/fake
SDK offline tests. Both documented platform return-marker paths exercised in
an offline simulated page; fixed marker mismatch/rejection, activation failure,
missing/throwing page bridge and concurrent command reservation tested. No
modal or selected-object access at activation; no actual host result inferred.
Exact package 11/11, full Vitest 1938/1938 (56 files, 12.60s), lint, composite TS,
production/dev builds (existing CJS `import.meta` warning), targeted formatting,
framework validator and 14/14 framework tests PASS. Prior exact C3 artifact
hashes all match. SDK archive/docs remain local, no new historical allowance.
Independent close review PASS: 11/11 exact-package tests, byte-identical
in-memory rebuild, historical C3 hashes matched and no unsupported operations.
Anthony merged [PR #30](https://github.com/Troll-Phace/ableton-agent/pull/30)
(`1408df9` verified); reviewed archive and entry hashes matched. No installed
exercise yet. C3 remains
BLOCKED; no capability, transport, companion or production conclusion follows
from this offline modal-only checkpoint.


## Installed modal-only diagnostic — PARTIAL PASS, return marker BLOCKED

2026-11-28: after Anthony merged PR #30 (`1408df9`, reconciled main
`b53f4d0`), owner separately authorized the exact reviewed modal-only 0.0.1
fixture `modal-8cff2ac23c5f48c0`. The reviewed archive hash matched. Normal
Live installation succeeded for the distinct fixture. Live 12.4.25b2 was
restarted on an empty Untitled Set; the distinct command was invoked once.
The actual modal appeared with the correct visible build ID and
`Close and confirm` button. The button was clicked once and became disabled,
but the modal stayed visible; no retry. Escape closed the dialog and returned
to Untitled.

Ordered exact-build `[ableton-modal-only-proof]` records in
`ExtensionHost.txt`:

1. `activation_ready`
2. `command_started`
3. `modal_call_returned`
4. `modal_marker_mismatch` (observed after Escape)

| Stage | Observed result |
| --- | --- |
| Exact installation, restart, activation and command dispatch | PASS |
| Actual inline modal visibility and matching displayed build | PASS |
| Button-triggered automatic closure and fixed returned marker | BLOCKED: button disabled but dialog remained visible; no marker match |
| Manual Escape closure | PASS: returned to Untitled; mismatch observed afterward |

The visible button state shows the page responded to the click, but does not
establish that the bridge message was sent, received or accepted. The returned
value and exact failure cause are unknown; `modal_marker_mismatch` observed
after Escape is not evidence that the intended fixed marker was returned or
that the button caused the promise to settle. Manual closure is not a pass for
the documented automatic close-and-return flow. No raw returned content was
captured. Installed result is a partial pass for command/modal display only,
not full modal-result success or evidence of host transport capability.

No listener, companion, provider/account/credential, ticket, tool or real Set
access occurred; historical allowances remain unchanged. C3 remains separately
BLOCKED at both lazy builtin imports; neither their rejection cause nor actual
listener state is established by this exercise. No source/build/host change,
retry, workaround or production work. Independent documentation review PASS:
three intended documents, all eight changed links, framework validator and
14/14 framework tests. Anthony merged results-only [PR #31](https://github.com/Troll-Phace/ableton-agent/pull/31)
(`f3b5fce` verified); further disposition
requires separate owner review. See [completed operator exercise](phase-15.4-modal-only-runbook.md#authorized-installed-exercise-2026-11-28).


## Modal-only return-envelope correction (offline checkpoint)

2026-11-28: results-only PR #31 owner merged (`f3b5fce` verified), main
reconciled. Owner directed a narrowly scoped documented modal return-envelope
correction on `phase/15.4-modal-only-return-envelope`. The original page sent
its fixed result string directly; the ordinary documented return request uses
an envelope with the close-and-return method and one string parameter. The
original permissive fake bridge resolved bare strings and therefore failed to
exercise this contract. The corrected page sends the documented envelope once
on the existing applicable platform handler, without fallback, preserving the
exact host marker comparison, command reservation, diagnostic codes, package
graph and all production/C3 code. No confidential SDK source or reference
materials included. The observed source mismatch is not proof of the exact
installed failure cause; actual corrected closure and return remain unverified.

Exact reviewed 0.0.2 `modal-758d11aa95299cd9` package and entry hashes in
[runbook](phase-15.4-modal-only-runbook.md#corrected-return-envelope-fixture-reviewed-offline-owner-approval-required).
Actual packaged page tests use a strict simulated bridge accepting only the
documented envelope, reject the historical bare string and malformed requests,
and confirm that a valid envelope containing another string still fails the
unchanged host comparison. Focused exact package 13/13 (+2). Lint, composite
TS, targeted formatting, production/dev builds (existing CJS `import.meta`
warning), framework validator and 14/14 framework tests PASS. The initial
aggregate run passed 1939/1940; the unchanged C3 archive-inspection test took
7.608s and exceeded its existing 5s timeout. Full rerun with `--maxWorkers=2`
and unchanged assertions/timeouts passed 1940/1940 (56 files, 81.93s),
including 20/20 C3 package cases. No source/test change to C3 was made.
No network or actual host operations; earlier modal-only and C3 artifact
hashes matched. Independent close review PASS on all six intended files,
exact archive and entry hashes, 13/13 package and 14/14 framework tests,
and full-suite rerun 1940/1940 with unchanged assertions/timeouts. Anthony
merged [PR #32](https://github.com/Troll-Phace/ableton-agent/pull/32)
(`6a0b9bb` verified; local main and origin/main agreed). At this offline
checkpoint no installed retry, companion pairing, provider/account/Set access
or historical allowance change occurred. C3 remains BLOCKED independently.


## Corrected installed modal-only diagnostic — PASS

2026-11-28: following the owner merge of PR #32, the owner separately
authorized one installed exercise of the exact reviewed 0.0.2 fixture.
Verified build `modal-758d11aa95299cd9`, archive SHA-256
`d2ed021935618ebee7e37107d9dfc3f077efd1fffca6f3baebaa3dedc6034719` and
bundled entry SHA-256
`0d874b4195be4a2b7c6711d9ce27272d28e18dd1d62c4d901f67b0f3d518b74b`
matched the [reviewed identity](phase-15.4-modal-only-runbook.md#corrected-return-envelope-fixture-reviewed-offline-owner-approval-required).
The distinct 0.0.1 fixture was uninstalled normally; after the installation
chooser was disabled, the owner manually installed 0.0.2 and restarted Live
12.4.25b2. The exercise used the default empty Untitled Set; the audio-disabled
notice was dismissed without changing settings. The exact command was invoked
once. The visible modal showed the correct build ID and `Close and confirm`;
one click dismissed it normally to Untitled without Escape.

Ordered exact-build `[ableton-modal-only-proof]` records in
`ExtensionHost.txt`:

1. `activation_ready`
2. `command_started`
3. `modal_call_returned`
4. `modal_marker_matched`

| Stage | Observed result |
| --- | --- |
| Exact installation, restart, activation and command dispatch | PASS |
| Actual inline modal visibility and matching displayed build | PASS |
| Button-triggered automatic closure | PASS: one click, returned to Untitled without Escape |
| Fixed returned marker | PASS: exact-build `modal_marker_matched` following `modal_call_returned` |

This establishes the documented installed command, inline modal and fixed
return-marker flow for corrected 0.0.2 on this Live version. The separate
0.0.1 installed closure/marker failure remains historical evidence; the exact
old failure cause was not independently established. No companion, provider,
credentials, networking or Set changes occurred; historical allowances remain
unchanged. This does not establish host transport capability, companion
pairing, cancellation or production integration. C3 remains separately
BLOCKED at both lazy builtin imports; rejection cause and actual listener
state remain unknown. No further exercise, workaround or dependent production
work is authorized by this result. See [completed operator exercise](phase-15.4-modal-only-runbook.md#authorized-corrected-installed-exercise-2026-11-28).

Independent documentation review PASS: exact archive and entry hashes, all
four ordered host log markers, 13/13 package tests, 14/14 framework tests,
configured validator, relative links and diff checks. Owner PR review/merge
pending; results-only checkpoint, no source/host operation.
