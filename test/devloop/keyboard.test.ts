import { describe, expect, it } from "vitest";
import { Keyboard } from "../../cmd/agent/extensions/devloop/keyboard.ts";

function aPlaceToHoldItFrom() {
  let focused = false;
  return { focus: () => (focused = true), unfocus: () => (focused = false), isFocused: () => focused };
}

describe("Keyboard", () => {
  it("is taken and given back through the place the panels are shown in", () => {
    const keyboard = new Keyboard();
    keyboard.reachedThrough(aPlaceToHoldItFrom(), { take: false });
    const atFirst = keyboard.isHeld();

    keyboard.take();
    const taken = keyboard.isHeld();
    keyboard.giveBack();

    expect({ atFirst, taken, givenBack: keyboard.isHeld() }).toEqual({ atFirst: false, taken: true, givenBack: false });
  });

  it("is not held, and taking it does nothing, before the panels are shown anywhere", () => {
    const keyboard = new Keyboard();

    keyboard.take();

    expect(keyboard.isHeld()).toBe(false);
  });

  it("is no longer held once the place it was taken through is gone", () => {
    const keyboard = new Keyboard();
    keyboard.reachedThrough(aPlaceToHoldItFrom(), { take: true });

    keyboard.reachedThroughNothing();

    expect(keyboard.isHeld()).toBe(false);
  });

  it("is reached through the newest place once the panels are shown somewhere else", () => {
    const keyboard = new Keyboard();
    const before = aPlaceToHoldItFrom();
    const now = aPlaceToHoldItFrom();
    keyboard.reachedThrough(before, { take: false });

    keyboard.reachedThrough(now, { take: true });

    expect([before.isFocused(), now.isFocused()]).toEqual([false, true]);
  });

  it("gives nothing back while it is not held, so whatever holds the keyboard keeps it", () => {
    const keyboard = new Keyboard();
    let unfocused = 0;
    keyboard.reachedThrough({ ...aPlaceToHoldItFrom(), unfocus: () => unfocused++ }, { take: false });

    keyboard.giveBack();

    expect(unfocused).toBe(0);
  });
});
