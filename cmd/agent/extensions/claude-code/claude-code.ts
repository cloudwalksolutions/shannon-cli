import { type Exec, runWithVars } from "../devloop/command.ts";
import type { Failure } from "../devloop/test-runner.ts";
import { quoteCommand } from "../devloop/typed-command.ts";

export class ClaudeCode {
  private readonly busyWith = new Set<string>();

  constructor(
    private readonly command: string[],
    private readonly exec: Exec,
  ) {}

  async findCause({ report, command }: Failure): Promise<string> {
    try {
      const printed = await runWithVars(this.exec, this.command, { report, runnerCommand: quoteCommand(command) });
      return printed.trim() || "Claude Code looked for the cause and printed nothing.";
    } catch (error) {
      return `Claude Code did not find the cause: ${(error as Error).message}`;
    }
  }

  async findCauseOnce(failure: Failure): Promise<string | undefined> {
    if (this.busyWith.has(failure.name)) return undefined;
    this.busyWith.add(failure.name);
    const cause = await this.findCause(failure);
    this.busyWith.delete(failure.name);
    return cause;
  }
}
