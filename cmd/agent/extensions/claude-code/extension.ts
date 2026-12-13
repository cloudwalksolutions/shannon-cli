import type {
  ExtensionAPI,
  ExtensionUIContext,
  ToolCallEvent,
  ToolResultEvent,
  ToolResultEventResult,
} from "@earendil-works/pi-coding-agent";
import { parseFailure } from "../devloop/test-runner.ts";
import { findFailedRun } from "../devloop/test-runner-tools.ts";
import { ClaudeCode } from "./claude-code.ts";
import defaults from "./defaults.json" with { type: "json" };
import { Messages } from "./messages.ts";
import { Policy } from "./policy.ts";
import { type Folders, Settings } from "./settings.ts";
import { listCalledAgents } from "./subagent-call.ts";
import { COMMAND, listCompletions, listSubcommands, parseUpdate } from "./subcommands.ts";

type Ui = Pick<ExtensionUIContext, "notify">;

export class Extension {
  private readonly settings: Settings;
  private readonly policy: Policy;
  private readonly messages = new Messages(defaults.name);
  private readonly claudeCode: ClaudeCode;

  constructor(
    private readonly pi: ExtensionAPI,
    folders: Folders,
  ) {
    this.settings = Settings.load(folders);
    this.policy = new Policy(this.settings, defaults.agents);
    this.claudeCode = ClaudeCode.load(pi, folders.cwd);
  }

  warnOfSettingsProblems(ui: Ui) {
    const { problems } = this.settings;
    if (problems.length === 0) return;

    ui.notify(this.messages.formatSettingsProblems(problems), "warning");
  }

  buildCommand() {
    return {
      description: this.messages.formatCommandDescription(),
      getArgumentCompletions: listCompletions,
      handler: async (typed: string, { ui }: { ui: Ui }) => this.runCommand(typed, ui),
    };
  }

  adviseOnDelegation({ systemPrompt }: { systemPrompt: string }) {
    const agents = this.policy.findPreferredAgents();
    if (!agents) return;

    return { systemPrompt: this.messages.formatPromptWithAdvice(systemPrompt, agents) };
  }

  blockRefusedAgents(call: ToolCallEvent) {
    const refusal = this.policy.findRefusal(listCalledAgents(call));
    if (!refusal) return;

    return { block: true, reason: this.messages.formatRefusal(refusal) };
  }

  async addDiagnosis(result: ToolResultEvent): Promise<ToolResultEventResult | undefined> {
    const failure = findFailedRun(result);
    if (!failure || !this.policy.allowsDiagnosis(failure)) return;

    const diagnosis = await this.claudeCode.diagnose(failure);
    const text = this.messages.formatDiagnosisParagraph(diagnosis);

    return { content: [...result.content, { type: "text", text }] };
  }

  async followUpWithDiagnosis(announced: unknown) {
    const failure = parseFailure(announced);
    if (!failure || !this.policy.allowsDiagnosis(failure)) return;
    if (this.claudeCode.isDiagnosing(failure)) return;

    const diagnosis = await this.claudeCode.diagnose(failure);

    this.tellAgent(this.messages.formatFailureWithDiagnosis(failure, diagnosis));
  }

  private runCommand(typed: string, ui: Ui) {
    if (!typed.trim()) {
      ui.notify(this.messages.formatUsage(this.settings), "info");
      return;
    }

    const update = parseUpdate(typed);
    if (!update) {
      ui.notify(this.messages.formatSubcommands(listSubcommands()), "warning");
      return;
    }

    const problem = this.settings.update(update);
    if (problem) ui.notify(this.messages.formatUpdateProblem(problem), "warning");
  }

  private tellAgent(content: string) {
    const message = { customType: COMMAND, content, display: true };

    this.pi.sendMessage(message, { deliverAs: "followUp", triggerTurn: true });
  }
}
