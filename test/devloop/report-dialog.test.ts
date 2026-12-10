import { CURSOR_MARKER, stripTerminalSequences } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { ReportDialog, type Told } from "../../cmd/agent/extensions/devloop/report-dialog.ts";
import { literalKeybindings, stubPaint } from "./doubles.ts";

function openReportDialog(report = "Test runner jest failed") {
  const answers: (Told | undefined)[] = [];
  const dialog = new ReportDialog(stubPaint, literalKeybindings, report, (told) => answers.push(told));
  return { dialog, answers };
}

describe("ReportDialog", () => {
  it("gives nothing when it is closed with escape", () => {
    const { dialog, answers } = openReportDialog();

    dialog.handleInput("tui.select.cancel");

    expect(answers).toEqual([undefined]);
  });

  it("gives no context, to be sent when the agent is free, on enter with nothing typed", () => {
    const { dialog, answers } = openReportDialog();

    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery: "whenFree" }]);
  });

  it("gives what was typed as the context", () => {
    const { dialog, answers } = openReportDialog();

    for (const key of "it broke after the merge") dialog.handleInput(key);
    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "it broke after the merge", delivery: "whenFree" }]);
  });

  it.each([
    [1, "interrupt"],
    [2, "nextMessage"],
    [3, "whenFree"],
  ])("gives, after tab %i times, the delivery %s", (tabs, delivery) => {
    const { dialog, answers } = openReportDialog();

    for (let pressed = 0; pressed < tabs; pressed++) dialog.handleInput("\t");
    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery }]);
  });

  it("places the terminal's cursor on the context line while it holds the keyboard", () => {
    const { dialog } = openReportDialog("jest failed");

    dialog.focused = true;

    expect(dialog.render(48).findIndex((line) => line.includes(CURSOR_MARKER))).toBe(3);
  });

  it("shows the report wrapped to its width, a line for context, and which delivery is chosen", () => {
    const { dialog } = openReportDialog("Test runner jest failed: npm test exited with 1");

    dialog.handleInput("\t");

    expect(dialog.render(48).map(stripTerminalSequences)).toEqual([
      "╭─ Tell the agent ─────────────────────────────╮",
      "│ Test runner jest failed: npm test exited     │",
      "│ with 1                                       │",
      "│                                              │",
      "│ > add context (optional)                     │",
      "│                                              │",
      "│ Send: when free [interrupt] next message     │",
      "╰─ enter send · tab change · esc cancel ───────╯",
    ]);
  });
});
