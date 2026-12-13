import { formatChoices } from "../devloop/text.ts";
import type { Diagnosis } from "./claude-code.ts";
import type { PreferredAgents, Refusal, Use } from "./policy.ts";
import type { ProjectSetting } from "./settings.ts";

export class Messages {
  constructor(private readonly agentName: string) {}

  formatUse({ level, writes }: Use): string {
    return `${this.agentName} is at ${level}, writes ${writes ? "on" : "off"}`;
  }

  formatSettingsProblems(problems: string[]): string {
    return [`${this.agentName} settings:`, ...problems].join("\n");
  }

  formatSubcommands(subcommands: string[]): string {
    return `Give ${formatChoices(subcommands)}`;
  }

  formatProjectSetting({ name, path }: ProjectSetting): string {
    return `This project sets ${name} in ${path}. Change it there.`;
  }

  formatSaveProblem(problem: string): string {
    return `That holds for this session only. ${problem}`;
  }

  formatRefusal({ agent, because }: Refusal): string {
    const reasons = {
      off: `${this.agentName} is off, so ${agent} is not used. Do this task yourself.`,
      writesOff: `${this.agentName} may not write files, so ${agent} is not used. Make the change yourself.`,
    };
    return reasons[because];
  }

  formatAdvice({ researcher, writer }: PreferredAgents): string {
    const forEdits = writer
      ? `, or to \`${writer}\` when the task is to change files`
      : ". Change files yourself";
    return `When you hand a task to another agent, hand it to the \`${researcher}\` agent${forEdits}. Use another agent only when the user names it.`;
  }

  formatDiagnosis({ cause, error }: Diagnosis): string {
    if (error) return `${this.agentName} did not find the cause: ${error}`;
    return cause ?? `${this.agentName} looked for the cause and printed nothing.`;
  }
}
