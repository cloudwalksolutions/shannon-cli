import { readFileSync } from "node:fs";
import { join } from "node:path";

type CommandArguments = Record<string, { commandArgument: string }>;

const BASH: CommandArguments = { bash: { commandArgument: "command" } };

type ToolCall = { toolName: string; input: unknown };

export const agentDir = () => process.env.PI_CODING_AGENT_DIR ?? "";

export class ShellTools {
  private constructor(private readonly tools: CommandArguments) {}

  static load(from = agentDir()): ShellTools {
    const permissions = join(from, "extensions", "pi-permission-system", "config.json");
    try {
      return new ShellTools({
        ...JSON.parse(readFileSync(permissions, "utf8")).shellTools,
        ...BASH,
      });
    } catch {
      return new ShellTools(BASH);
    }
  }

  commandOf({ toolName, input }: ToolCall): string | undefined {
    const tool = this.tools[toolName];
    if (!tool) return undefined;
    const command = (input as Record<string, unknown> | undefined)?.[tool.commandArgument];
    return typeof command === "string" ? command : "";
  }
}
