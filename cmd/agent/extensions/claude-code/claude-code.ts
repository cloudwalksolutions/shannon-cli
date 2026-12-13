import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Exec, runWithVars } from "../devloop/command.ts";
import type { Failure } from "../devloop/test-runner.ts";
import { quoteCommand } from "../devloop/typed-command.ts";
import defaults from "./defaults.json" with { type: "json" };

export type Diagnosis = { cause: string } | { error: string } | { empty: true };

export class ClaudeCode {
  private readonly diagnosing = new Set<string>();

  private constructor(
    private readonly command: string[],
    private readonly exec: Exec,
  ) {}

  static load(pi: Pick<ExtensionAPI, "exec">, cwd: string): ClaudeCode {
    const { command, timeoutSeconds } = defaults.diagnosis;
    const timeout = timeoutSeconds * 1000;
    const exec: Exec = (program, args) => pi.exec(program, args, { cwd, timeout });

    return new ClaudeCode(command, exec);
  }

  isDiagnosing(failure: Failure): boolean {
    return this.diagnosing.has(failure.name);
  }

  async diagnose(failure: Failure): Promise<Diagnosis> {
    this.diagnosing.add(failure.name);

    try {
      return await this.findCause(failure);
    } finally {
      this.diagnosing.delete(failure.name);
    }
  }

  private async findCause({ report, command }: Failure): Promise<Diagnosis> {
    const vars = { report, runnerCommand: quoteCommand(command) };

    try {
      const output = await runWithVars(this.exec, this.command, vars);
      const cause = output.trim();

      return cause ? { cause } : { empty: true };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
}
