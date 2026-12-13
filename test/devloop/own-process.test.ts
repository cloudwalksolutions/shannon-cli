import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  killRunningChildren,
  runInProcessGroup,
} from "../../cmd/agent/extensions/devloop/own-process.ts";

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function buildParentCommand() {
  const childPidPath = join(mkdtempSync(join(tmpdir(), "own-process-")), "pid");
  const command = ["sh", "-c", `sleep 300 & echo $! > ${childPidPath}; wait`];
  const waitForChildPid = async () => {
    await vi.waitFor(() =>
      expect(existsSync(childPidPath) && readFileSync(childPidPath, "utf8").trim()).toBeTruthy(),
    );
    return Number(readFileSync(childPidPath, "utf8"));
  };
  return { command, waitForChildPid };
}

describe.skipIf(process.platform === "win32")("a command run in a process group of its own", () => {
  it("ends with everything it started when it is stopped", async () => {
    const { command, waitForChildPid } = buildParentCommand();
    const stopping = new AbortController();
    const running = runInProcessGroup(command[0], command.slice(1), { signal: stopping.signal });
    const other = await waitForChildPid();

    stopping.abort();
    await running;

    await vi.waitFor(() => expect(isAlive(other)).toBe(false));
  });

  it("is stopped by force when it ignores being asked to stop", async () => {
    const ignoresTheAsk =
      "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)";
    const stopping = new AbortController();
    const running = runInProcessGroup(process.execPath, ["-e", ignoresTheAsk], {
      signal: stopping.signal,
      killAfterMs: 100,
    });
    await new Promise((soon) => setTimeout(soon, 300));

    stopping.abort();

    expect((await running).code).not.toBe(0);
  });

  it("is stopped as it starts when it was told to stop before that", async () => {
    const stoppedAlready = AbortSignal.abort();

    const ended = await runInProcessGroup("sleep", ["300"], { signal: stoppedAlready });

    expect(ended.code).not.toBe(0);
  }, 2000);

  it("leaves nothing running when everything is stopped at once, as at exit", async () => {
    const { command, waitForChildPid } = buildParentCommand();
    const running = runInProcessGroup(command[0], command.slice(1));
    const other = await waitForChildPid();

    killRunningChildren();
    await running;

    await vi.waitFor(() => expect(isAlive(other)).toBe(false));
  });

  it("keeps only the end of what a command prints, however much that is", async () => {
    const printsALot =
      "for (let i = 0; i < 400; i++) console.log('x'.repeat(1023)); console.log('THE END')";

    const { stdout, code } = await runInProcessGroup(process.execPath, ["-e", printsALot]);

    expect({ code, kept: stdout.length <= 64 * 1024, end: stdout.trimEnd().slice(-7) }).toEqual({
      code: 0,
      kept: true,
      end: "THE END",
    });
  });

  it("hands over what a command has printed so far while it still runs, on both of its outputs", async () => {
    const printed: string[] = [];
    const stopping = new AbortController();
    const running = runInProcessGroup("sh", ["-c", "echo started; echo warned >&2; sleep 300"], {
      signal: stopping.signal,
      onOutput: (output) => printed.push(output),
    });

    await vi.waitFor(() =>
      expect(printed.at(-1)?.split("\n").sort()).toEqual(["", "started", "warned"]),
    );
    stopping.abort();
    await running;
  });

  it("gives a command the variables it is run with, beside the session's own", async () => {
    const { stdout } = await runInProcessGroup(
      "sh",
      ["-c", 'echo "$FORCE_COLOR ${PATH:+has a path}"'],
      {
        env: { FORCE_COLOR: "1" },
      },
    );

    expect(stdout).toBe("1 has a path\n");
  });

  it("ends as a failure saying why when the command cannot be started", async () => {
    const ended = await runInProcessGroup("no-such-command-anywhere", []);

    expect({ failed: ended.code !== 0, why: ended.stderr }).toEqual({
      failed: true,
      why: expect.stringContaining("no-such-command-anywhere"),
    });
  });

  it("names the folder, not the command, when the folder to run it in is not there", async () => {
    const ended = await runInProcessGroup("sh", ["-c", "true"], { cwd: "/no/such/folder" });

    expect({ failed: ended.code !== 0, why: ended.stderr }).toEqual({
      failed: true,
      why: "There is no folder /no/such/folder to run sh in",
    });
  });

  it("says which signal ended a command that was stopped from outside", async () => {
    const ended = await runInProcessGroup("sh", ["-c", "kill -KILL $$"]);

    expect({ failed: ended.code !== 0, signal: ended.signal }).toEqual({
      failed: true,
      signal: "SIGKILL",
    });
  });

  it("says how a command ended that ran to its end", async () => {
    expect([
      (await runInProcessGroup("sh", ["-c", "echo done"])).code,
      (await runInProcessGroup("sh", ["-c", "exit 3"])).code,
    ]).toEqual([0, 3]);
  });
});
