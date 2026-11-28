import { initialize, type ActivationContext } from "@ableton-extensions/sdk";
import template from "./view.html";

declare const __MODAL_ONLY_BUILD_ID__: string;
const BUILD_ID: string = __MODAL_ONLY_BUILD_ID__;
const COMMAND = "feasibility.p15_4modal.open";
const MARKER = "modal-only-confirmed-v1";
const PREFIX = "[ableton-modal-only-proof]";

type DiagnosticCode =
  | "activation_ready"
  | "activation_failed"
  | "command_started"
  | "modal_call_returned"
  | "modal_marker_matched"
  | "modal_marker_mismatch"
  | "modal_failed";

function report(code: DiagnosticCode): void {
  try {
    console.info(PREFIX, JSON.stringify({ buildId: BUILD_ID, code }));
  } catch {
    // Evidence reporting is not part of the modal operation.
  }
}

/** A separate, read-free SDK command. No selection resolution or other I/O. */
export function activate(activation: ActivationContext): void {
  try {
    const context = initialize(activation, "1.0.0");
    let ready = false;
    let active = false;
    const open = async (): Promise<void> => {
      if (!ready || active) return;
      active = true;
      report("command_started");
      try {
        const html = template.replaceAll("__MODAL_ONLY_BUILD_ID__", BUILD_ID);
        const result = context.ui.showModalDialog(
          `data:text/html,${encodeURIComponent(html)}`,
          420,
          260
        );
        report("modal_call_returned");
        const returned = await result;
        report(
          returned === MARKER ? "modal_marker_matched" : "modal_marker_mismatch"
        );
      } catch {
        report("modal_failed");
      } finally {
        active = false;
      }
    };
    // The callback deliberately accepts no arguments and does not resolve a handle.
    context.commands.registerCommand(COMMAND, () => {
      void open();
    });
    void context.ui
      .registerContextMenuAction(
        "AudioTrack",
        "Ableton modal-only proof…",
        COMMAND
      )
      .then(
        () => {
          ready = true;
          report("activation_ready");
        },
        () => report("activation_failed")
      );
  } catch {
    report("activation_failed");
  }
}
