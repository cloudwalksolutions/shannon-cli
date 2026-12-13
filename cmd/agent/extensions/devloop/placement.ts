import type {
  ExtensionUIContext,
  KeybindingsManager,
  Theme,
} from "@earendil-works/pi-coding-agent";
import { type Component, getKeybindings, type TUI } from "@earendil-works/pi-tui";
import type { FocusHandle, Keyboard } from "./keyboard.ts";
import type { DevloopWindow } from "./window.ts";

const MIN_COLUMNS = 28;

const WIDGET_KEY = "devloop";

export type PlacementUi = Pick<ExtensionUIContext, "custom" | "setWidget">;

type BuildWindow = (
  tui: TUI,
  theme: Theme,
  keybindings: Pick<KeybindingsManager, "matches">,
) => DevloopWindow;

type Hide = () => void;

type PlacementOptions = { focus: boolean; width: number; keyboard: Keyboard };

export type Place = (ui: PlacementUi, buildWindow: BuildWindow, options: PlacementOptions) => Hide;

type FocusableTui = TUI & { getFocusedComponent(): Component | null };

function buildFocusHandle(tui: FocusableTui, window: DevloopWindow): FocusHandle {
  let previousFocus: Component | null = null;
  const isFocused = () => tui.getFocusedComponent() === window;
  return {
    isFocused,
    focus: () => {
      if (!isFocused()) previousFocus = tui.getFocusedComponent();
      tui.setFocus(window);
    },
    unfocus: () => tui.setFocus(previousFocus),
  };
}

export const placeFloating: Place = (ui, buildWindow, { focus, width, keyboard }) => {
  let hide: Hide = () => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      hide = () => done(undefined);
      return buildWindow(tui, theme, keybindings);
    },
    {
      overlay: true,
      overlayOptions: {
        anchor: "top-right",
        width: `${width}%`,
        minWidth: MIN_COLUMNS,
        nonCapturing: true,
      },
      onHandle: (handle) => {
        keyboard.attach(handle, { focus });
      },
    },
  );
  return () => hide();
};

export const placeBelowEditor: Place = (ui, buildWindow, { focus, keyboard }) => {
  ui.setWidget(
    WIDGET_KEY,
    (tui, theme) => {
      const window = buildWindow(tui, theme, getKeybindings());
      keyboard.attach(buildFocusHandle(tui as FocusableTui, window), { focus });
      return window;
    },
    { placement: "belowEditor" },
  );
  return () => {
    keyboard.unfocus();
    ui.setWidget(WIDGET_KEY, undefined);
  };
};
