import { describe, expect, it } from "vitest";
import { Checkout } from "../../cmd/agent/extensions/devloop/checkout.ts";
import { spyExecAnswering } from "./doubles.ts";

describe("Checkout", () => {
  it("names the branch that is checked out", async () => {
    const { exec } = spyExecAnswering({ git: { stdout: "feat/login\n" } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ name: "feat/login" });
  });

  it("says no branch is checked out, in place of a branch called HEAD, on a detached commit", async () => {
    const { exec } = spyExecAnswering({ git: { stdout: "HEAD\n" } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "No branch is checked out" });
  });

  it("shows why git could not be run at all", async () => {
    const exec = async () => {
      throw new Error("spawn git ENOENT");
    };

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "spawn git ENOENT" });
  });

  it("says git failed, with its exit code, when git says nothing about why", async () => {
    const { exec } = spyExecAnswering({ git: { code: 128 } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "git exited with 128" });
  });

  it("says plainly when the folder is not a git repository", async () => {
    const { exec } = spyExecAnswering({ git: { stderr: "fatal: not a git repository\n", code: 128 } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "Not a git repository" });
  });

  it("shows git's words without the codes that would clear or colour the screen", async () => {
    const { exec } = spyExecAnswering({ git: { stderr: "\x1b[2J\x1b[31mfatal:\x1b[0m bad object\n", code: 128 } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "fatal: bad object" });
  });

  it("shows git's own words for any other failure", async () => {
    const { exec } = spyExecAnswering({ git: { stderr: "fatal: detected dubious ownership\n", code: 128 } });

    expect(await new Checkout(exec).currentBranch()).toEqual({ error: "fatal: detected dubious ownership" });
  });
});
