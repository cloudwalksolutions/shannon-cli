import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchFollow } from "../../cmd/agent/extensions/devloop/branch-follow.ts";

describe("BranchFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("switches to the last branch named once the naming settles, not for one it follows or shows already", async () => {
    const switches: (string | undefined)[] = [];
    const follow = new BranchFollow(250, () => switches.push(follow.branch));

    follow.to("a");
    follow.to("b");
    await vi.advanceTimersByTimeAsync(250);
    follow.to("b");
    await vi.advanceTimersByTimeAsync(250);
    follow.showing("main");
    follow.to("main");
    await vi.advanceTimersByTimeAsync(250);
    follow.to("c");
    follow.stop();
    await vi.advanceTimersByTimeAsync(250);

    expect({ switches, follows: follow.branch }).toEqual({ switches: ["b"], follows: "main" });
  });
});
