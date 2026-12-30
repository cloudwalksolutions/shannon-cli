import { describe, expect, it } from "vitest";
import {
  isExtendedKey,
  KeySequence,
  matchBinding,
  matchKeys,
  Shortcuts,
} from "../../cmd/agent/extensions/devloop/key.ts";
import { literalKeybindings } from "./doubles.ts";

describe("keys typed one after another", () => {
  it("is typed whole only when its keys come one after the other, starting over after any other key", () => {
    const lg = new KeySequence("lg");
    const matchAll = (...keys: string[]) => keys.map((key) => lg.match(key));

    expect(matchAll("l", "g", "l", "l", "g", "g", "l", "g")).toEqual([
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
    const match = (key: string) => new KeySequence("L").match(key);

    expect([match("L"), match("l")]).toEqual(["whole", "no"]);
  });

  it("takes a chord or a named key as one key", () => {
    const matchOnce = (setting: string, key: string) => new KeySequence(setting).match(key);

    expect([matchOnce("space", " "), matchOnce("alt+g", "\x1bg"), matchOnce("space", "s")]).toEqual(
      ["whole", "whole", "no"],
    );
  });
});

describe("a panel's shortcuts", () => {
  function buildShortcuts() {
    const did: string[] = [];
    const record = (what: string) => () => did.push(what);
    const table = new Shortcuts([
      { triggers: [matchKeys("gg")], label: "first or last row", act: record("top") },
      { triggers: [matchKeys("G")], label: "first or last row", act: record("bottom") },
      {
        triggers: [matchKeys("j"), matchBinding(literalKeybindings, "tui.select.down")],
        label: "row below",
        act: record("down"),
      },
      {
        triggers: [matchBinding(literalKeybindings, "tui.select.cancel", "esc")],
        label: "back to the chat",
        act: record("back"),
      },
    ]);
    return { did, table, type: (...keys: string[]) => keys.map((key) => table.handleInput(key)) };
  }

  it("does what the key typed is for, and says the key was its own", () => {
    const { did, type } = buildShortcuts();

    expect({ taken: type("j", "z"), did }).toEqual({ taken: [true, false], did: ["down"] });
  });

  it("does what keys typed in a row are for once the last is typed, taking each of them", () => {
    const { did, type } = buildShortcuts();

    expect({ taken: type("g", "g"), did }).toEqual({ taken: [true, true], did: ["top"] });
  });

  it("starts keys typed in a row over after any other key, one of its own or not", () => {
    const { did, type } = buildShortcuts();

    type("g", "j", "g", "z", "g");

    expect(did).toEqual(["down"]);
  });

  it("does what a key the user has bound is for, whatever that key is", () => {
    const { did, type } = buildShortcuts();

    type("tui.select.down", "tui.select.cancel");

    expect(did).toEqual(["down", "back"]);
  });

  it("lists its keys by what they do, in the order given, naming a bound key only where it has a name", () => {
    expect(buildShortcuts().table.listHelp()).toEqual([
      ["gg G", "first or last row"],
      ["j", "row below"],
      ["esc", "back to the chat"],
    ]);
  });
});

describe("a key a plain terminal cannot send", () => {
  it("is true for keys a plain terminal has no bytes for, such as ctrl with punctuation or with shift", () => {
    const extended = ["ctrl+,", "ctrl+1", "ctrl+shift+p", "super+k"];
    const plain = ["ctrl+q", "ctrl+space", "ctrl+\\", "ctrl+-", "alt+o", "f5", "lg", ">"];

    expect([extended.map(isExtendedKey), plain.map(isExtendedKey)]).toEqual([
      extended.map(() => true),
      plain.map(() => false),
    ]);
  });
});
