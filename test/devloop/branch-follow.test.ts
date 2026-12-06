import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BranchFollow } from "../../cmd/agent/extensions/devloop/branch-follow.ts";

const SETTLE_MS = 250;

function following() {
  const switches: (string | undefined)[] = [];
  const follow = new BranchFollow(SETTLE_MS, () => switches.push(follow.branch));
  return { follow, switches };
}

describe("BranchFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("switches to the last branch named once the naming settles", async () => {
    const { follow, switches } = following();

    follow.to("a");
    follow.to("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(switches).toEqual(["b"]);
  });

  it("does not switch to the branch it already follows", async () => {
    const { follow, switches } = following();
    follow.to("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    follow.to("b");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(switches).toEqual(["b"]);
  });

  it("follows the branch already shown without switching to it", async () => {
    const { follow, switches } = following();
    follow.showing("main");

    follow.to("main");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect({ switches, follows: follow.branch }).toEqual({ switches: [], follows: "main" });
  });

  it("switches to nothing once it is stopped", async () => {
    const { follow, switches } = following();
    follow.to("c");

    follow.stop();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect({ switches, follows: follow.branch }).toEqual({ switches: [], follows: undefined });
  });
});
