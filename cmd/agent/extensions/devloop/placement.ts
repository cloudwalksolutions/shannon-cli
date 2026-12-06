import type { ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, getKeybindings, type TUI } from "@earendil-works/pi-tui";
import type { Config } from "./config.ts";
import type { DevloopWindow } from "./window.ts";

const MIN_COLUMNS = 28;

const BELOW_THE_EDITOR = "devloop";

export type PlacementUi = Pick<ExtensionUIContext, "custom" | "setWidget">;

type Open = (tui: TUI, theme: Theme, keybindings: Pick<KeybindingsManager, "matches">) => DevloopWindow;

type Hide = () => void;

type Place = (ui: PlacementUi, open: Open, look: { focus: boolean; width: number }) => Hide;

type FocusTracking = TUI & { getFocusedComponent(): Component | null };

function keyboardOf(tui: FocusTracking, window: DevloopWindow): NonNullable<DevloopWindow["handle"]> {
  let before: Component | null = null;
  const isFocused = () => tui.getFocusedComponent() === window;
  return {
    isFocused,
    focus: () => {
      if (!isFocused()) before = tui.getFocusedComponent();
      tui.setFocus(window);
    },
    unfocus: () => tui.setFocus(before),
  };
}

const floating: Place = (ui, open, { focus, width }) => {
  let window: DevloopWindow | undefined;
  let hide: Hide = () => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      window = open(tui, theme, keybindings);
      hide = () => done(undefined);
      return window;
    },
    {
      overlay: true,
      overlayOptions: { anchor: "top-right", width: `${width}%`, minWidth: MIN_COLUMNS, nonCapturing: true },
      onHandle: (handle) => {
        if (window) window.handle = handle;
        if (focus) handle.focus();
      },
    },
  );
  return () => hide();
};

const belowTheEditor: Place = (ui, open, { focus }) => {
  let window: DevloopWindow | undefined;
  ui.setWidget(
    BELOW_THE_EDITOR,
    (tui, theme) => {
      window = open(tui, theme, getKeybindings());
      window.handle = keyboardOf(tui as FocusTracking, window);
      if (focus) window.handle.focus();
      return window;
    },
    { placement: "belowEditor" },
  );
  return () => {
    const handle = window?.handle;
    if (handle?.isFocused()) handle.unfocus();
    ui.setWidget(BELOW_THE_EDITOR, undefined);
  };
};

export const PLACEMENTS: Record<Config["dock"]["mode"], { place: Place; hasWidth: boolean }> = {
  float: { place: floating, hasWidth: true },
  vertical: { place: floating, hasWidth: true },
  horizontal: { place: belowTheEditor, hasWidth: false },
};
