import { describe, expect, it, vi } from "vitest";
import { runDefinition } from "../../cmd/agent/extensions/devloop/runners.ts";

describe("a test runner's command", () => {
  it("fails a runner whose command exits non-zero, keeping what it printed", async () => {
    const exec = async () => ({ stdout: "1 failed\n", stderr: "expected 2 to be 3\n", code: 1 });

    const result = await runDefinition(exec, { name: "jest", command: ["npx", "jest"] });

    expect({ status: result.status, output: result.output }).toEqual({
      status: "fail",
      output: "1 failed\nexpected 2 to be 3\n",
    });
  });

  it("says how the command ended: with which exit code, and by which signal when it was stopped from outside", async () => {
    const endedBy = async (ended: { code: number; signal?: string }) => {
      const { code, signal } = await runDefinition(
        async () => ({ stdout: "", stderr: "", ...ended }),
        {
          name: "jest",
          command: ["npx", "jest"],
        },
      );
      return { code, signal };
    };

    expect([await endedBy({ code: 3 }), await endedBy({ code: 137, signal: "SIGKILL" })]).toEqual([
      { code: 3, signal: undefined },
      { code: 137, signal: "SIGKILL" },
    ]);
  });

  it("fails a runner whose command cannot start, saying why", async () => {
    const exec = async () => {
      throw new Error("spawn npx ENOENT");
    };

    const result = await runDefinition(exec, { name: "jest", command: ["npx", "jest"] });

    expect([result.status, result.output]).toEqual(["fail", "spawn npx ENOENT"]);
  });

  it("keeps only the last 64 KiB of a long output", async () => {
    const exec = async () => ({ stdout: `start${"x".repeat(70 * 1024)}end`, stderr: "", code: 0 });

    const { output } = await runDefinition(exec, { name: "go", command: ["go", "test"] });

    expect([output.length, output.startsWith("start"), output.endsWith("end")]).toEqual([
      64 * 1024,
      false,
      true,
    ]);
  });

  it("runs the command so that stopping the runner stops the command", async () => {
    const stopping = new AbortController();
    const stopped: boolean[] = [];
    const exec = async (_command: string, _args: string[], options?: { signal?: AbortSignal }) => {
      options?.signal?.addEventListener("abort", () => stopped.push(true));
      return { stdout: "", stderr: "", code: 0 };
    };

    await runDefinition(exec, { name: "go", command: ["go", "test"] }, stopping.signal);
    stopping.abort();

    expect(stopped).toEqual([true]);
  });

  it("passes on what the command has printed so far, each time it prints", async () => {
    const printed: string[] = [];
    const exec = async (
      _command: string,
      _args: string[],
      options?: { onOutput?(output: string): void },
    ) => {
      options?.onOutput?.("1 of 2\n");
      options?.onOutput?.("1 of 2\n2 of 2\n");
      return { stdout: "", stderr: "", code: 0 };
    };

    await runDefinition(exec, { name: "go", command: ["go", "test"] }, undefined, (output) =>
      printed.push(output),
    );

    expect(printed).toEqual(["1 of 2\n", "1 of 2\n2 of 2\n"]);
  });

  it("times the command rightly when the machine's date is set back while it runs", async () => {
    vi.useFakeTimers({ now: 5000 });
    const exec = async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { stdout: "", stderr: "", code: 0 };
    };

    const running = runDefinition(exec, { name: "jest", command: ["npx", "jest"] });
    vi.setSystemTime(0);
    await vi.advanceTimersByTimeAsync(1500);
    const { ms } = await running;
    vi.useRealTimers();

    expect(ms).toBe(1500);
  });

  it("runs the command in the runner's folder, timing it", async () => {
    vi.useFakeTimers();
    const calls: unknown[] = [];
    const exec = async (command: string, args: string[], options?: { cwd?: string }) => {
      calls.push([command, args, options?.cwd]);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { stdout: "ok\n", stderr: "", code: 0 };
    };

    const running = runDefinition(exec, {
      name: "jest",
      command: ["npx", "jest", "pass"],
      cwd: "test/fixtures",
    });
    await vi.advanceTimersByTimeAsync(1500);
    const result = await running;
    vi.useRealTimers();

    expect({ calls, result }).toEqual({
      calls: [["npx", ["jest", "pass"], "test/fixtures"]],
      result: { status: "pass", output: "ok\n", ms: 1500, code: 0 },
    });
  });
});
