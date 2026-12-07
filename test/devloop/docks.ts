import { Dock, type DockOptions } from "../../cmd/agent/extensions/devloop/dock.ts";
import { fakeUi, stubPanel } from "./doubles.ts";

export type DockGiven = Omit<DockOptions, "commands"> & { lazygit(): void };

export const options: DockGiven = {
  width: 35,
  onWidth: () => {},
  onMode: () => {},
  showKeys: () => {},
  keys: { toggle: "alt+o", focus: "alt+n", narrower: "alt+,", wider: "alt+.", lazygit: "alt+g", mode: "alt+m" },
  lazygit: () => {},
  panels: [stubPanel("PRs"), stubPanel("Runs")],
};

export function newDock(ui: ReturnType<typeof fakeUi>, given: Partial<DockGiven> = {}) {
  const { lazygit, ...rest } = { ...options, ...given };
  return new Dock(ui, { ...rest, commands: [{ keys: rest.keys.lazygit, does: "lazygit", act: lazygit }] });
}

export const waitForTheOverlaysHandle = () => Promise.resolve();

export function openDock(how: "toggle" | "focus", given: Partial<DockGiven> = {}) {
  const ui = fakeUi();
  const dock = newDock(ui, given);
  dock[how]();
  return { ui, dock, press: (key: string) => ui.opened.at(-1)?.component.handleInput(key) };
}
