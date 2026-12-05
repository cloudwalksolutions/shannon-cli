import { describe, expect, it } from "vitest";
import { toggle } from "../../cmd/agent/extensions/devloop/toggle.ts";

describe("toggle", () => {
  it("starts as it is given, and reports each flip", () => {
    const flips: boolean[] = [];
    const tellAgent = toggle(true, (on) => flips.push(on));
    const atStart = tellAgent.isOn();

    tellAgent.flip();
    const flipped = tellAgent.isOn();
    tellAgent.flip();

    expect({ atStart, flipped, flips }).toEqual({ atStart: true, flipped: false, flips: [false, true] });
  });
});
