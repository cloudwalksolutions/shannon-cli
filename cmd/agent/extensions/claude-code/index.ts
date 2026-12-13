import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { Failure } from "../devloop/test-runner.ts";
import { formatChoices } from "../devloop/text.ts";
import { ClaudeCode } from "./claude-code.ts";
import defaults from "./defaults.json" with { type: "json" };
import { Policy } from "./policy.ts";
import { CHANGES, type Folders, parseChange, Settings } from "./settings.ts";

export const COMMAND = "claude-code";

const SUBAGENT_TOOL = "subagent";

export default function (pi: ExtensionAPI, folders: Folders = { cwd: process.cwd(), agentDir: getAgentDir() }) {
  const { agents, diagnose } = defaults;
  const settings = Settings.load(folders);
  const policy = new Policy(settings, agents);
  const claudeCode = new ClaudeCode(diagnose.command, (command, args) =>
    pi.exec(command, args, { cwd: folders.cwd, timeout: diagnose.timeoutSeconds * 1000 }),
  );
  const tellAgent = (content: string) =>
    pi.sendMessage({ customType: COMMAND, content, display: true }, { deliverAs: "followUp", triggerTurn: true });

  pi.on("session_start", async (_event, { ui }) => {
    const { problems } = settings;
    if (problems.length) ui.notify(["Claude Code settings:", ...problems].join("\n"), "warning");
  });

  pi.registerCommand(COMMAND, {
    description: "Set how much Shannon uses Claude Code agents",
    handler: async (typed, { ui }) => {
      if (!typed.trim()) return ui.notify(settings.describe(), "info");
      const change = parseChange(typed);
      if (!change) return ui.notify(`Give ${formatChoices(CHANGES)}`, "warning");
      const warning = settings.change(change);
      if (warning) ui.notify(warning, "warning");
    },
  });

  pi.on("before_agent_start", async ({ systemPrompt }) => {
    const advice = policy.advise();
    if (advice) return { systemPrompt: `${systemPrompt}\n\n${advice}` };
  });

  pi.on("tool_call", async ({ toolName, input }) => {
    const reason = toolName === SUBAGENT_TOOL && policy.refuseCall(input);
    if (reason) return { block: true, reason };
  });

  pi.on("tool_result", async ({ toolName, details, content }) => {
    if (toolName !== diagnose.tool) return;
    const { failure } = details as { failure?: Failure };
    if (!failure || !policy.shouldDiagnose(failure)) return;
    const cause = await claudeCode.findCause(failure);
    return { content: [...content, { type: "text", text: `\n\n${cause}` }] };
  });

  pi.events.on(diagnose.channel, async (announced) => {
    const failure = announced as Failure;
    if (!policy.shouldDiagnose(failure)) return;
    const cause = await claudeCode.findCauseOnce(failure);
    if (cause) tellAgent(`${failure.report}\n\n${cause}`);
  });
}
