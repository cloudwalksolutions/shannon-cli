import { formatChoices } from "../devloop/text.ts";
import type { Diagnosis } from "./claude-code.ts";
import type { PreferredAgents, Refusal } from "./policy.ts";
import { type Change, LEVELS, type Level, type ProjectSetting } from "./settings.ts";

const SWITCH: Record<string, boolean> = { on: true, off: false };

const CHANGES = [...LEVELS, ...Object.keys(SWITCH).map((position) => `writes ${position}`)];

const REFUSALS: Record<Refusal["because"], (agent: string) => string> = {
  off: (agent) => `Claude Code is off, so ${agent} is not used. Do this task yourself.`,
  writesOff: (agent) => `Claude Code may not write files, so ${agent} is not used. Make the change yourself.`,
};

export function parseChange(typed: string): Change | undefined {
  const words = typed.trim().split(/\s+/);
  const level = LEVELS.find((each) => each === words[0]);
  if (level && words.length === 1) return { level };
  if (words[0] === "writes" && words[1] in SWITCH && words.length === 2) return { writes: SWITCH[words[1]] };
  return undefined;
}

export const formatChanges = () => `Give ${formatChoices(CHANGES)}`;

export const formatSettings = ({ level, writes }: { level: Level; writes: boolean }) =>
  `Claude Code is at ${level}, writes ${writes ? "on" : "off"}`;

export const formatSettingsProblems = (problems: string[]) => ["Claude Code settings:", ...problems].join("\n");

export const formatProjectSetting = ({ name, path }: ProjectSetting) =>
  `This project sets ${name} in ${path}. Change it there.`;

export const formatSaveProblem = (problem: string) => `That holds for this session only. ${problem}`;

export const formatRefusal = ({ agent, because }: Refusal) => REFUSALS[because](agent);

export function formatAdvice({ researcher, writer }: PreferredAgents): string {
  const forEdits = writer ? `, or to \`${writer}\` when the task is to change files` : ". Change files yourself";
  return `When you hand a task to another agent, hand it to the \`${researcher}\` agent${forEdits}. Use another agent only when the user names it.`;
}

export function formatDiagnosis({ cause, error }: Diagnosis): string {
  if (error) return `Claude Code did not find the cause: ${error}`;
  return cause ?? "Claude Code looked for the cause and printed nothing.";
}
