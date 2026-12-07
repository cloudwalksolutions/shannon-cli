import type { Config } from "./config.ts";
import { type Layout, sideBySide, stackedFillingTheHeight, stackedToFit } from "./layout.ts";
import { belowTheEditor, floating, type Place } from "./placement.ts";

type Name = Config["dock"]["mode"];

export type DockMode = { name: Name; layout: Layout; place: Place; resizable: boolean };

const BY_NAME: Record<Name, Omit<DockMode, "name">> = {
  float: { layout: stackedToFit, place: floating, resizable: true },
  vertical: { layout: stackedFillingTheHeight, place: floating, resizable: true },
  horizontal: { layout: sideBySide, place: belowTheEditor, resizable: false },
};

export const DOCK_MODES: DockMode[] = (Object.keys(BY_NAME) as Name[]).map((name) => ({ name, ...BY_NAME[name] }));

export const dockModeNamed = (name: Name): DockMode => DOCK_MODES.find((mode) => mode.name === name) as DockMode;

export const dockModeAfter = (mode: DockMode): DockMode =>
  DOCK_MODES[(DOCK_MODES.indexOf(mode) + 1) % DOCK_MODES.length];
