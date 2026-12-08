import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { Exec } from "./command.ts";
import { needsExtendedKeys } from "./key.ts";

type KeySupport = { kittyProtocolActive: boolean; modifyOtherKeysActive?: boolean };

const PROBE = "devloop-terminal";

export function probeTerminal(ui: Pick<ExtensionUIContext, "setWidget">): Promise<KeySupport> {
  return new Promise((resolve) => {
    ui.setWidget(PROBE, (tui) => {
      resolve(tui.terminal as KeySupport);
      queueMicrotask(() => ui.setWidget(PROBE, undefined));
      return { render: () => [], invalidate: () => {} };
    });
  });
}

export function adviseOnUnsentKeys(
  unsent: [action: string, key: string][],
  toggleKey: string,
  inTmux: boolean,
): string {
  const named = unsent.map(([action, key]) => `${key} (keys.${action})`).join(", ");
  const fix = inTmux
    ? "Add `set -g extended-keys on` to ~/.tmux.conf and restart tmux"
    : "Turn on extended keys in the terminal";
  return `This terminal does not send ${named}. ${fix}, or set another key in your devloop.json. Meanwhile ${toggleKey} shows the panels and a click gives them the keyboard.`;
}

type Ui = Pick<ExtensionUIContext, "setWidget" | "notify">;

export async function warnOfKeysThatCannotArrive(ui: Ui, keys: Record<string, string>, tmux?: Exec): Promise<void> {
  const unsent = Object.entries(keys).filter(([, key]) => needsExtendedKeys(key));
  if (!unsent.length || (await sendsExtendedKeys(await probeTerminal(ui), tmux))) return;
  ui.notify(adviseOnUnsentKeys(unsent, keys.toggle, tmux !== undefined), "warning");
}

const TMUX_PASSES_THEM_ON = ["on", "always"];

export async function sendsExtendedKeys(terminal: KeySupport, tmux?: Exec): Promise<boolean> {
  if (terminal.kittyProtocolActive) return true;
  if (!tmux) return terminal.modifyOtherKeysActive === true;
  const setting = await tmux("tmux", ["show", "-gv", "extended-keys"]);
  return TMUX_PASSES_THEM_ON.includes(setting.stdout.trim());
}
