import { type KeyId, matchesKey } from "@earendil-works/pi-tui";

const KEY_NAMES =
  "escape|esc|enter|return|tab|space|backspace|delete|insert|clear|home|end|pageUp|pageDown|up|down|left|right".split(
    "|",
  );

const NAMED_KEYS = `${KEY_NAMES.join("|")}|f1[0-2]?|f[2-9]`;

const ONE_KEY = new RegExp(`\\+|^(${NAMED_KEYS})$`);

const KEY_NAME = new RegExp(
  `^((ctrl|shift|alt|super)\\+)*(${NAMED_KEYS}|[a-z0-9\`\\-=[\\]\\\\;',./!@#$%^&*()_+|~{}:<>?])$`,
);

const CTRL_KEYS_ANY_TERMINAL_SENDS = /^([a-z]|space|[@[\\\]^_-])$/;

const FUNCTION_KEY = /^f\d+$/;

const modifiersOf = (key: string) => key.split("+").slice(0, -1);

export const typesNothingInTheChat = (key: KeyId) => modifiersOf(key).some(Boolean) || FUNCTION_KEY.test(key);

export function needsExtendedKeys(key: string): boolean {
  const modifiers = modifiersOf(key);
  if (modifiers.includes("super")) return true;
  if (!modifiers.includes("ctrl")) return false;
  return modifiers.includes("shift") || !CTRL_KEYS_ANY_TERMINAL_SENDS.test(key.split("+").at(-1) ?? "");
}

const withShiftIfCapital = (letter: string) => (/^[A-Z]$/.test(letter) ? `shift+${letter.toLowerCase()}` : letter);

export const keysOf = (setting: KeyId): KeyId[] =>
  ONE_KEY.test(setting) ? [setting] : ([...setting].map(withShiftIfCapital) as KeyId[]);

export class KeysInARow {
  private readonly keys: KeyId[];
  private at = 0;

  constructor(setting: string) {
    this.keys = keysOf(setting as KeyId);
  }

  typed(data: string): "whole" | "part" | "no" {
    const at = this.at;
    this.at = 0;
    if (!matchesKey(data, this.keys[at])) return "no";
    if (at + 1 === this.keys.length) return "whole";
    this.at = at + 1;
    return "part";
  }
}

export const MOVE_KEYS = { rowBelow: "j", rowAbove: "k", previousPanel: "h", nextPanel: "l" } as const;

export const REFRESH_KEY = "r";

type Typed = ReturnType<KeysInARow["typed"]>;

export type Trigger = { shown?: string; typed(data: string): Typed };

export function typing(setting: string): Trigger {
  const keys = new KeysInARow(setting);
  return { shown: setting, typed: (data) => keys.typed(data) };
}

type Keybindings = { matches(data: string, binding: never): boolean };

export function bound<Bindings extends Keybindings>(
  keybindings: Bindings,
  binding: Parameters<Bindings["matches"]>[1],
  shown?: string,
): Trigger {
  return { shown, typed: (data) => (keybindings.matches(data, binding) ? "whole" : "no") };
}

export type Shortcut = { on: Trigger[]; does: string; act(): void };

export class Shortcuts {
  constructor(private readonly shortcuts: Shortcut[]) {}

  typed(data: string): boolean {
    const each = this.shortcuts.map((shortcut) => ({ shortcut, typed: shortcut.on.map((on) => on.typed(data)) }));
    each.find(({ typed }) => typed.includes("whole"))?.shortcut.act();
    return each.some(({ typed }) => typed.some((one) => one !== "no"));
  }

  help(): string[][] {
    const done = [...new Set(this.shortcuts.map(({ does }) => does))];
    const shownFor = (does: string) =>
      this.shortcuts.filter((each) => each.does === does).flatMap(({ on }) => on.flatMap(({ shown }) => shown ?? []));
    return done.map((does) => [shownFor(does).join(" "), does]);
  }
}

export function findClash(setting: string, taken: string[]): string | undefined {
  const typed = keysOf(setting as KeyId);
  return taken.find((other) => {
    const others = keysOf(other as KeyId);
    const shared = Math.min(typed.length, others.length);
    return typed.slice(0, shared).join(" ") === others.slice(0, shared).join(" ");
  });
}

export function respellNamedKey(setting: string): string {
  const parts = setting.split("+");
  const last = parts.at(-1) ?? "";
  const asNamed = KEY_NAMES.find((name) => name.toLowerCase() === last.toLowerCase());
  const name = asNamed ?? (FUNCTION_KEY.test(last.toLowerCase()) ? last.toLowerCase() : undefined);
  if (name === undefined) return setting;
  return [...parts.slice(0, -1).map((modifier) => modifier.toLowerCase()), name].join("+");
}

export function isKey(setting: string): boolean {
  const modifiers = modifiersOf(setting);
  const keys = keysOf(setting as KeyId);
  const allKeys = keys.length > 0 && keys.every((typed) => KEY_NAME.test(typed));
  return allKeys && new Set(modifiers).size === modifiers.length;
}
