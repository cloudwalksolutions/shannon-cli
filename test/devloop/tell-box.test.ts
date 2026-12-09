import { CURSOR_MARKER, stripTerminalSequences } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";
import { TellBox, type Told } from "../../cmd/agent/extensions/devloop/tell-box.ts";
import { literalKeybindings, stubPaint } from "./doubles.ts";

function openTellBox(report = "Test runner jest failed") {
  const answers: (Told | undefined)[] = [];
  const box = new TellBox(stubPaint, literalKeybindings, report, (told) => answers.push(told));
  return { box, answers };
}

describe("TellBox", () => {
  it("gives nothing when it is closed with escape", () => {
    const { box, answers } = openTellBox();

    box.handleInput("tui.select.cancel");

    expect(answers).toEqual([undefined]);
  });

  it("gives no context, to be sent when the agent is free, on enter with nothing typed", () => {
    const { box, answers } = openTellBox();

    box.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery: "whenFree" }]);
  });

  it("gives what was typed as the context", () => {
    const { box, answers } = openTellBox();

    for (const key of "it broke after the merge") box.handleInput(key);
    box.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "it broke after the merge", delivery: "whenFree" }]);
  });

  it.each([
    [1, "interrupt"],
    [2, "nextMessage"],
    [3, "whenFree"],
  ])("gives, after tab %i times, the delivery %s", (tabs, delivery) => {
    const { box, answers } = openTellBox();

    for (let pressed = 0; pressed < tabs; pressed++) box.handleInput("\t");
    box.handleInput("tui.select.confirm");

    expect(answers).toEqual([{ context: "", delivery }]);
  });

  it("places the terminal's cursor on the context line while it holds the keyboard", () => {
    const { box } = openTellBox("jest failed");

    box.focused = true;

    expect(box.render(48).findIndex((line) => line.includes(CURSOR_MARKER))).toBe(3);
  });

  it("shows the report wrapped to its width, a line for context, and which delivery is chosen", () => {
    const { box } = openTellBox("Test runner jest failed: npm test exited with 1");

    box.handleInput("\t");

    expect(box.render(48).map(stripTerminalSequences)).toEqual([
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
