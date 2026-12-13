import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { FAILURE_CHANNEL } from "../devloop/agent-reports.ts";
import { Extension } from "./extension.ts";
import type { Folders } from "./settings.ts";
import { COMMAND } from "./subcommands.ts";

export { COMMAND };

function findFolders(): Folders {
  return { cwd: process.cwd(), agentDir: getAgentDir() };
}

export default function (pi: ExtensionAPI, folders: Folders = findFolders()) {
  const extension = new Extension(pi, folders);

  pi.on("session_start", async (_event, { ui }) => extension.warnOfSettingsProblems(ui));
  pi.registerCommand(COMMAND, extension.buildCommand());

  pi.on("before_agent_start", async (start) => extension.adviseOnDelegation(start));
  pi.on("tool_call", async (call) => extension.blockRefusedAgents(call));
  pi.on("tool_result", async (result) => extension.addDiagnosis(result));
  pi.events.on(FAILURE_CHANNEL, (announced) => extension.followUpWithDiagnosis(announced));
}
