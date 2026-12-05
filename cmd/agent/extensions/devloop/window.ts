import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type Component, matchesKey, type OverlayHandle, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { poll } from "./feed.ts";
import { frame } from "./frame.ts";
import { type Paint, RunsPanel, type RunsView } from "./panel.ts";
import { PrsPanel, type PrsView } from "./prs-panel.ts";
import type { Pr } from "./prs.ts";
import type { Result, Runner } from "./runners.ts";
import type { Run, Status } from "./runs.ts";
import { describeFailure, describeRunFailure } from "./tell-agent.ts";
import { TestsPanel } from "./tests-panel.ts";

const SPIN_MS = 80;

const SECTIONS = ["prs", "runs", "tests"] as const;

const ENDED: Record<Status, string> = {
  running: "is running",
  pass: "passed",
  fail: "failed",
  skipped: "was skipped",
  unknown: "ended",
};

type Section = (typeof SECTIONS)[number];

type Rendering = { requestRender(): void };

export type Docked = {
  resizeTo(widthPercent: number): void;
  answer(data: string): boolean;
  showOutput(title: string, text: string): void;
};

export type Feeds = {
  prs(scope: string): Promise<PrsView>;
  runs(branch?: string): Promise<RunsView>;
  open(pr: Pr): void;
  run(runner: Runner, signal: AbortSignal): Promise<Result>;
  tell(message: string): void;
  notify(message: string, level: "info" | "error"): void;
};

export type WindowOptions = {
  everyMs: number;
  watchMs: number;
  scopes: string[];
  runners?: Runner[];
  tellAgent: TellAgent;
  onTellAgent(tellAgent: TellAgent): void;
};

export type TellAgent = { tests: boolean; runs: boolean };

export class DevloopWindow implements Component {
  handle?: Pick<OverlayHandle, "focus" | "unfocus" | "isFocused">;
  private readonly prs: PrsPanel;
  private readonly panel: RunsPanel;
  private readonly tests: TestsPanel;
  private tellAgent: TellAgent;
  private testsRunning = 0;
  private readonly results = new Map<string, Result>();
  private readonly aborter = new AbortController();
  private title = "Runs";
  private section: Section = "prs";
  private ends: number[] = [];
  private running = false;
  private dragging = false;
  private draggedTo?: number;
  private stopPrs: () => void;
  private scopeIndex = 0;
  private stopRuns: () => void;
  private followed?: string;
  private watched?: string;
  private readonly spinner: ReturnType<typeof setInterval>;

  constructor(
    private readonly tui: Rendering,
    private readonly theme: Paint,
    private readonly keybindings: Pick<KeybindingsManager, "matches">,
    private readonly feeds: Feeds,
    private readonly options: WindowOptions,
    private readonly dock: Docked,
  ) {
    this.prs = new PrsPanel(theme);
    this.panel = new RunsPanel(theme);
    this.tests = new TestsPanel(theme);
    if (options.runners) this.tests.show(options.runners);
    this.tellAgent = options.tellAgent;
    this.stopPrs = this.pollPrs();
    this.stopRuns = this.pollRuns();
    this.spinner = setInterval(() => this.spin(), SPIN_MS);
  }

  private get scope(): string {
    return this.options.scopes[this.scopeIndex];
  }

  render(width: number): string[] {
    const focused = this.handle?.isFocused() ?? false;
    this.prs.focused = focused && this.section === "prs";
    this.panel.focused = focused && this.section === "runs";
    this.panel.watched = this.watched;
    this.tests.focused = focused && this.section === "tests";
    const inner = width - 4;
    const frames = [
      frame(this.theme, `PRs · ${this.scope}`, this.prs.render(inner), width, this.prs.focused),
      frame(this.theme, this.tellAgent.runs ? `${this.title} · tell agent` : this.title, this.panel.render(inner), width, this.panel.focused),
      frame(this.theme, this.tellAgent.tests ? "Tests · tell agent" : "Tests", this.tests.render(inner), width, this.tests.focused),
    ];
    let end = 0;
    this.ends = frames.map((lines) => (end += lines.length));
    return frames.flat();
  }

  handleInput(data: string): void {
    const { keybindings } = this;
    const chosen = { prs: this.prs, runs: this.panel, tests: this.tests }[this.section];
    if (this.dock.answer(data)) return;
    if (keybindings.matches(data, "tui.select.cancel")) this.handle?.unfocus();
    else if (matchesKey(data, "j") || keybindings.matches(data, "tui.select.down")) chosen.move(1);
    else if (matchesKey(data, "k") || keybindings.matches(data, "tui.select.up")) chosen.move(-1);
    else if (this.section === "prs" && keybindings.matches(data, "tui.select.confirm")) this.openChosen();
    else if (this.section === "prs" && matchesKey(data, "s")) this.nextScope();
    else if (this.section === "runs" && matchesKey(data, "w")) this.watchChosen();
    else if (this.section === "runs" && matchesKey(data, "t")) this.toggleTellAgent("runs");
    else if (this.section === "tests" && keybindings.matches(data, "tui.select.confirm")) this.runOrShowChosen();
    else if (this.section === "tests" && matchesKey(data, "r")) this.runChosen();
    else if (this.section === "tests" && matchesKey(data, "t")) this.toggleTellAgent("tests");
    else if (this.section === "tests" && matchesKey(data, "a")) void this.runAll();
    else return;
    this.follow();
    this.tui.requestRender();
  }

  handleMouse(event: Pick<TuiMouseEvent, "type" | "button" | "x" | "y" | "screenX" | "width">) {
    if (this.dragging) return this.drag(event);
    if (event.type !== "press" || event.button !== "left") return undefined;
    if (event.x === 0) {
      this.dragging = true;
      return { capture: true };
    }
    const below = this.ends.findIndex((end) => event.y < end);
    this.section = SECTIONS[below < 0 ? SECTIONS.length - 1 : below];
    this.handle?.focus();
    return { focus: true };
  }

  nextSection(): void {
    this.section = SECTIONS[(SECTIONS.indexOf(this.section) + 1) % SECTIONS.length];
    this.tui.requestRender();
  }

  invalidate(): void {
    this.prs.invalidate();
    this.panel.invalidate();
    this.tests.invalidate();
  }

  stop(): void {
    this.stopPrs();
    this.stopRuns();
    this.aborter.abort();
    clearInterval(this.spinner);
  }

  private showPrs(view: PrsView): void {
    this.prs.show(view);
    this.follow();
    this.tui.requestRender();
  }

  private nextScope(): void {
    this.scopeIndex = (this.scopeIndex + 1) % this.options.scopes.length;
    this.stopPrs();
    this.stopPrs = this.pollPrs();
  }

  private pollPrs(): () => void {
    const { scope } = this;
    return poll(() => this.feeds.prs(scope), (view) => this.showPrs(view), () => this.options.everyMs);
  }

  private runChosen(): void {
    const runner = this.tests.chosen();
    if (runner) void this.runTest(runner);
  }

  private runOrShowChosen(): void {
    const runner = this.tests.chosen();
    if (!runner) return;
    const last = this.results.get(runner.name);
    if (last?.status === "fail") this.dock.showOutput(`${runner.name} output`, last.output);
    else void this.runTest(runner);
  }

  private async runTest(runner: Runner): Promise<void> {
    this.tests.mark(runner.name, { status: "running" });
    this.testsRunning++;
    const result = await this.feeds.run(runner, this.aborter.signal);
    this.testsRunning--;
    this.results.set(runner.name, result);
    this.tests.mark(runner.name, result);
    if (result.status === "fail" && this.tellAgent.tests) this.feeds.tell(describeFailure(runner, result.output));
    this.tui.requestRender();
  }

  private async runAll(): Promise<void> {
    for (const runner of this.options.runners ?? []) await this.runTest(runner);
  }

  private toggleTellAgent(about: keyof TellAgent): void {
    this.tellAgent = { ...this.tellAgent, [about]: !this.tellAgent[about] };
    this.options.onTellAgent(this.tellAgent);
  }

  private openChosen(): void {
    const pr = this.prs.chosen();
    if (pr) this.feeds.open(pr);
  }

  private follow(): void {
    const branch = this.prs.chosen()?.branch;
    if (branch === this.followed) return;
    this.followed = branch;
    this.watched = undefined;
    this.stopRuns();
    this.stopRuns = this.pollRuns();
  }

  private pollRuns(): () => void {
    const branch = this.followed;
    const everyMs = () => (this.watched ? this.options.watchMs : this.options.everyMs);
    return poll(() => this.feeds.runs(branch), (view) => this.show(view), everyMs);
  }

  private watchChosen(): void {
    const run = this.panel.chosen();
    if (run?.status !== "running") return;
    this.watched = run.id;
    this.stopRuns();
    this.stopRuns = this.pollRuns();
  }

  private show(view: RunsView): void {
    const watched = view.runs?.find((run) => run.id === this.watched);
    if (watched && watched.status !== "running") this.ended(watched, view.branch);
    this.panel.show(view);
    this.title = view.branch ? `Runs · ${view.branch}` : "Runs";
    this.running = view.runs?.some((run) => run.status === "running") ?? false;
    this.tui.requestRender();
  }

  private ended(run: Run, branch: string): void {
    this.watched = undefined;
    const level = run.status === "fail" ? "error" : "info";
    this.feeds.notify(`Run ${run.name} ${ENDED[run.status]} on ${branch}`, level);
    if (run.status === "fail" && this.tellAgent.runs) this.feeds.tell(describeRunFailure(run, branch));
  }

  private drag({ type, x, screenX, width }: Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">) {
    const terminalWidth = screenX - x + width;
    if (type === "drag") this.draggedTo = ((terminalWidth - screenX) / terminalWidth) * 100;
    if (type === "release") {
      this.dragging = false;
      if (this.draggedTo !== undefined) this.dock.resizeTo(this.draggedTo);
      this.draggedTo = undefined;
    }
    return { handled: true };
  }

  private spin(): void {
    if (!this.running && this.testsRunning === 0) return;
    this.panel.tick();
    this.tests.tick();
    this.tui.requestRender();
  }
}
