import type { Config } from "./config.ts";
import { type Layout, sideBySide, stackedFillingTheHeight, stackedToFit } from "./layout.ts";
import { belowTheEditor, floating, type Place } from "./placement.ts";

type Name = Config["dock"]["mode"];

export type DockMode = { name: Name; layout: Layout; place: Place; resizable: boolean };

export const DOCK_MODES: DockMode[] = [
  { name: "float", layout: stackedToFit, place: floating, resizable: true },
  { name: "vertical", layout: stackedFillingTheHeight, place: floating, resizable: true },
  { name: "horizontal", layout: sideBySide, place: belowTheEditor, resizable: false },
];

export const dockModeNamed = (name: Name): DockMode => DOCK_MODES.find((mode) => mode.name === name) ?? DOCK_MODES[0];

export const dockModeAfter = (mode: DockMode): DockMode =>
  DOCK_MODES[(DOCK_MODES.indexOf(mode) + 1) % DOCK_MODES.length];
