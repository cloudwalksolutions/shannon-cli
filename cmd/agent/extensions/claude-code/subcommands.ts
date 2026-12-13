import { LEVELS } from "./policy.ts";
import type { Change } from "./settings.ts";

const SUBCOMMANDS: [typed: string, change: Change][] = [
  ...LEVELS.map((level): [string, Change] => [`level ${level}`, { level }]),
  ["writes on", { writes: true }],
  ["writes off", { writes: false }],
];

export function parseChange(typed: string): Change | undefined {
  const words = typed.trim().split(/\s+/).join(" ");
  return SUBCOMMANDS.find(([subcommand]) => subcommand === words)?.[1];
}

export const listSubcommands = (typed = "") =>
  SUBCOMMANDS.map(([subcommand]) => subcommand).filter((subcommand) =>
    subcommand.startsWith(typed),
  );
