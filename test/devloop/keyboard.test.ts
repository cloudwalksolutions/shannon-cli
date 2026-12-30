import { describe, expect, it } from "vitest";
import { Keyboard } from "../../cmd/agent/extensions/devloop/keyboard.ts";

function buildFocusHandle() {
  let focused = false;
  return {
    focus: () => (focused = true),
    unfocus: () => (focused = false),
    isFocused: () => focused,
  };
}

describe("the keyboard the panels hold", () => {
  it("is taken and given back through the place the panels are shown in", () => {
    const keyboard = new Keyboard();
    keyboard.attach(buildFocusHandle(), { focus: false });
    const atFirst = keyboard.isFocused();

    keyboard.focus();
    const taken = keyboard.isFocused();
    keyboard.unfocus();

    expect({ atFirst, taken, givenBack: keyboard.isFocused() }).toEqual({
      atFirst: false,
      taken: true,
      givenBack: false,
    });
  });

  it("is not held, and taking it does nothing, before the panels are shown anywhere", () => {
    const keyboard = new Keyboard();

    keyboard.focus();

    expect(keyboard.isFocused()).toBe(false);
  });

  it("is no longer held once the place it was taken through is gone", () => {
    const keyboard = new Keyboard();
    keyboard.attach(buildFocusHandle(), { focus: true });

    keyboard.detach();

    expect(keyboard.isFocused()).toBe(false);
  });

  it("is reached through the newest place once the panels are shown somewhere else", () => {
    const keyboard = new Keyboard();
    const previous = buildFocusHandle();
    const current = buildFocusHandle();
    keyboard.attach(previous, { focus: false });

    keyboard.attach(current, { focus: true });

    expect([previous.isFocused(), current.isFocused()]).toEqual([false, true]);
  });

  it("gives nothing back while it is not held, so whatever holds the keyboard keeps it", () => {
    const keyboard = new Keyboard();
    let unfocused = 0;
    keyboard.attach({ ...buildFocusHandle(), unfocus: () => unfocused++ }, { focus: false });

    keyboard.unfocus();

    expect(unfocused).toBe(0);
  });
});
