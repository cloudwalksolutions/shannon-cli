import { describe, expect, it } from "vitest";
import { bound, KeysInARow, needsExtendedKeys, Shortcuts, typing } from "../../cmd/agent/extensions/devloop/key.ts";
import { literalKeybindings } from "./doubles.ts";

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

describe("Shortcuts", () => {
  function shortcuts() {
    const did: string[] = [];
    const doing = (what: string) => () => did.push(what);
    const table = new Shortcuts([
      { on: [typing("gg")], does: "first or last row", act: doing("top") },
      { on: [typing("G")], does: "first or last row", act: doing("bottom") },
      { on: [typing("j"), bound(literalKeybindings, "tui.select.down")], does: "row below", act: doing("down") },
      { on: [bound(literalKeybindings, "tui.select.cancel", "esc")], does: "back to the chat", act: doing("back") },
    ]);
    return { did, table, type: (...keys: string[]) => keys.map((key) => table.typed(key)) };
  }

  it("does what the key typed is for, and says the key was its own", () => {
    const { did, type } = shortcuts();

    expect({ taken: type("j", "z"), did }).toEqual({ taken: [true, false], did: ["down"] });
  });

  it("does what keys typed in a row are for once the last is typed, taking each of them", () => {
    const { did, type } = shortcuts();

    expect({ taken: type("g", "g"), did }).toEqual({ taken: [true, true], did: ["top"] });
  });

  it("starts keys typed in a row over after any other key, one of its own or not", () => {
    const { did, type } = shortcuts();

    type("g", "j", "g", "z", "g");

    expect(did).toEqual(["down"]);
  });

  it("does what a key the user has bound is for, whatever that key is", () => {
    const { did, type } = shortcuts();

    type("tui.select.down", "tui.select.cancel");

    expect(did).toEqual(["down", "back"]);
  });

  it("lists its keys by what they do, in the order given, naming a bound key only where it has a name", () => {
    expect(shortcuts().table.help()).toEqual([
      ["gg G", "first or last row"],
      ["j", "row below"],
      ["esc", "back to the chat"],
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
