import { describe, expect, it } from "vitest";
import { Checkout } from "../../cmd/agent/extensions/devloop/checkout.ts";
import { spyExecWithReplies } from "./doubles.ts";

describe("the branch that is checked out", () => {
  it("names the branch that is checked out", async () => {
    const { exec } = spyExecWithReplies({ git: { stdout: "feat/login\n" } });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({ name: "feat/login" });
  });

  it("says no branch is checked out, in place of a branch called HEAD, on a detached commit", async () => {
    const { exec } = spyExecWithReplies({ git: { stdout: "HEAD\n" } });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({
      error: "No branch is checked out",
    });
  });

  it("shows why git could not be run at all", async () => {
    const exec = async () => {
      throw new Error("spawn git ENOENT");
    };

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({ error: "spawn git ENOENT" });
  });

  it("says git failed, with its exit code, when git says nothing about why", async () => {
    const { exec } = spyExecWithReplies({ git: { code: 128 } });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({ error: "git exited with 128" });
  });

  it("says plainly when the folder is not a git repository", async () => {
    const { exec } = spyExecWithReplies({
      git: { stderr: "fatal: not a git repository\n", code: 128 },
    });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({ error: "Not a git repository" });
  });

  it("shows git's words without the codes that would clear or colour the screen", async () => {
    const { exec } = spyExecWithReplies({
      git: { stderr: "\x1b[2J\x1b[31mfatal:\x1b[0m bad object\n", code: 128 },
    });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({ error: "fatal: bad object" });
  });

  it("shows git's own words for any other failure", async () => {
    const { exec } = spyExecWithReplies({
      git: { stderr: "fatal: detected dubious ownership\n", code: 128 },
    });

    expect(await new Checkout(exec).readCurrentBranch()).toEqual({
      error: "fatal: detected dubious ownership",
    });
  });
});
