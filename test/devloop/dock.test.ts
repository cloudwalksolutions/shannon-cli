import { stripVTControlCharacters } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DockUi, RunsDock } from "../../cmd/agent/extensions/devloop/dock.ts";
import type { RunsView } from "../../cmd/agent/extensions/devloop/panel.ts";

const plain = { fg: (_token: string, text: string) => text };

type Opened = { options: unknown; component: { render(width: number): readonly string[] }; closed: boolean };

function fakeUi() {
  const opened: Opened[] = [];
  const renders = { count: 0 };
  const custom = (factory: (...args: unknown[]) => Opened["component"], options: unknown) =>
    new Promise<void>((resolve) => {
      const entry: Opened = { options, component: { render: () => [] }, closed: false };
      const tui = { requestRender: () => renders.count++ };
      const done = () => {
        entry.closed = true;
        resolve();
      };
      entry.component = factory(tui, plain, {}, done);
      opened.push(entry);
    });
  return { opened, renders, custom: custom as unknown as DockUi["custom"] };
}

describe("RunsDock", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops loading once it is closed", async () => {
    const ui = fakeUi();
    let loads = 0;
    const dock = new RunsDock(ui, async (): Promise<RunsView> => ({ branch: `b${++loads}`, runs: [] }), {
      everyMs: 1000,
      width: "35%",
    });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    dock.toggle();
    await vi.advanceTimersByTimeAsync(10_000);

    expect({ loads, closed: ui.opened[0].closed }).toEqual({ loads: 1, closed: true });
  });

  it("spins a running run's icon until it is closed", async () => {
    const ui = fakeUi();
    const view: RunsView = { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "running" }] };
    const dock = new RunsDock(ui, async () => view, { everyMs: 60_000, width: "35%" });
    const icon = () => stripVTControlCharacters(ui.opened[0].component.render(20)[1]).slice(2, 3);

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);
    const first = icon();
    await vi.advanceTimersByTimeAsync(80);
    const second = icon();
    dock.toggle();
    const rendersWhenClosed = ui.renders.count;
    await vi.advanceTimersByTimeAsync(800);

    expect({ first, second, rendersAfterClose: ui.renders.count - rendersWhenClosed }).toEqual({
      first: "⠋",
      second: "⠙",
      rendersAfterClose: 0,
    });
  });

  it("opens on the right at its width without taking the keyboard, framing the branch's runs", async () => {
    const ui = fakeUi();
    const view: RunsView = { branch: "main", runs: [{ id: "1", name: "ci", url: "", status: "pass" }] };
    const dock = new RunsDock(ui, async () => view, { everyMs: 1000, width: "40%" });

    dock.toggle();
    await vi.advanceTimersByTimeAsync(0);

    const [{ options, component }] = ui.opened;
    expect(options).toEqual({
      overlay: true,
      overlayOptions: { anchor: "top-right", width: "40%", nonCapturing: true },
    });
    expect(component.render(16).map(stripVTControlCharacters)).toEqual([
      "╭─ Runs · main ╮",
      "│ ✓ ci         │",
      "╰──────────────╯",
    ]);
  });
});
