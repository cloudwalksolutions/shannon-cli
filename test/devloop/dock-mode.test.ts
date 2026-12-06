import { describe, expect, it } from "vitest";
import { DOCK_MODES, dockModeAfter, dockModeNamed } from "../../cmd/agent/extensions/devloop/dock-mode.ts";

describe("a dock mode", () => {
  it("is found by the name the settings give it", () => {
    expect(["float", "vertical", "horizontal"].map((name) => dockModeNamed(name as "float").name)).toEqual([
      "float",
      "vertical",
      "horizontal",
    ]);
  });

  it("is followed by the next one, the last by the first", () => {
    const followed = DOCK_MODES.map((mode) => [mode.name, dockModeAfter(mode).name]);

    expect(followed).toEqual([
      ["float", "vertical"],
      ["vertical", "horizontal"],
      ["horizontal", "float"],
    ]);
  });

  it("can be resized only where the panels have a width of their own", () => {
    expect(DOCK_MODES.filter((mode) => mode.resizable).map((mode) => mode.name)).toEqual(["float", "vertical"]);
  });
});
