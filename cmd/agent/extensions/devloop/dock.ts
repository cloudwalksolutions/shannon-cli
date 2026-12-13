import type { KeybindingsManager, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import type { Config } from "./config.ts";
import { DOCK_MODES, type DockMode, findDockMode, findNextDockMode } from "./dock-mode.ts";
import { matchKeys, type Shortcut } from "./key.ts";
import { Keyboard } from "./keyboard.ts";
import type { Panel } from "./panel.ts";
import type { PlacementUi } from "./placement.ts";
import { formatChoices } from "./text.ts";
import { clampWidth, narrow, widen } from "./width.ts";
import { DevloopWindow } from "./window.ts";

export type DockUi = PlacementUi;

type ModeName = DockMode["name"];

export type DockCommand = { keys: string; label: string; act(): void };

export type DockOptions = {
  mode?: ModeName;
  onMode(mode: ModeName): void;
  showKeys(title: string, text: string): void;
  width: number;
  onWidth(width: number): void;
  hidden?: string[];
  onHidden(names: string[]): void;
  keys: Config["keys"];
  commands: DockCommand[];
  panels: Panel[];
};

function alignInTwoColumns(rows: string[][]): string {
  const widest = Math.max(...rows.map(([first]) => first.length));
  return rows.map(([first, second]) => `${first.padEnd(widest + 2)}${second}`).join("\n");
}

type DockAction = {
  key: Exclude<keyof Config["keys"], "gitApp">;
  label: string;
  description: string;
  act(dock: Dock): void;
};

export const DOCK_ACTIONS: DockAction[] = [
  {
    key: "focus",
    label: "hide the panels",
    description: "Move the keyboard to devloop's panels, or hide them",
    act: (dock) => dock.focus(),
  },
  {
    key: "toggle",
    label: "hide the panels",
    description: "Show or hide devloop's PR, runs, tests and programs panels",
    act: (dock) => dock.toggle(),
  },
  {
    key: "narrower",
    label: "narrower or wider",
    description: "Make devloop's panels narrower",
    act: (dock) => dock.narrow(),
  },
  {
    key: "wider",
    label: "narrower or wider",
    description: "Make devloop's panels wider",
    act: (dock) => dock.widen(),
  },
  {
    key: "mode",
    label: formatChoices(DOCK_MODES.map((mode) => mode.name)),
    description: "Change where devloop's panels sit",
    act: (dock) => dock.switchToNextMode(),
  },
  {
    key: "hide",
    label: "hide this panel",
    description: "Hide the panel that has the keyboard",
    act: (dock) => dock.hidePanel(),
  },
  {
    key: "showAll",
    label: "show hidden panels",
    description: "Show every hidden panel again",
    act: (dock) => dock.showAllPanels(),
  },
];

export class Dock {
  private window?: DevloopWindow;
  private hide?: () => void;
  private width: number;
  private mode: DockMode;
  private readonly keyboard = new Keyboard();
  private readonly hidden = new Set<Panel>();
  private readonly commands: Shortcut[];

  constructor(
    private readonly ui: DockUi,
    private readonly options: DockOptions,
  ) {
    this.width = clampWidth(options.width);
    this.mode = options.mode ? findDockMode(options.mode) : DOCK_MODES[0];
    this.restoreHidden(options.hidden ?? []);
    this.commands = [...this.buildOwnCommands(), ...options.commands].map(
      ({ keys, label, act }) => ({
        triggers: [matchKeys(keys)],
        label,
        act,
      }),
    );
  }

  redraw(): void {
    this.window?.redraw();
  }

  toggle(): void {
    if (this.window) this.close();
    else this.show(false);
  }

  focus(): void {
    if (this.keyboard.isFocused()) this.close();
    else if (this.window) this.keyboard.focus();
    else this.show(true);
  }

  narrow(): void {
    this.setWidth(narrow(this.width));
  }

  widen(): void {
    this.setWidth(widen(this.width));
  }

  setWidth(width: number): void {
    if (!this.mode.resizable) return;
    this.width = clampWidth(width);
    this.options.onWidth(this.width);
    this.reopen();
  }

  hidePanel(): void {
    const hidden = this.window?.hideFocusedPanel();
    if (hidden) this.hidden.add(hidden);
    if (this.window?.isEmpty) {
      this.hidden.clear();
      this.close();
    }
    this.reportHidden();
  }

  showAllPanels(): void {
    if (this.hidden.size === 0) return;
    this.hidden.clear();
    this.reportHidden();
    const focus = this.keyboard.isFocused();
    this.close();
    this.show(focus);
  }

  private restoreHidden(names: string[]): void {
    const { panels } = this.options;
    for (const panel of panels) if (names.includes(panel.name)) this.hidden.add(panel);
    if (this.hidden.size === panels.length) this.hidden.clear();
  }

  private reportHidden(): void {
    this.options.onHidden([...this.hidden].map((panel) => panel.name));
  }

  switchToNextMode(): void {
    this.mode = findNextDockMode(this.mode);
    this.options.onMode(this.mode.name);
    this.reopen();
  }

  private reopen(): void {
    const { window } = this;
    if (!window) return;
    const focus = this.keyboard.isFocused();
    this.hide?.();
    this.show(focus, window);
  }

  close(): void {
    this.window?.stopSpinner();
    this.hide?.();
    this.keyboard.detach();
    this.window = undefined;
    this.hide = undefined;
  }

  private buildOwnCommands(): DockCommand[] {
    return DOCK_ACTIONS.map(({ key, label, act }) => ({
      keys: this.options.keys[key],
      label,
      act: () => act(this),
    }));
  }

  private buildWindow(
    tui: TUI,
    theme: Theme,
    keybindings: Pick<KeybindingsManager, "matches">,
  ): DevloopWindow {
    const shown = this.options.panels.filter((panel) => !this.hidden.has(panel));
    return new DevloopWindow(tui, theme, keybindings, shown, {
      resizeTo: (width) => this.setWidth(width),
      commands: this.commands,
      focusKey: this.options.keys.focus,
      readMode: () => this.mode,
      keyboard: this.keyboard,
      showKeys: (title, keys) => this.options.showKeys(`${title} keys`, alignInTwoColumns(keys)),
    });
  }

  private show(focus: boolean, existingWindow?: DevloopWindow): void {
    const buildWindow = (...args: Parameters<Dock["buildWindow"]>) => {
      this.window = existingWindow ?? this.buildWindow(...args);
      return this.window;
    };
    this.hide = this.mode.place(this.ui, buildWindow, {
      focus,
      width: this.width,
      keyboard: this.keyboard,
    });
  }
}
