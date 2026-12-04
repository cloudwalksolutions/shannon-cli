import { describe, expect, it } from "vitest";
import { listRuns, type Provider } from "../../cmd/agent/extensions/panels/runs.ts";

const github: Provider = {
  list: ["gh", "run", "list", "--branch", "{branch}", "--json", "databaseId,name,status,conclusion,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["conclusion", "status"] },
  status: { in_progress: "running", success: "pass", failure: "fail", skipped: "skipped" },
};

const replying = (reply: { stdout?: string; stderr?: string; code?: number }) => async () => ({
  stdout: reply.stdout ?? "",
  stderr: reply.stderr ?? "",
  code: reply.code ?? 0,
});

describe("listRuns", () => {
  it("fails with the command's own error when it exits non-zero", async () => {
    const exec = replying({ stderr: "gh: not logged in", code: 4 });

    await expect(listRuns(exec, github, { branch: "main" })).rejects.toThrow("gh: not logged in");
  });

  it("fails naming the command when its output is not a JSON list", async () => {
    const exec = replying({ stdout: "STATUS  NAME\n✓ ci" });

    await expect(listRuns(exec, github, { branch: "main" })).rejects.toThrow("gh did not print a JSON list");
  });

  it("shows a status nobody mapped as unknown", async () => {
    const exec = replying({
      stdout: JSON.stringify([{ databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: "stale" }]),
    });

    const [run] = await listRuns(exec, github, { branch: "main" });

    expect(run.status).toBe("unknown");
  });

  it("maps each row to a run, reading the first status field that is set", async () => {
    const exec = replying({
      stdout: JSON.stringify([
        { databaseId: 2, name: "lint", url: "https://gh/2", status: "in_progress", conclusion: "" },
        { databaseId: 1, name: "ci", url: "https://gh/1", status: "completed", conclusion: "success" },
      ]),
    });

    expect(await listRuns(exec, github, { branch: "main" })).toEqual([
      { id: "2", name: "lint", url: "https://gh/2", status: "running" },
      { id: "1", name: "ci", url: "https://gh/1", status: "pass" },
    ]);
  });

  it("fills the query's values into the command", async () => {
    const calls: string[][] = [];
    const exec = async (command: string, args: string[]) => {
      calls.push([command, ...args]);
      return { stdout: "[]", stderr: "", code: 0 };
    };

    await listRuns(exec, github, { branch: "feat/panels" });

    expect(calls).toEqual([
      ["gh", "run", "list", "--branch", "feat/panels", "--json", "databaseId,name,status,conclusion,url"],
    ]);
  });
});
