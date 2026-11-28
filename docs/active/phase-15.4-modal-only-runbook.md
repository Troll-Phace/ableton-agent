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
