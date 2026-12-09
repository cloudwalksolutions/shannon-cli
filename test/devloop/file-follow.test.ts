import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchFile } from "../../cmd/agent/extensions/devloop/file-follow.ts";

function watchStubFile(modifiedAt: number | undefined, failures: string[] = []) {
  const file = { modifiedAt };
  const changes = { count: 0 };
  const stop = watchFile(
    () => file.modifiedAt,
    () => changes.count++,
    1000,
    (error) => failures.push(error.message),
  );
  return { file, changes, stop };
}

describe("following a file", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("tells of nothing while the file stays as it was", () => {
    const { changes, stop } = watchStubFile(10);

    vi.advanceTimersByTime(5000);
    stop();

    expect(changes.count).toBe(0);
  });

  it("tells once each time the file appears, changes or goes away", () => {
    const { file, changes, stop } = watchStubFile(undefined);
    const told: number[] = [];

    for (const modifiedAt of [10, 20, undefined]) {
      file.modifiedAt = modifiedAt;
      vi.advanceTimersByTime(3000);
      told.push(changes.count);
    }
    stop();

    expect(told).toEqual([1, 2, 3]);
  });

  it("says why it could not read or reload the file, and goes on following it", () => {
    const failures: string[] = [];
    const file = { modifiedAt: 10 as number | undefined, reachable: false };
    let reloads = 0;
    const stop = watchFile(
      () => {
        if (!file.reachable) throw new Error("ENOTDIR: not a directory");
        return file.modifiedAt;
      },
      () => {
        reloads++;
        if (reloads === 1) throw new Error("the reload failed");
      },
      1000,
      (error) => failures.push(error.message),
    );

    file.reachable = true;
    vi.advanceTimersByTime(1000);
    file.modifiedAt = 20;
    vi.advanceTimersByTime(1000);
    file.reachable = false;
    vi.advanceTimersByTime(1000);
    stop();

    expect({ failures, reloads }).toEqual({
      failures: ["ENOTDIR: not a directory", "the reload failed", "ENOTDIR: not a directory"],
      reloads: 2,
    });
  });

  it("tells of nothing more once it is stopped", () => {
    const { file, changes, stop } = watchStubFile(10);

    stop();
    file.modifiedAt = 20;
    vi.advanceTimersByTime(3000);

    expect(changes.count).toBe(0);
  });
});
