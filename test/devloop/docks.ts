import { Dock, type DockOptions } from "../../cmd/agent/extensions/devloop/dock.ts";
import { fakeUi, stubPanel } from "./doubles.ts";

export type DockGiven = Omit<DockOptions, "commands"> & { gitApp(): void };

export const options: DockGiven = {
  width: 35,
  onWidth: () => {},
  onHidden: () => {},
  onMode: () => {},
  showKeys: () => {},
  keys: {
    toggle: "alt+o",
    focus: "alt+n",
    narrower: "alt+,",
    wider: "alt+.",
    gitApp: "alt+g",
    mode: "alt+m",
    hide: "alt+h",
    showAll: "alt+s",
  },
  gitApp: () => {},
  panels: [stubPanel("PRs"), stubPanel("Runs")],
};

export function buildDock(ui: ReturnType<typeof fakeUi>, given: Partial<DockGiven> = {}) {
  const { gitApp, ...rest } = { ...options, ...given };
  return new Dock(ui, {
    ...rest,
    commands: [{ keys: rest.keys.gitApp, label: "lazygit", act: gitApp }],
  });
}

export const waitForOverlayHandle = () => Promise.resolve();

export function openDock(how: "toggle" | "focus", given: Partial<DockGiven> = {}) {
  const ui = fakeUi();
  const dock = buildDock(ui, given);
  dock[how]();
  return { ui, dock, press: ui.type };
}
