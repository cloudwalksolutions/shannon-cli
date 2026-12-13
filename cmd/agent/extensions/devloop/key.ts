import { type KeyId, matchesKey } from "@earendil-works/pi-tui";

const KEY_NAMES =
  "escape|esc|enter|return|tab|space|backspace|delete|insert|clear|home|end|pageUp|pageDown|up|down|left|right".split(
    "|",
  );

const NAMED_KEYS = `${KEY_NAMES.join("|")}|f1[0-2]?|f[2-9]`;

const SINGLE_KEY = new RegExp(`\\+|^(${NAMED_KEYS})$`);

const VALID_KEY = new RegExp(
  `^((ctrl|shift|alt|super)\\+)*(${NAMED_KEYS}|[a-z0-9\`\\-=[\\]\\\\;',./!@#$%^&*()_+|~{}:<>?])$`,
);

const BASIC_CTRL_KEYS = /^([a-z]|space|[@[\\\]^_-])$/;

const FUNCTION_KEY = /^f\d+$/;

const listModifiers = (key: string) => key.split("+").slice(0, -1);

export const isNonPrintingKey = (key: KeyId) =>
  listModifiers(key).some(Boolean) || FUNCTION_KEY.test(key);

export function isExtendedKey(key: string): boolean {
  const modifiers = listModifiers(key);
  if (modifiers.includes("super")) return true;
  if (!modifiers.includes("ctrl")) return false;
  return modifiers.includes("shift") || !BASIC_CTRL_KEYS.test(key.split("+").at(-1) ?? "");
}

const addShiftToCapital = (letter: string) =>
  /^[A-Z]$/.test(letter) ? `shift+${letter.toLowerCase()}` : letter;

export const splitKeys = (setting: KeyId): KeyId[] =>
  SINGLE_KEY.test(setting) ? [setting] : ([...setting].map(addShiftToCapital) as KeyId[]);

export class KeySequence {
  private readonly keys: KeyId[];
  private index = 0;

  constructor(setting: string) {
    this.keys = splitKeys(setting as KeyId);
  }

  match(data: string): "whole" | "part" | "no" {
    const index = this.index;
    this.index = 0;
    if (!matchesKey(data, this.keys[index])) return "no";
    if (index + 1 === this.keys.length) return "whole";
    this.index = index + 1;
    return "part";
  }
}

export const MOVE_KEYS = {
  rowBelow: "j",
  rowAbove: "k",
  previousPanel: "h",
  nextPanel: "l",
} as const;

export const REFRESH_KEY = "r";

type KeyMatch = ReturnType<KeySequence["match"]>;

export type Trigger = { label?: string; match(data: string): KeyMatch };

export function matchKeys(setting: string): Trigger {
  const keys = new KeySequence(setting);
  return { label: setting, match: (data) => keys.match(data) };
}

type Keybindings = { matches(data: string, binding: never): boolean };

export function matchBinding<Bindings extends Keybindings>(
  keybindings: Bindings,
  binding: Parameters<Bindings["matches"]>[1],
  label?: string,
): Trigger {
  return { label, match: (data) => (keybindings.matches(data, binding) ? "whole" : "no") };
}

export type Shortcut = { triggers: Trigger[]; label: string; act(): void };

export class Shortcuts {
  constructor(private readonly shortcuts: Shortcut[]) {}

  handleInput(data: string): boolean {
    const matched = this.shortcuts.map((shortcut) => ({
      shortcut,
      matches: shortcut.triggers.map((trigger) => trigger.match(data)),
    }));
    matched.find(({ matches }) => matches.includes("whole"))?.shortcut.act();
    return matched.some(({ matches }) => matches.some((match) => match !== "no"));
  }

  listHelp(): string[][] {
    const labels = [...new Set(this.shortcuts.map(({ label }) => label))];
    const listKeyLabels = (label: string) =>
      this.shortcuts
        .filter((shortcut) => shortcut.label === label)
        .flatMap(({ triggers }) => triggers.flatMap((trigger) => trigger.label ?? []));
    return labels.map((label) => [listKeyLabels(label).join(" "), label]);
  }
}

export function findClash(setting: string, taken: string[]): string | undefined {
  const keys = splitKeys(setting as KeyId);
  return taken.find((other) => {
    const otherKeys = splitKeys(other as KeyId);
    const shared = Math.min(keys.length, otherKeys.length);
    return keys.slice(0, shared).join(" ") === otherKeys.slice(0, shared).join(" ");
  });
}

export function normalizeKeyName(setting: string): string {
  const parts = setting.split("+");
  const last = parts.at(-1) ?? "";
  const knownName = KEY_NAMES.find((name) => name.toLowerCase() === last.toLowerCase());
  const name =
    knownName ?? (FUNCTION_KEY.test(last.toLowerCase()) ? last.toLowerCase() : undefined);
  if (name === undefined) return setting;
  return [...parts.slice(0, -1).map((modifier) => modifier.toLowerCase()), name].join("+");
}

export function isValidKey(setting: string): boolean {
  const modifiers = listModifiers(setting);
  const keys = splitKeys(setting as KeyId);
  const hasOnlyValidKeys = keys.length > 0 && keys.every((key) => VALID_KEY.test(key));
  return hasOnlyValidKeys && new Set(modifiers).size === modifiers.length;
}
