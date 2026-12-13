import type { Failure } from "../devloop/test-runner.ts";
import { formatChoices } from "../devloop/text.ts";
import type { Diagnosis } from "./claude-code.ts";
import type { PreferredAgents, Refusal, Usage } from "./policy.ts";
import type { UpdateProblem } from "./settings.ts";

export class Messages {
  constructor(private readonly agentName: string) {}

  formatCommandDescription(): string {
    return `Set how much Shannon uses ${this.agentName} agents`;
  }

  formatUsage({ level, writes }: Usage): string {
    const onOrOff = writes ? "on" : "off";

    return `${this.agentName} is at ${level}, writes ${onOrOff}`;
  }

  formatSettingsProblems(problems: string[]): string {
    return [`${this.agentName} settings:`, ...problems].join("\n");
  }

  formatSubcommands(subcommands: string[]): string {
    return `Give ${formatChoices(subcommands)}`;
  }

  formatUpdateProblem(problem: UpdateProblem): string {
    if (problem.kind === "setByProject") {
      return `This project sets ${problem.name} in ${problem.path}. Change it there.`;
    }

    return `That holds for this session only. ${problem.reason}`;
  }

  formatRefusal({ agent, because }: Refusal): string {
    const reasons = {
      off: `${this.agentName} is off, so ${agent} is not used. Do this task yourself.`,
      writesOff: `${this.agentName} may not write files, so ${agent} is not used. Make the change yourself.`,
    };

    return reasons[because];
  }

  formatPromptWithAdvice(systemPrompt: string, agents: PreferredAgents): string {
    return `${systemPrompt}\n\n${this.formatAdvice(agents)}`;
  }

  formatDiagnosis(diagnosis: Diagnosis): string {
    if ("cause" in diagnosis) return diagnosis.cause;
    if ("error" in diagnosis) return `${this.agentName} did not find the cause: ${diagnosis.error}`;

    return `${this.agentName} looked for the cause and printed nothing.`;
  }

  formatDiagnosisParagraph(diagnosis: Diagnosis): string {
    return `\n\n${this.formatDiagnosis(diagnosis)}`;
  }

  formatFailureWithDiagnosis(failure: Failure, diagnosis: Diagnosis): string {
    return `${failure.report}\n\n${this.formatDiagnosis(diagnosis)}`;
  }

  private formatAdvice({ researcher, writer }: PreferredAgents): string {
    const handOff = `When you hand a task to another agent, hand it to the \`${researcher}\` agent`;
    const onlyWhenNamed = "Use another agent only when the user names it.";

    if (!writer) return `${handOff}. Change files yourself. ${onlyWhenNamed}`;

    return `${handOff}, or to \`${writer}\` when the task is to change files. ${onlyWhenNamed}`;
  }
}
