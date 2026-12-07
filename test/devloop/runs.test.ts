import { describe, expect, it } from "vitest";
import { listRuns, lookUpRun, type Provider, runLogs } from "../../cmd/agent/extensions/devloop/runs.ts";
import { spyExecAnswering } from "./doubles.ts";

const github: Provider = {
  list: ["gh", "run", "list", "--branch", "{branch}", "--json", "databaseId,name,status,conclusion,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["conclusion", "status"] },
  status: { in_progress: "running", success: "pass", failure: "fail", skipped: "skipped" },
};

describe("runLogs", () => {
  const logs = ["gh", "run", "view", "{id}", "--log"];

  it("prints a run's logs with the provider's logs command, the run's id filled in", async () => {
    const { exec, calls } = spyExecAnswering({ gh: { stdout: "build\tok\n" } });

    expect({ logs: await runLogs(exec, logs, "42"), calls }).toEqual({
      logs: "build\tok\n",
      calls: [["gh", "run", "view", "42", "--log"]],
    });
  });

  it("keeps only the newest 64 KiB of very long logs", async () => {
    const { exec } = spyExecAnswering({ gh: { stdout: `${"x".repeat(70_000)}the end` } });

    const kept = await runLogs(exec, logs, "42");

    expect({ length: kept.length, newest: kept.slice(-7) }).toEqual({ length: 64 * 1024, newest: "the end" });
  });
});

describe("lookUpRun", () => {
  const lookingUp = {
    ...github,
    view: ["gh", "run", "view", "{id}", "--json", "databaseId,name,status,conclusion,url"],
  };

  it("fails with the command's own error when it exits non-zero", async () => {
    const { exec } = spyExecAnswering({ gh: { stderr: "run 7 not found", code: 1 } });

    await expect(lookUpRun(exec, lookingUp, "7")).rejects.toThrow("run 7 not found");
  });

  it.each([
    ["is not JSON", "✓ ci"],
    ["is a list, not one run", "[]"],
    ["is not an object", "null"],
  ])("fails naming the command when what it prints %s", async (_how, stdout) => {
    const { exec } = spyExecAnswering({ gh: { stdout } });

    await expect(lookUpRun(exec, lookingUp, "7")).rejects.toThrow("gh did not print a JSON object");
  });

  it("fails naming the field when the run it prints has no id", async () => {
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify({ name: "ci", status: "completed" }) } });

    await expect(lookUpRun(exec, lookingUp, "7")).rejects.toThrow("gh printed a run with no databaseId");
  });

  it("gives the run the command prints, with the id it was asked for filled in", async () => {
    const row = { databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: "success" };
    const { exec, calls } = spyExecAnswering({ gh: { stdout: JSON.stringify(row) } });

    expect({ run: await lookUpRun(exec, lookingUp, "7"), calls }).toEqual({
      run: { id: "7", name: "ci", url: "u", status: "pass" },
      calls: [["gh", "run", "view", "7", "--json", "databaseId,name,status,conclusion,url"]],
    });
  });
});

describe("listRuns", () => {
  it("fails with the command's own error when it exits non-zero", async () => {
    const { exec } = spyExecAnswering({ gh: { stderr: "gh: not logged in", code: 4 } });

    await expect(listRuns(exec, github, "main")).rejects.toThrow("gh: not logged in");
  });

  it("fails naming the command and its exit code when it says nothing about why", async () => {
    const { exec } = spyExecAnswering({ gh: { code: 1 } });

    await expect(listRuns(exec, github, "main")).rejects.toThrow("gh exited with 1");
  });

  it("says the command took too long when it was stopped at its time limit, not that it exited", async () => {
    const { exec } = spyExecAnswering({ gh: { code: 143, killed: true } });

    await expect(listRuns(exec, github, "main")).rejects.toThrow("gh took too long and was stopped");
  });

  it("fails naming the command when its output is not a JSON list", async () => {
    const { exec } = spyExecAnswering({ gh: { stdout: "STATUS  NAME\n✓ ci" } });

    await expect(listRuns(exec, github, "main")).rejects.toThrow("gh did not print a JSON list");
  });

  it.each(["stale", "constructor", "toString"])("shows the unmapped status %s as unknown", async (word) => {
    const rows = [{ databaseId: 7, name: "ci", url: "u", status: "completed", conclusion: word }];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    const [run] = await listRuns(exec, github, "main");

    expect(run.status).toBe("unknown");
  });

  it("lists runs from a provider that has no page to open for a run", async () => {
    const pageless: Provider = {
      list: ["cloud", "runs", "--branch", "{branch}"],
      fields: { id: "id", name: "flow", status: ["status"] },
      status: { succeeded: "pass" },
    };
    const { exec } = spyExecAnswering({
      cloud: { stdout: JSON.stringify([{ id: "api-x7", flow: "api", status: "succeeded" }]) },
    });

    expect(await listRuns(exec, pageless, "main")).toEqual([{ id: "api-x7", name: "api", url: "", status: "pass" }]);
  });

  it("reads what a run is for and when it started, when the provider names those fields", async () => {
    const provider: Provider = { ...github, fields: { ...github.fields, title: "displayTitle", age: "createdAt" } };
    const rows = [
      { databaseId: 1, name: "ci", displayTitle: "Fix \x1b[31mlogin", createdAt: "2026-12-05T10:00:00Z" },
      { databaseId: 2, name: "lint", displayTitle: "", createdAt: "yesterday-ish" },
    ];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    const runs = await listRuns(exec, provider, "main");

    expect(runs.map(({ title, started }) => ({ title, started }))).toEqual([
      { title: "Fix login", started: Date.parse("2026-12-05T10:00:00Z") },
      { title: "", started: undefined },
    ]);
  });

  it("maps a run whose status is still empty through the provider's empty word", async () => {
    const provider: Provider = { ...github, status: { "": "running" } };
    const rows = [{ databaseId: 3, name: "ci", url: "u", status: "", conclusion: "" }];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    const [run] = await listRuns(exec, provider, "main");

    expect(run.status).toBe("running");
  });

  it("keeps only the visible text of a run's name", async () => {
    const rows = [{ databaseId: 5, name: "\x1b[2Jc\x1b[31mi", url: "u", status: "completed", conclusion: "success" }];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    const [run] = await listRuns(exec, github, "main");

    expect(run.name).toBe("ci");
  });

  it.each([
    ["id", { name: "ci", url: "u", status: "completed" }, "gh printed a run with no databaseId"],
    ["name", { databaseId: 5, name: null, url: "u", status: "completed" }, "gh printed a run with no name"],
  ])("fails naming the field when a run has no %s, in place of a run called undefined", async (_field, row, why) => {
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify([row]) } });

    await expect(listRuns(exec, github, "main")).rejects.toThrow(why);
  });

  it("leaves a run's page empty when the row names none", async () => {
    const rows = [{ databaseId: 5, name: "ci", status: "completed", conclusion: "success" }];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    expect((await listRuns(exec, github, "main"))[0].url).toBe("");
  });

  it("maps each row to a run, reading the first status field that is set", async () => {
    const rows = [
      { databaseId: 2, name: "lint", url: "https://gh/2", status: "in_progress", conclusion: "" },
      { databaseId: 1, name: "ci", url: "https://gh/1", status: "completed", conclusion: "success" },
    ];
    const { exec } = spyExecAnswering({ gh: { stdout: JSON.stringify(rows) } });

    expect(await listRuns(exec, github, "main")).toEqual([
      { id: "2", name: "lint", url: "https://gh/2", status: "running" },
      { id: "1", name: "ci", url: "https://gh/1", status: "pass" },
    ]);
  });

  it("fills the branch into the command", async () => {
    const { exec, calls } = spyExecAnswering({ gh: { stdout: "[]" } });

    await listRuns(exec, github, "feat/login");

    expect(calls).toEqual([
      ["gh", "run", "list", "--branch", "feat/login", "--json", "databaseId,name,status,conclusion,url"],
    ]);
  });
});
