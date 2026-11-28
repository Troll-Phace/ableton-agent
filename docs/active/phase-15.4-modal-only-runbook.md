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
  exact-artifact operator authorization remains pending.

## Separate operator gate — not authorized yet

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
