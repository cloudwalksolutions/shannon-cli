import type { Config } from "./config.ts";
import {
  FITTED_STACK_LAYOUT,
  FULL_HEIGHT_STACK_LAYOUT,
  type Layout,
  SIDE_BY_SIDE_LAYOUT,
} from "./layout.ts";
import { type Place, placeBelowEditor, placeFloating } from "./placement.ts";

type ModeName = Config["dock"]["mode"];

export type DockMode = { name: ModeName; layout: Layout; place: Place; resizable: boolean };

const MODES_BY_NAME: Record<ModeName, Omit<DockMode, "name">> = {
  float: { layout: FITTED_STACK_LAYOUT, place: placeFloating, resizable: true },
  vertical: { layout: FULL_HEIGHT_STACK_LAYOUT, place: placeFloating, resizable: true },
  horizontal: { layout: SIDE_BY_SIDE_LAYOUT, place: placeBelowEditor, resizable: false },
};

export const DOCK_MODES: DockMode[] = (Object.keys(MODES_BY_NAME) as ModeName[]).map((name) => ({
  name,
  ...MODES_BY_NAME[name],
}));

export const findDockMode = (name: ModeName): DockMode =>
  DOCK_MODES.find((mode) => mode.name === name) as DockMode;

export const findNextDockMode = (mode: DockMode): DockMode =>
  DOCK_MODES[(DOCK_MODES.indexOf(mode) + 1) % DOCK_MODES.length];
