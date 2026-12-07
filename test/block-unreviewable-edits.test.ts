import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import editGuard, { denialReason, loadRules } from "../cmd/agent/extensions/block-unreviewable-edits.ts";

const agentDir = resolve(import.meta.dirname, "../cmd/agent");
const shipped = loadRules(resolve(agentDir, "edit-guard.json"));

const USE_TOOLS =
  "Use the edit tool (exact string replacement) or the write tool (full file) so the change is reviewable as a diff.";

type ToolCall = { toolName: string; input: object };

function onToolCall(call: ToolCall, installedIn = agentDir) {
  vi.stubEnv("PI_CODING_AGENT_DIR", installedIn);
  const handlers: Record<string, (event: ToolCall) => Promise<unknown>> = {};
  editGuard({
    on: (event: string, given: (event: ToolCall) => Promise<unknown>) => {
      handlers[event] = given;
    },
  } as unknown as ExtensionAPI);
  return handlers.tool_call(call);
}

describe("the shipped edit guard rules", () => {
  it("block each way of changing a file that leaves no reviewable diff, saying which", () => {
    const blocked = (command: string) => denialReason(command, shipped)?.replace(`. ${USE_TOOLS}`, "");

    expect({
      sed: blocked("sed -i s/red/green/ notes.txt"),
      sedAfterCd: blocked("cd web && gsed --in-place s/a/b/ app.ts"),
      perl: blocked("perl -pi -e 's/a/b/' main.go"),
      awk: blocked("gawk -i inplace '{print}' main.go"),
      script: blocked("python3 -c \"open('main.py', 'w').write('x')\""),
      nodeScript: blocked("node -e \"require('fs').writeFileSync('a.ts', '')\""),
      redirect: blocked("echo done > main.go"),
      append: blocked("cat patch >> README.md"),
      tee: blocked("go run ./gen | tee -a schema.json"),
    }).toEqual({
      sed: "Blocked: sed in-place edit",
      sedAfterCd: "Blocked: sed in-place edit",
      perl: "Blocked: perl/ruby in-place edit",
      awk: "Blocked: awk in-place edit",
      script: "Blocked: script that writes files",
      nodeScript: "Blocked: script that writes files",
      redirect: "Blocked: shell redirect over a source file",
      append: "Blocked: shell redirect over a source file",
      tee: "Blocked: shell redirect over a source file",
    });
  });

  it("let through commands that only read, and writes to scratch files", () => {
    const allowed = [
      "sed -n 1,5p main.go",
      "go test ./...",
      "node scripts/report.js",
      "python3 -c \"print(open('main.py').read())\"",
      "echo done > /tmp/out.json",
      "go test ./... > /dev/null",
      "echo done > notes.txt",
    ];

    expect(allowed.map((command) => denialReason(command, shipped))).toEqual(allowed.map(() => undefined));
  });
});

describe("the edit guard extension", () => {
  it("blocks a bash call the rules deny, telling the agent what to use instead", async () => {
    expect(await onToolCall({ toolName: "bash", input: { command: "sed -i s/a/b/ main.go" } })).toEqual({
      block: true,
      reason: `Blocked: sed in-place edit. ${USE_TOOLS}`,
    });
  });

  it("blocks the same edit sent through the background-task tool, which is a shell too", async () => {
    expect(await onToolCall({ toolName: "bg_run", input: { name: "x", command: "sed -i s/a/b/ main.go" } })).toEqual({
      block: true,
      reason: `Blocked: sed in-place edit. ${USE_TOOLS}`,
    });
  });

  it("still guards bash when the list of other shell tools cannot be read", async () => {
    const withoutPermissions = mkdtempSync(join(tmpdir(), "guard-"));
    copyFileSync(resolve(agentDir, "edit-guard.json"), join(withoutPermissions, "edit-guard.json"));

    expect(
      await onToolCall({ toolName: "bash", input: { command: "sed -i s/a/b/ main.go" } }, withoutPermissions),
    ).toMatchObject({ block: true });
  });

  it("blocks every shell call, saying why, when its own rules cannot be read", async () => {
    const withoutRules = mkdtempSync(join(tmpdir(), "guard-"));

    expect(await onToolCall({ toolName: "bash", input: { command: "go test ./..." } }, withoutRules)).toEqual({
      block: true,
      reason: expect.stringContaining(join(withoutRules, "edit-guard.json")),
    });
  });

  it("leaves alone bash calls the rules allow, and every other tool", async () => {
    expect([
      await onToolCall({ toolName: "bash", input: { command: "go test ./..." } }),
      await onToolCall({ toolName: "bash", input: {} }),
      await onToolCall({ toolName: "write", input: { command: "sed -i s/a/b/ main.go" } }),
    ]).toEqual([undefined, undefined, undefined]);
  });
});
