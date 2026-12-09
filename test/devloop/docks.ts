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

export function buildDock(ui: ReturnType<typeof fakeUi>, given: Partial<DockGiven> = {}) {
  const { lazygit, ...rest } = { ...options, ...given };
  return new Dock(ui, { ...rest, commands: [{ keys: rest.keys.lazygit, label: "lazygit", act: lazygit }] });
}

export const waitForOverlayHandle = () => Promise.resolve();

export function openDock(how: "toggle" | "focus", given: Partial<DockGiven> = {}) {
  const ui = fakeUi();
  const dock = buildDock(ui, given);
  dock[how]();
  return { ui, dock, press: ui.type };
}
