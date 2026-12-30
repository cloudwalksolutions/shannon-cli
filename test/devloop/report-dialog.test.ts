import { CURSOR_MARKER, stripTerminalSequences } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { ReportDialog, type Told } from "../../cmd/agent/extensions/devloop/report-dialog.ts";
import { literalKeybindings, stubPaint } from "./doubles.ts";

function openReportDialog(report = "Test runner jest failed") {
  const answers: (Told | undefined)[] = [];
  const dialog = new ReportDialog(stubPaint, literalKeybindings, report, (told) =>
    answers.push(told),
  );
  return { dialog, answers };
}

describe("the dialog that sends a report to the agent", () => {
  it("cancels on escape", () => {
    const { dialog, answers } = openReportDialog();

    dialog.handleInput("tui.select.cancel");

    expect(answers).toEqual([undefined]);
  });

  it("sends when free, with no context, on enter alone", () => {
    const { dialog, answers } = openReportDialog();

    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery: "whenFree" }]);
  });

  it("sends what was typed as context", () => {
    const { dialog, answers } = openReportDialog();

    for (const key of "it broke after the merge") dialog.handleInput(key);
    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "it broke after the merge", delivery: "whenFree" }]);
  });

  it.each([
    [1, "interrupt"],
    [2, "nextMessage"],
    [3, "whenFree"],
  ])("after %i tabs, picks %s", (tabs, delivery) => {
    const { dialog, answers } = openReportDialog();

    for (let pressed = 0; pressed < tabs; pressed++) dialog.handleInput("\t");
    dialog.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery }]);
  });

  it("puts the cursor on the context line", () => {
    const { dialog } = openReportDialog("jest failed");

    dialog.focused = true;

    expect(dialog.render(48).findIndex((line) => line.includes(CURSOR_MARKER))).toBe(3);
  });

  it("shows the report, a context line and the chosen delivery", () => {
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
