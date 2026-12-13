import { type Exec, runWithVars } from "../devloop/command.ts";
import type { Failure } from "../devloop/test-runner.ts";
import { quoteCommand } from "../devloop/typed-command.ts";

export type Diagnosis = { cause?: string; error?: string };

export class ClaudeCode {
  private readonly busyWith = new Set<string>();

  constructor(
    private readonly command: string[],
    private readonly exec: Exec,
  ) {}

  async diagnose({ report, command }: Failure): Promise<Diagnosis> {
    try {
      const printed = await runWithVars(this.exec, this.command, {
        report,
        runnerCommand: quoteCommand(command),
      });
      return { cause: printed.trim() || undefined };
    } catch (error) {
      return { error: (error as Error).message };
    }
  }

  async diagnoseUnlessBusy(failure: Failure): Promise<Diagnosis | undefined> {
    if (this.busyWith.has(failure.name)) return undefined;
    this.busyWith.add(failure.name);
    const diagnosis = await this.diagnose(failure);
    this.busyWith.delete(failure.name);
    return diagnosis;
  }
}
