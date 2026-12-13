import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import type { Failure } from "../devloop/test-runner.ts";
import { ClaudeCode } from "./claude-code.ts";
import defaults from "./defaults.json" with { type: "json" };
import {
  formatAdvice,
  formatChanges,
  formatDiagnosis,
  formatProjectSetting,
  formatRefusal,
  formatSaveProblem,
  formatSettings,
  formatSettingsProblems,
  parseChange,
} from "./messages.ts";
import { Policy } from "./policy.ts";
import { type Folders, Settings } from "./settings.ts";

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
    if (problems.length) ui.notify(formatSettingsProblems(problems), "warning");
  });

  pi.registerCommand(COMMAND, {
    description: "Set how much Shannon uses Claude Code agents",
    handler: async (typed, { ui }) => {
      if (!typed.trim()) return ui.notify(formatSettings(settings), "info");
      const change = parseChange(typed);
      if (!change) return ui.notify(formatChanges(), "warning");
      const { setByProject, saveProblem } = settings.change(change);
      if (setByProject) ui.notify(formatProjectSetting(setByProject), "warning");
      if (saveProblem) ui.notify(formatSaveProblem(saveProblem), "warning");
    },
  });

  pi.on("before_agent_start", async ({ systemPrompt }) => {
    const preferred = policy.findPreferredAgents();
    if (preferred) return { systemPrompt: `${systemPrompt}\n\n${formatAdvice(preferred)}` };
  });

  pi.on("tool_call", async ({ toolName, input }) => {
    const refusal = toolName === SUBAGENT_TOOL && policy.findRefusal(input);
    if (refusal) return { block: true, reason: formatRefusal(refusal) };
  });

  pi.on("tool_result", async ({ toolName, details, content }) => {
    if (toolName !== diagnose.tool) return;
    const { failure } = details as { failure?: Failure };
    if (!failure || !policy.shouldDiagnose(failure)) return;
    const diagnosis = await claudeCode.diagnose(failure);
    return { content: [...content, { type: "text", text: `\n\n${formatDiagnosis(diagnosis)}` }] };
  });

  pi.events.on(diagnose.channel, async (announced) => {
    const failure = announced as Failure;
    if (!policy.shouldDiagnose(failure)) return;
    const diagnosis = await claudeCode.diagnoseUnlessBusy(failure);
    if (diagnosis) tellAgent(`${failure.report}\n\n${formatDiagnosis(diagnosis)}`);
  });
}
