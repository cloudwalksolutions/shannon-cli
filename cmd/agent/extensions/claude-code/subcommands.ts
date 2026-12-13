import { LEVELS } from "./policy.ts";
import type { SettingsUpdate } from "./settings.ts";

export const COMMAND = "claude-code";

type Subcommand = { typed: string; update: SettingsUpdate };

type Completion = { value: string; label: string };

const LEVEL_SUBCOMMANDS: Subcommand[] = LEVELS.map((level) => ({
  typed: `level ${level}`,
  update: { level },
}));

const WRITES_SUBCOMMANDS: Subcommand[] = [
  { typed: "writes on", update: { writes: true } },
  { typed: "writes off", update: { writes: false } },
];

export const SUBCOMMANDS = [...LEVEL_SUBCOMMANDS, ...WRITES_SUBCOMMANDS];

export function parseUpdate(typed: string): SettingsUpdate | undefined {
  const words = typed.trim().split(/\s+/).join(" ");

  return SUBCOMMANDS.find((subcommand) => subcommand.typed === words)?.update;
}

export function listSubcommands(): string[] {
  return SUBCOMMANDS.map((subcommand) => subcommand.typed);
}

export function listCompletions(typed: string): Completion[] {
  const matching = listSubcommands().filter((subcommand) => subcommand.startsWith(typed));

  return matching.map((subcommand) => ({ value: subcommand, label: subcommand }));
}
