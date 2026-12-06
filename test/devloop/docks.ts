import { Dock, type DockOptions } from "../../cmd/agent/extensions/devloop/dock.ts";
import { fakeUi, stubPanel } from "./doubles.ts";

export type DockGiven = DockOptions;

export const options: DockGiven = {
  width: 35,
  onWidth: () => {},
  onMode: () => {},
  showKeys: () => {},
  keys: { toggle: "alt+o", focus: "alt+n", narrower: "alt+,", wider: "alt+.", lazygit: "alt+g", mode: "alt+m" },
  lazygit: () => {},
  panels: () => [stubPanel("PRs"), stubPanel("Runs")],
};

export const newDock = (ui: ReturnType<typeof fakeUi>, given: Partial<DockGiven> = {}) =>
  new Dock(ui, { ...options, ...given });

export function openDock(how: "toggle" | "focus", given: Partial<DockGiven> = {}) {
  const ui = fakeUi();
  const dock = newDock(ui, given);
  dock[how]();
  return { ui, dock, press: (key: string) => ui.opened.at(-1)?.component.handleInput(key) };
}
