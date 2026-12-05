import { describe, expect, it } from "vitest";
import { listRuns, type Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { fakeExec } from "./fakes.ts";

const github: Provider = {
  list: ["gh", "run", "list", "--branch", "{branch}", "--json", "databaseId,name,status,conclusion,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["conclusion", "status"] },
  status: { in_progress: "running", success: "pass", failure: "fail", skipped: "skipped" },
};

describe("listRuns", () => {
  it("fails with the command's own error when it exits non-zero", async () => {
    const { exec } = fakeExec({ gh: { stderr: "gh: not logged in", code: 4 } });

    await expect(listRuns(exec, github, { branch: "main" })).rejects.toThrow("gh: not logged in");
  });

  it("fails naming the command when its output is not a JSON list", async () => {
    const { exec } = fakeExec({ gh: { stdout: "STATUS  NAME\n✓ ci" } });

    await expect(listRuns(exec, github, { branch: "main" })).rejects.toThrow("gh did not print a JSON list");
  });

  it("shows a status nobody mapped as unknown", async () => {
    const rows = [{ databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: "stale" }];
    const { exec } = fakeExec({ gh: { stdout: JSON.stringify(rows) } });

    const [run] = await listRuns(exec, github, { branch: "main" });

    expect(run.status).toBe("unknown");
  });

  it("maps each row to a run, reading the first status field that is set", async () => {
    const rows = [
      { databaseId: 2, name: "lint", url: "https://gh/2", status: "in_progress", conclusion: "" },
      { databaseId: 1, name: "ci", url: "https://gh/1", status: "completed", conclusion: "success" },
    ];
    const { exec } = fakeExec({ gh: { stdout: JSON.stringify(rows) } });

    expect(await listRuns(exec, github, { branch: "main" })).toEqual([
      { id: "2", name: "lint", url: "https://gh/2", status: "running" },
      { id: "1", name: "ci", url: "https://gh/1", status: "pass" },
    ]);
  });

  it("fills the query's values into the command", async () => {
    const { exec, calls } = fakeExec({ gh: { stdout: "[]" } });

    await listRuns(exec, github, { branch: "feat/login" });

    expect(calls).toEqual([
      ["gh", "run", "list", "--branch", "feat/login", "--json", "databaseId,name,status,conclusion,url"],
    ]);
  });
});
