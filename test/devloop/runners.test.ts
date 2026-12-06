import { describe, expect, it, vi } from "vitest";
import { readRunners, runRunner } from "../../cmd/agent/extensions/devloop/runners.ts";

describe("readRunners", () => {
  it("names a file that is not JSON, listing no runners", () => {
    expect(readRunners({ path: ".pi/test-runners.json", text: "{ runners: " })).toEqual({
      runners: [],
      problems: ["The file is not valid JSON (.pi/test-runners.json)"],
    });
  });

  it("names the field that is wrong, listing no runners", () => {
    const text = JSON.stringify({ runners: [{ name: "jest", command: "npx jest" }] });

    expect(readRunners({ path: "r.json", text })).toEqual({
      runners: [],
      problems: ["runners.0.command must be array (r.json)"],
    });
  });

  it("tells a missing file apart from one that lists its runners", () => {
    const runners = [{ name: "specs", command: ["go", "test", "./..."] }];

    expect([
      readRunners({ path: "r.json" }),
      readRunners({ path: "r.json", text: JSON.stringify({ runners }) }),
    ]).toEqual([{ problems: [] }, { runners, problems: [] }]);
  });
});

describe("runRunner", () => {
  it("fails a runner whose command exits non-zero, keeping what it printed", async () => {
    const exec = async () => ({ stdout: "1 failed\n", stderr: "expected 2 to be 3\n", code: 1 });

    const result = await runRunner(exec, { name: "jest", command: ["npx", "jest"] });

    expect({ status: result.status, output: result.output }).toEqual({
      status: "fail",
      output: "1 failed\nexpected 2 to be 3\n",
    });
  });

  it("fails a runner whose command cannot start, saying why", async () => {
    const exec = async () => {
      throw new Error("spawn npx ENOENT");
    };

    const result = await runRunner(exec, { name: "jest", command: ["npx", "jest"] });

    expect([result.status, result.output]).toEqual(["fail", "spawn npx ENOENT"]);
  });

  it("keeps only the last 64 KiB of a long output", async () => {
    const exec = async () => ({ stdout: `start${"x".repeat(70 * 1024)}end`, stderr: "", code: 0 });

    const { output } = await runRunner(exec, { name: "go", command: ["go", "test"] });

    expect([output.length, output.startsWith("start"), output.endsWith("end")]).toEqual([64 * 1024, false, true]);
  });

  it("runs the command so that stopping the runner stops the command", async () => {
    const stopping = new AbortController();
    const stopped: boolean[] = [];
    const exec = async (_command: string, _args: string[], options?: { signal?: AbortSignal }) => {
      options?.signal?.addEventListener("abort", () => stopped.push(true));
      return { stdout: "", stderr: "", code: 0 };
    };

    await runRunner(exec, { name: "go", command: ["go", "test"] }, stopping.signal);
    stopping.abort();

    expect(stopped).toEqual([true]);
  });

  it("runs the command in the runner's folder, timing it", async () => {
    vi.useFakeTimers();
    const calls: unknown[] = [];
    const exec = async (command: string, args: string[], options?: { cwd?: string }) => {
      calls.push([command, args, options?.cwd]);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { stdout: "ok\n", stderr: "", code: 0 };
    };

    const running = runRunner(exec, { name: "jest", command: ["npx", "jest", "pass"], cwd: "test/fixtures" });
    await vi.advanceTimersByTimeAsync(1500);
    const result = await running;
    vi.useRealTimers();

    expect({ calls, result }).toEqual({
      calls: [["npx", ["jest", "pass"], "test/fixtures"]],
      result: { status: "pass", output: "ok\n", ms: 1500 },
    });
  });
});
