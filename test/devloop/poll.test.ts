import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { poll } from "../../cmd/agent/extensions/devloop/poll.ts";

describe("a view that loads again and again", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("drops a load that finishes after it was stopped", async () => {
    let finish!: (view: string) => void;
    const seen: string[] = [];
    const { stop } = poll(
      () => new Promise<string>((resolve) => (finish = resolve)),
      (view) => seen.push(view),
      () => 1000,
    );

    stop();
    finish("late");
    await vi.runAllTimersAsync();

    expect(seen).toEqual([]);
  });

  it("cancels a load that is still going when it is stopped", async () => {
    let given: AbortSignal | undefined;
    const { stop } = poll(
      (signal) => {
        given = signal;
        return new Promise<string>(() => {});
      },
      () => {},
      () => 1000,
    );
    const whileLoading = given?.aborted;

    stop();

    expect([whileLoading, given?.aborted]).toEqual([false, true]);
  });

  it("loads no more once it is stopped from inside its own view", async () => {
    let loads = 0;
    const { stop } = poll(
      async () => ++loads,
      () => stop(),
      () => 1000,
    );

    await vi.advanceTimersByTimeAsync(5000);

    expect(loads).toBe(1);
  });

  it("keeps loading after a load that fails", async () => {
    let loads = 0;
    const seen: number[] = [];
    const load = async () => {
      if (++loads === 1) throw new Error("spawn gh ENOENT");
      return loads;
    };
    const { stop } = poll(
      load,
      (view) => seen.push(view),
      () => 1000,
    );

    await vi.advanceTimersByTimeAsync(2000);
    stop();

    expect(seen).toEqual([2, 3]);
  });

  it("starts over at once when asked to, dropping the load it was waiting for, and never again once stopped", async () => {
    const seen: string[] = [];
    let round = 0;
    const polling = poll(
      () => new Promise<string>((resolve) => setTimeout(() => resolve(`round ${++round}`), 400)),
      (view) => seen.push(view),
      () => 1000,
    );

    await vi.advanceTimersByTimeAsync(200);
    polling.restart();
    await vi.advanceTimersByTimeAsync(400);
    const afterStartingOver = [...seen];
    polling.stop();
    polling.restart();
    await vi.advanceTimersByTimeAsync(5000);

    expect([afterStartingOver, seen]).toEqual([["round 2"], ["round 2"]]);
  });

  it("keeps loading after a view that throws", async () => {
    let loads = 0;
    const { stop } = poll(
      async () => ++loads,
      () => {
        throw new Error("the screen is gone");
      },
      () => 1000,
    );

    await vi.advanceTimersByTimeAsync(2000);
    stop();

    expect(loads).toBe(3);
  });

  it("loads at once, then again a full interval after each load finishes", async () => {
    let loads = 0;
    const seen: number[] = [];
    const slowLoad = () =>
      new Promise<number>((resolve) => setTimeout(() => resolve(++loads), 5000));
    const { stop } = poll(
      slowLoad,
      (view) => seen.push(view),
      () => 1000,
    );

    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(999);
    const beforeInterval = [...seen];
    await vi.advanceTimersByTimeAsync(1 + 5000);
    stop();

    expect([beforeInterval, seen]).toEqual([[1], [1, 2]]);
  });
});
