import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { Exec } from "./command.ts";
import { isExtendedKey } from "./key.ts";

type KeySupport = { kittyProtocolActive: boolean; modifyOtherKeysActive?: boolean };

const PROBE_WIDGET_KEY = "devloop-terminal";

export function probeTerminal(ui: Pick<ExtensionUIContext, "setWidget">): Promise<KeySupport> {
  return new Promise((resolve) => {
    ui.setWidget(PROBE_WIDGET_KEY, (tui) => {
      resolve(tui.terminal as KeySupport);
      queueMicrotask(() => ui.setWidget(PROBE_WIDGET_KEY, undefined));
      return { render: () => [], invalidate: () => {} };
    });
  });
}

export function formatUnsentKeysAdvice(
  unsent: [action: string, key: string][],
  toggleKey: string,
  isInTmux: boolean,
): string {
  const named = unsent.map(([action, key]) => `${key} (keys.${action})`).join(", ");
  const fix = isInTmux
    ? "Add `set -g extended-keys on` and `set -g extended-keys-format csi-u` to ~/.tmux.conf and restart tmux"
    : "Turn on extended keys in the terminal";
  return `This terminal does not send ${named}. ${fix}, or set another key in your devloop.json. Meanwhile ${toggleKey} shows the panels and a click gives them the keyboard.`;
}

type Ui = Pick<ExtensionUIContext, "setWidget" | "notify">;

export async function warnOfUnsentKeys(
  ui: Ui,
  keys: Record<string, string>,
  tmux?: Exec,
): Promise<void> {
  const unsent = Object.entries(keys).filter(([, key]) => isExtendedKey(key));
  if (!unsent.length || (await hasExtendedKeys(await probeTerminal(ui), tmux))) return;
  ui.notify(formatUnsentKeysAdvice(unsent, keys.toggle, tmux !== undefined), "warning");
}

const TMUX_EXTENDED_KEYS_ON = ["on", "always"];

export async function hasExtendedKeys(terminal: KeySupport, tmux?: Exec): Promise<boolean> {
  if (terminal.kittyProtocolActive) return true;
  if (!tmux) return terminal.modifyOtherKeysActive === true;
  const setting = await tmux("tmux", ["show", "-gv", "extended-keys"]);
  return TMUX_EXTENDED_KEYS_ON.includes(setting.stdout.trim());
}
