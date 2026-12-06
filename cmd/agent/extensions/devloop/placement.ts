import type { ExtensionUIContext, KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, getKeybindings, type TUI } from "@earendil-works/pi-tui";
import type { Keyboard, KeyboardReach } from "./keyboard.ts";
import type { DevloopWindow } from "./window.ts";

const MIN_COLUMNS = 28;

const BELOW_THE_EDITOR = "devloop";

export type PlacementUi = Pick<ExtensionUIContext, "custom" | "setWidget">;

type Open = (tui: TUI, theme: Theme, keybindings: Pick<KeybindingsManager, "matches">) => DevloopWindow;

type Hide = () => void;

type Look = { focus: boolean; width: number; keyboard: Keyboard };

export type Place = (ui: PlacementUi, open: Open, look: Look) => Hide;

type FocusTracking = TUI & { getFocusedComponent(): Component | null };

function throughTheEditorsFocus(tui: FocusTracking, window: DevloopWindow): KeyboardReach {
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

export const floating: Place = (ui, open, { focus, width, keyboard }) => {
  let hide: Hide = () => {};
  ui.custom<void>(
    (tui, theme, keybindings, done) => {
      hide = () => done(undefined);
      return open(tui, theme, keybindings);
    },
    {
      overlay: true,
      overlayOptions: { anchor: "top-right", width: `${width}%`, minWidth: MIN_COLUMNS, nonCapturing: true },
      onHandle: (handle) => {
        keyboard.reachedThrough(handle);
        if (focus) keyboard.take();
      },
    },
  );
  return () => hide();
};

export const belowTheEditor: Place = (ui, open, { focus, keyboard }) => {
  ui.setWidget(
    BELOW_THE_EDITOR,
    (tui, theme) => {
      const window = open(tui, theme, getKeybindings());
      keyboard.reachedThrough(throughTheEditorsFocus(tui as FocusTracking, window));
      if (focus) keyboard.take();
      return window;
    },
    { placement: "belowEditor" },
  );
  return () => {
    if (keyboard.isHeld()) keyboard.giveBack();
    ui.setWidget(BELOW_THE_EDITOR, undefined);
  };
};
