import { describe, expect, it } from "vitest";
import { loadPrsView, loadRunsView } from "../../cmd/agent/extensions/devloop/feed.ts";
import type { PrSource } from "../../cmd/agent/extensions/devloop/prs.ts";
import type { Provider } from "../../cmd/agent/extensions/devloop/runs.ts";
import { mockExec } from "./doubles.ts";

const provider: Provider = {
  list: ["gh", "run", "list", "--branch", "{branch}", "--json", "databaseId,name,status,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["status"] },
  status: { success: "pass" },
};

const prs: PrSource = {
  list: ["gh", "pr", "list", "--search", "{search}", "--json", "number,title,headRefName,url"],
  fields: { id: "number", title: "title", branch: "headRefName", url: "url" },
  open: ["gh", "pr", "view", "{id}", "--web"],
};

const notARepo = { git: { stderr: "fatal: not a git repository\n", code: 128 } };

describe("loadPrsView", () => {
  it("shows why git could not be run at all", async () => {
    const exec = async () => {
      throw new Error("spawn git ENOENT");
    };

    expect([await loadPrsView(exec, prs, ["author:@me"]), await loadRunsView(exec, provider)]).toEqual([
      { currentBranch: "", error: "spawn git ENOENT" },
      { branch: "", error: "spawn git ENOENT" },
    ]);
  });

  it("says git failed, with its exit code, when git says nothing about why", async () => {
    const { exec } = mockExec({ git: { code: 128 } });

    expect(await loadPrsView(exec, prs, ["author:@me"])).toEqual({ currentBranch: "", error: "git exited with 128" });
  });

  it("says plainly when the folder is not a git repository", async () => {
    const { exec } = mockExec(notARepo);

    expect(await loadPrsView(exec, prs, ["author:@me"])).toEqual({
      currentBranch: "",
      error: "Not a git repository",
    });
  });

  it("shows git's own words for any other failure", async () => {
    const { exec } = mockExec({ git: { stderr: "fatal: detected dubious ownership\n", code: 128 } });

    expect(await loadPrsView(exec, prs, ["author:@me"])).toEqual({
      currentBranch: "",
      error: "fatal: detected dubious ownership",
    });
  });

  it("keeps the branch beside the search's error", async () => {
    const { exec } = mockExec({ git: { stdout: "feat/login\n" }, gh: { stderr: "gh: not logged in\n", code: 4 } });

    expect(await loadPrsView(exec, prs, ["author:@me"])).toEqual({
      currentBranch: "feat/login",
      error: "gh: not logged in",
    });
  });
});

describe("loadRunsView", () => {
  it("says plainly when the folder is not a git repository", async () => {
    const { exec } = mockExec(notARepo);

    expect(await loadRunsView(exec, provider)).toEqual({ branch: "", error: "Not a git repository" });
  });

  it("lists the current branch's runs", async () => {
    const { exec, calls } = mockExec({
      git: { stdout: "feat/login\n" },
      gh: { stdout: '[{"databaseId":1,"name":"ci","url":"u","status":"success"}]' },
    });

    expect(await loadRunsView(exec, provider)).toEqual({
      branch: "feat/login",
      runs: [{ id: "1", name: "ci", url: "u", status: "pass" }],
    });
    expect(calls[1]).toContain("feat/login");
  });

  it("lists the runs of the branch it is given, without asking git", async () => {
    const { exec, calls } = mockExec({ gh: { stdout: "[]" } });

    expect({
      view: await loadRunsView(exec, provider, "perf/cache"),
      commands: calls.map(([command]) => command),
    }).toEqual({
      view: { branch: "perf/cache", runs: [] },
      commands: ["gh"],
    });
  });

  it("keeps the branch beside the provider's error", async () => {
    const { exec } = mockExec({
      git: { stdout: "feat/login\n" },
      gh: { stderr: "gh: To get started with GitHub CLI, please run: gh auth login\n", code: 4 },
    });

    expect(await loadRunsView(exec, provider)).toEqual({
      branch: "feat/login",
      error: "gh: To get started with GitHub CLI, please run: gh auth login",
    });
  });
});
