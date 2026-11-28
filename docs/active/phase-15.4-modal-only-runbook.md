# Modal-only diagnostic — distinct credential-free fixture

This independently tests only the documented SDK command, inline modal and
one fixed return marker. It is not a transport, C3 repair or permission
workaround. C3's installed builtin-import failure remains blocked. No listener,
networking, companion, ticket, nonce, provider, account or Set operation is
included. The prior C3 artifacts and outcomes remain unchanged.

## Reviewed offline artifact (owner approval required)

- Fixture version `0.0.1`; build `modal-8cff2ac23c5f48c0`.
- Local ignored stage `dist/modal-only-diagnostic/stage-0.0.1-modal-8cff2ac23c5f48c0-6fxAbx`.
- Archive `ableton-modal-only-diagnostic-0.0.1.ablx` SHA-256 `3d1e17a5ae3e3430b64fa98d1967173c02caa70f1a022790c09e97d9e90e2763`.
- Bundled entry SHA-256 `3e9dee6271192f0a3df9d42d9e6497230a1cee273e84a78b502440ccbca8c317`.
- SDK/CLI `1.0.0-beta.1`; package graph contains only the original fixture entry,
  its original HTML and the SDK entry; no external runtime imports. Exact
  build and archive verified offline; independent close review PASS (11/11
  exact-package tests, byte-identical in-memory rebuild). Owner merged PR #30
  (`1408df9` verified); exact archive and entry hashes matched. Separate
  exact-artifact operator authorization was subsequently granted for one
  installed exercise (completed below; no repeat authorized).

## Approved launch-only procedure (completed; no repeat authorized)

1. After independent review, PR approval/merge and separate exact-artifact
   authorization, verify the archive hash above. Use normal Live installation
   for this distinct fixture only; no changes to other installed extensions or
   host permissions. Use a disposable empty Set, never a real project.
2. Restart Live normally. Confirm the distinct Audio Track Extensions command
   `Ableton modal-only proof…` is visible; invoke it once. No fixture selection
   resolution or Set access is required. If absent or blocked, stop.
3. Observe whether the modal appears with the matching build ID and button
   `Close and confirm`. If it appears, click the button once and record actual
   closure and the fixed return-result status. If the button or dialog fails,
   close normally if possible; do not retry or change any host setting.
4. Capture only exact-build `[ableton-modal-only-proof]` code records from
   `ExtensionHost.txt`, actual visibility/closure and relevant observed host
   version. No URLs, raw return values, unrelated logs, account/Set details or
   private SDK materials. Do not start or run any companion or C3 fixture.

Expected successful fixed codes, in order: `activation_ready`,
`command_started`, `modal_call_returned`, `modal_marker_matched`. Failure
codes: `activation_failed`, `modal_failed`, `modal_marker_mismatch`. The
returned-call code does not prove rendering, and marker match is not proof of
network, provider, host capabilities or full production integration. Stop at
any failed or unknown stage; no automatic retry. Only the documented modal
command/result flow is under test.


## Authorized installed exercise (2026-11-28)

Owner separately authorized the exact reviewed 0.0.1 after PR #30 merged;
archive hash matched, normal install succeeded, and Live 12.4.25b2 restarted
on empty Untitled. The distinct command was invoked once. Actual modal and
visible build `modal-8cff2ac23c5f48c0` appeared with `Close and confirm`.
Clicked once; button disabled but modal remained visible, no retry. Escape
closed it and returned to Untitled.

Exact-build log: `activation_ready`, `command_started`, `modal_call_returned`,
`modal_marker_mismatch` (observed after Escape). Display and manual closure
passed; button-triggered closure and fixed marker are **BLOCKED**. The actual
returned value and exact failure cause remain unknown; disabled button does
not prove message delivery, and Escape closure does not verify marker return.
No raw content, listener, companion, ticket, provider, account or real Set
operation. All prior C3 evidence remains unchanged. See [results](phase-15.4-results.md#installed-modal-only-diagnostic--partial-pass-return-marker-blocked).

Stop here. No replay, alternate transport, permission workaround, host change
or further exercise unless separately authorized.


## Corrected return-envelope fixture (reviewed offline; owner approval required)

Version `0.0.2`; build `modal-758d11aa95299cd9`.
Local ignored stage
`dist/modal-only-diagnostic/stage-0.0.2-modal-758d11aa95299cd9-NsgLCW`.
Archive `ableton-modal-only-diagnostic-0.0.2.ablx` SHA-256
`d2ed021935618ebee7e37107d9dfc3f077efd1fffca6f3baebaa3dedc6034719`;
bundled entry SHA-256
`0d874b4195be4a2b7c6711d9ce27272d28e18dd1d62c4d901f67b0f3d518b74b`.

The previous page posted a bare fixed string. This version uses only the
SDK's documented close-and-return request envelope, with that one fixed string
as its only result parameter, on both existing platform handlers. It retains
one send per click, no fallback if sending throws, exact host string equality,
unchanged status codes and the same isolated dependency graph. The offline
fake host now rejects a bare string and malformed requests rather than
unconditionally settling the modal promise. This identifies a contract
mismatch in 0.0.1 source; it does not independently prove the old installed
failure cause. At the offline checkpoint 0.0.2 behavior in Live remained
unverified. Historical 0.0.1 and C3 artifacts stay unchanged.

Independent close review PASS (13/13 package and 14/14 framework tests,
exact archive and entry hashes, full-suite rerun 1940/1940 verified). Owner
merged PR #32 (`6a0b9bb` verified) and subsequently granted separate approval
for one installed exercise of this exact archive (completed below; no repeat
authorized). The same bounded command→display→one click→fixed marker/closure
procedure applied, with the exact new build identity. No companion, network,
ticket, provider or Set access was in scope. C3 remains independently blocked
at its observed builtin imports.


## Authorized corrected installed exercise (2026-11-28)

Owner authorized the exact reviewed 0.0.2 after PR #32 merged; archive and
entry hashes matched. The old distinct 0.0.1 fixture was uninstalled normally.
After the chooser was disabled, the owner manually installed 0.0.2 and
restarted Live 12.4.25b2 on the default empty Untitled Set. The audio-disabled
notice was dismissed without changing settings. The distinct command was
invoked once. The actual modal showed matching build `modal-758d11aa95299cd9`
and `Close and confirm`. One button click dismissed the modal to Untitled
without Escape.

Exact-build `ExtensionHost.txt` records in order: `activation_ready`,
`command_started`, `modal_call_returned`, `modal_marker_matched`. Actual
inline display, button-triggered closure and fixed marker return **PASS** for
0.0.2. Earlier 0.0.1 failure remains recorded; no raw return content was needed.
No companion, provider, credentials, networking or Set changes. C3 remains
separately blocked at both lazy builtin imports; host transport and dependent
production work remain unverified. See [results](phase-15.4-results.md#corrected-installed-modal-only-diagnostic--pass).

Stop here. No replay or additional host, transport, provider or Set operation
is authorized by this completed exercise.
