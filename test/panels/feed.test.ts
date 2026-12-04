import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadView, poll } from "../../cmd/agent/extensions/panels/feed.ts";
import type { Exec, Provider } from "../../cmd/agent/extensions/panels/runs.ts";

const provider: Provider = {
  list: ["gh", "run", "list", "--branch", "{branch}", "--json", "databaseId,name,status,url"],
  fields: { id: "databaseId", name: "name", url: "url", status: ["status"] },
  status: { success: "pass" },
};

const scripted =
  (replies: Record<string, { stdout?: string; stderr?: string; code?: number }>): Exec =>
  async (command) => ({ stdout: "", stderr: "", code: 0, ...replies[command] });

describe("poll", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("drops a load that finishes after it was stopped", async () => {
    let finish!: (view: string) => void;
    const seen: string[] = [];
    const stop = poll(() => new Promise<string>((resolve) => (finish = resolve)), (view) => seen.push(view), 1000);

    stop();
    finish("late");
    await vi.runAllTimersAsync();

    expect(seen).toEqual([]);
  });

  it("loads at once, then again a full interval after each load finishes", async () => {
    let loads = 0;
    const seen: number[] = [];
    const slowLoad = () => new Promise<number>((resolve) => setTimeout(() => resolve(++loads), 5000));
    const stop = poll(slowLoad, (view) => seen.push(view), 1000);

    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(999);
    const beforeInterval = [...seen];
    await vi.advanceTimersByTimeAsync(1 + 5000);
    stop();

    expect([beforeInterval, seen]).toEqual([[1], [1, 2]]);
  });
});

describe("loadView", () => {
  it("shows git's own words when the folder is not a repository", async () => {
    const exec = scripted({ git: { stderr: "fatal: not a git repository\n", code: 128 } });

    expect(await loadView(exec, provider)).toEqual({ branch: "", error: "fatal: not a git repository" });
  });

  it("lists the current branch's runs", async () => {
    const calls: string[][] = [];
    const exec: Exec = async (command, args) => {
      calls.push([command, ...args]);
      if (command === "git") return { stdout: "feat/panels\n", stderr: "", code: 0 };
      return { stdout: '[{"databaseId":1,"name":"ci","url":"u","status":"success"}]', stderr: "", code: 0 };
    };

    expect(await loadView(exec, provider)).toEqual({
      branch: "feat/panels",
      runs: [{ id: "1", name: "ci", url: "u", status: "pass" }],
    });
    expect(calls[1]).toContain("feat/panels");
  });

  it("keeps the branch beside the provider's error", async () => {
    const exec = scripted({
      git: { stdout: "feat/panels\n" },
      gh: { stderr: "gh: To get started with GitHub CLI, please run: gh auth login\n", code: 4 },
    });

    expect(await loadView(exec, provider)).toEqual({
      branch: "feat/panels",
      error: "gh: To get started with GitHub CLI, please run: gh auth login",
    });
  });
});
