import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchFollow } from "../../cmd/agent/extensions/devloop/branch-follow.ts";

const SETTLE_MS = 250;

function buildBranchFollow() {
  const switches: (string | undefined)[] = [];
  const branchFollow = new BranchFollow(SETTLE_MS, () => switches.push(branchFollow.branch));
  return { branchFollow, switches };
}

describe("BranchFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("switches to the last branch named once the naming settles", async () => {
    const { branchFollow, switches } = buildBranchFollow();

    branchFollow.follow("a");
    branchFollow.follow("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(switches).toEqual(["b"]);
  });

  it("does not switch to the branch it already follows", async () => {
    const { branchFollow, switches } = buildBranchFollow();
    branchFollow.follow("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    branchFollow.follow("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(switches).toEqual(["b"]);
  });

  it("follows the branch already shown without switching to it", async () => {
    const { branchFollow, switches } = buildBranchFollow();
    branchFollow.setShown("main");

    branchFollow.follow("main");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect({ switches, follows: branchFollow.branch }).toEqual({ switches: [], follows: "main" });
  });

  it("switches to nothing once it is stopped", async () => {
    const { branchFollow, switches } = buildBranchFollow();
    branchFollow.follow("c");

    branchFollow.stop();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect({ switches, follows: branchFollow.branch }).toEqual({ switches: [], follows: undefined });
  });
});
