import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runInItsOwnGroup, stopEverythingStillRunning } from "../../cmd/agent/extensions/devloop/own-process.ts";

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function aCommandThatStartsAnother() {
  const pidOfTheOther = join(mkdtempSync(join(tmpdir(), "own-process-")), "pid");
  const command = ["sh", "-c", `sleep 300 & echo $! > ${pidOfTheOther}; wait`];
  const theOther = async () => {
    await vi.waitFor(() =>
      expect(existsSync(pidOfTheOther) && readFileSync(pidOfTheOther, "utf8").trim()).toBeTruthy(),
    );
    return Number(readFileSync(pidOfTheOther, "utf8"));
  };
  return { command, theOther };
}

describe.skipIf(process.platform === "win32")("a command run in a process group of its own", () => {
  it("ends with everything it started when it is stopped", async () => {
    const { command, theOther } = aCommandThatStartsAnother();
    const stopping = new AbortController();
    const running = runInItsOwnGroup(command[0], command.slice(1), { signal: stopping.signal });
    const other = await theOther();

    stopping.abort();
    await running;

    await vi.waitFor(() => expect(isAlive(other)).toBe(false));
  });

  it("is stopped by force when it ignores being asked to stop", async () => {
    const ignoresTheAsk = "process.on('SIGTERM', () => {}); console.log('ready'); setInterval(() => {}, 1000)";
    const stopping = new AbortController();
    const running = runInItsOwnGroup(process.execPath, ["-e", ignoresTheAsk], {
      signal: stopping.signal,
      forceAfterMs: 100,
    });
    await new Promise((soon) => setTimeout(soon, 300));

    stopping.abort();

    expect((await running).code).not.toBe(0);
  });

  it("is stopped as it starts when it was told to stop before that", async () => {
    const stoppedAlready = AbortSignal.abort();

    const ended = await runInItsOwnGroup("sleep", ["300"], { signal: stoppedAlready });

    expect(ended.code).not.toBe(0);
  }, 2000);

  it("leaves nothing running when everything is stopped at once, as at exit", async () => {
    const { command, theOther } = aCommandThatStartsAnother();
    const running = runInItsOwnGroup(command[0], command.slice(1));
    const other = await theOther();

    stopEverythingStillRunning();
    await running;

    await vi.waitFor(() => expect(isAlive(other)).toBe(false));
  });

  it("keeps only the end of what a command prints, however much that is", async () => {
    const printsALot = "for (let i = 0; i < 400; i++) console.log('x'.repeat(1023)); console.log('THE END')";

    const { stdout, code } = await runInItsOwnGroup(process.execPath, ["-e", printsALot]);

    expect({ code, kept: stdout.length <= 64 * 1024, end: stdout.trimEnd().slice(-7) }).toEqual({
      code: 0,
      kept: true,
      end: "THE END",
    });
  });

  it("ends as a failure saying why when the command cannot be started", async () => {
    const ended = await runInItsOwnGroup("no-such-command-anywhere", []);

    expect({ failed: ended.code !== 0, why: ended.stderr }).toEqual({
      failed: true,
      why: expect.stringContaining("no-such-command-anywhere"),
    });
  });

  it("names the folder, not the command, when the folder to run it in is not there", async () => {
    const ended = await runInItsOwnGroup("sh", ["-c", "true"], { cwd: "/no/such/folder" });

    expect({ failed: ended.code !== 0, why: ended.stderr }).toEqual({
      failed: true,
      why: "There is no folder /no/such/folder to run sh in",
    });
  });

  it("says which signal ended a command that was stopped from outside", async () => {
    const ended = await runInItsOwnGroup("sh", ["-c", "kill -KILL $$"]);

    expect({ failed: ended.code !== 0, signal: ended.signal }).toEqual({ failed: true, signal: "SIGKILL" });
  });

  it("says how a command ended that ran to its end", async () => {
    expect([
      (await runInItsOwnGroup("sh", ["-c", "echo done"])).code,
      (await runInItsOwnGroup("sh", ["-c", "exit 3"])).code,
    ]).toEqual([0, 3]);
  });
});
