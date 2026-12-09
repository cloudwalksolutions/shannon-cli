import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followFile } from "../../cmd/agent/extensions/devloop/file-follow.ts";

function aFollowedFile(modifiedAt: number | undefined) {
  const file = { modifiedAt };
  const changes = { count: 0 };
  const stop = followFile(
    () => file.modifiedAt,
    () => changes.count++,
    1000,
  );
  return { file, changes, stop };
}

describe("following a file", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tells of nothing while the file stays as it was", () => {
    const { changes, stop } = aFollowedFile(10);

    vi.advanceTimersByTime(5000);
    stop();

    expect(changes.count).toBe(0);
  });

  it("tells once each time the file appears, changes or goes away", () => {
    const { file, changes, stop } = aFollowedFile(undefined);
    const told: number[] = [];

    for (const modifiedAt of [10, 20, undefined]) {
      file.modifiedAt = modifiedAt;
      vi.advanceTimersByTime(3000);
      told.push(changes.count);
    }
    stop();

    expect(told).toEqual([1, 2, 3]);
  });

  it("tells of nothing more once it is stopped", () => {
    const { file, changes, stop } = aFollowedFile(10);

    stop();
    file.modifiedAt = 20;
    vi.advanceTimersByTime(3000);

    expect(changes.count).toBe(0);
  });
});
