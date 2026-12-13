import { join } from "node:path";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { type Exec, runWithVars } from "../devloop/command.ts";
import { defineStrictObject, listSchemaProblems, type Validated } from "../devloop/schema.ts";
import { SettingsFile } from "../devloop/settings-file.ts";
import { formatChoices } from "../devloop/text.ts";
import { quoteCommand } from "../devloop/typed-command.ts";
import defaults from "./defaults.json" with { type: "json" };
import { ClaudeCodeUse, LEVELS, type Level, parseChange } from "./use.ts";

type Folders = { cwd: string; agentDir: string };

type Failure = { name: string; command: string[]; report: string; isExpected: boolean };

export const COMMAND = "claude-code";

const SettingsSchema = Type.Partial(
  defineStrictObject({
    level: Type.Union(LEVELS.map((level) => Type.Literal(level))),
    writes: Type.Boolean(),
  }),
);

type Settings = Static<typeof SettingsSchema>;

function validateSettings(value: unknown): Validated<Settings> {
  const problems = listSchemaProblems(SettingsSchema, value);
  return problems.length ? { problems } : { loaded: value as Settings };
}

function listAgents(input: unknown): string[] {
  if (Array.isArray(input)) return input.flatMap(listAgents);
  if (typeof input !== "object" || input === null) return [];
  return Object.entries(input).flatMap(([key, value]) =>
    key === "agent" && typeof value === "string" ? [value] : listAgents(value),
  );
}

export default function (pi: ExtensionAPI, folders: Folders = { cwd: process.cwd(), agentDir: getAgentDir() }) {
  const userFile = SettingsFile.find(folders.agentDir, "claude-code");
  const projectFile = SettingsFile.find(join(folders.cwd, ".shannon"), "claude-code");
  const user = userFile.validate(validateSettings);
  const project = projectFile.validate(validateSettings);
  const problems = [...user.problems, ...project.problems];
  const { level, writes, agents, diagnose } = { ...defaults, ...user.loaded, ...project.loaded };
  const use = new ClaudeCodeUse(level as Level, writes, agents);
  pi.on("session_start", async (_event, ctx) => {
    if (problems.length) ctx.ui.notify(["Claude Code settings:", ...problems].join("\n"), "warning");
  });
  pi.registerCommand(COMMAND, {
    description: "Set how much Shannon uses Claude Code agents",
    handler: async (args, ctx) => {
      if (!args.trim()) return ctx.ui.notify(use.describe(), "info");
      const change = parseChange(args);
      if (!change) return ctx.ui.notify(`Give ${formatChoices([...LEVELS, "writes on", "writes off"])}`, "warning");
      const setByProject = Object.keys(change).find((name) => name in (project.loaded ?? {}));
      if (setByProject) {
        return ctx.ui.notify(`This project sets ${setByProject} in ${projectFile.path}. Change it there.`, "warning");
      }
      use.changeSettings(change);
      const problem = userFile.replace(validateSettings, { ...userFile.validate(validateSettings).loaded, ...change });
      if (problem) ctx.ui.notify(`That holds for this session only. ${problem}`, "warning");
    },
  });
  const exec: Exec = (command, args) =>
    pi.exec(command, args, { cwd: folders.cwd, timeout: diagnose.timeoutSeconds * 1000 });
  const findCause = ({ report, command }: Failure) =>
    runWithVars(exec, diagnose.command, { report, runnerCommand: quoteCommand(command) }).then(
      (printed) => printed.trim() || "Claude Code looked for the cause and printed nothing.",
      (error: Error) => `Claude Code did not find the cause: ${error.message}`,
    );
  const diagnosing = new Set<string>();
  pi.events.on(diagnose.channel, async (data) => {
    const failure = data as Failure;
    if (!use.shouldDiagnose(failure) || diagnosing.has(failure.name)) return;
    diagnosing.add(failure.name);
    const content = `${failure.report}\n\n${await findCause(failure)}`;
    diagnosing.delete(failure.name);
    pi.sendMessage({ customType: COMMAND, content, display: true }, { deliverAs: "followUp", triggerTurn: true });
  });
  pi.on("tool_result", async (event) => {
    if (event.toolName !== diagnose.tool) return;
    const { failure } = event.details as { failure?: Failure };
    if (!failure || !use.shouldDiagnose(failure)) return;
    return { content: [...event.content, { type: "text", text: `\n\n${await findCause(failure)}` }] };
  });
  pi.on("before_agent_start", async (event) => {
    const advice = use.advise();
    if (advice) return { systemPrompt: `${event.systemPrompt}\n\n${advice}` };
  });
  pi.on("tool_call", async (event) => {
    if (event.toolName !== "subagent") return;
    const reason = listAgents(event.input)
      .map((agent) => use.refuse(agent))
      .find(Boolean);
    if (reason) return { block: true, reason };
  });
}
