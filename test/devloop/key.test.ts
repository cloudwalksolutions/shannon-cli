import { describe, expect, it } from "vitest";
import { KeysInARow, needsExtendedKeys } from "../../cmd/agent/extensions/devloop/key.ts";

describe("KeysInARow", () => {
  it("is typed whole only when its keys come one after the other, starting over after any other key", () => {
    const lg = new KeysInARow("lg");
    const typing = (...keys: string[]) => keys.map((key) => lg.typed(key));

    expect(typing("l", "g", "l", "l", "g", "g", "l", "g")).toEqual([
      "part",
      "whole",
      "part",
      "no",
      "no",
      "no",
      "part",
      "whole",
    ]);
  });

  it("takes a capital letter as that letter typed with shift, and not as the small one", () => {
    const typed = (key: string) => new KeysInARow("L").typed(key);

    expect([typed("L"), typed("l")]).toEqual(["whole", "no"]);
  });

  it("takes a chord or a named key as one key", () => {
    const typedOnce = (setting: string, key: string) => new KeysInARow(setting).typed(key);

    expect([typedOnce("space", " "), typedOnce("alt+g", "\x1bg"), typedOnce("space", "s")]).toEqual([
      "whole",
      "whole",
      "no",
    ]);
  });
});

describe("needsExtendedKeys", () => {
  it("is true for keys a plain terminal has no bytes for, such as ctrl with punctuation or with shift", () => {
    const needing = ["ctrl+,", "ctrl+1", "ctrl+shift+p", "super+k"];
    const plain = ["ctrl+q", "ctrl+space", "ctrl+\\", "ctrl+-", "alt+o", "f5", "lg", ">"];

    expect([needing.map(needsExtendedKeys), plain.map(needsExtendedKeys)]).toEqual([
      needing.map(() => true),
      plain.map(() => false),
    ]);
  });
});
