import type { Result, Runner } from "./runners.ts";

const TAIL_LINES = 40;

export type RunnerStatus = Result["status"] | "idle" | "running";

type World = {
  run(definition: Runner, signal: AbortSignal): Promise<Result>;
  now(): number;
};

export class TestRunner {
  private startedAt?: number;
  private result?: Result;
  private waiting = false;
  private stopping?: AbortController;

  constructor(
    readonly definition: Runner,
    private readonly world: World,
  ) {}

  get name(): string {
    return this.definition.name;
  }

  get status(): RunnerStatus {
    return this.startedAt === undefined ? (this.result?.status ?? "idle") : "running";
  }

  get last(): Result | undefined {
    return this.result;
  }

  elapsed(): number | undefined {
    return this.startedAt === undefined ? undefined : this.world.now() - this.startedAt;
  }

  async run(everythingStops = new AbortController().signal): Promise<Result | undefined> {
    if (this.startedAt !== undefined) return undefined;
    const stopping = new AbortController();
    this.stopping = stopping;
    this.waiting = false;
    this.startedAt = this.world.now();
    const stopped = AbortSignal.any([everythingStops, stopping.signal]);
    const result = await this.world.run(this.definition, stopped);
    if (stopping.signal.aborted && this.stopping === stopping && this.result?.status === "stopped")
      this.result = { ...this.result, output: result.output };
    if (stopped.aborted) return undefined;
    this.result = result;
    this.startedAt = undefined;
    return result;
  }

  failureReport(): string | undefined {
    if (this.result?.status !== "fail") return undefined;
    const { name, command } = this.definition;
    const tail = this.result.output.trimEnd().split("\n").slice(-TAIL_LINES);
    return [`Test runner ${name} failed: ${command.join(" ")}`, "", ...tail].join("\n");
  }

  queue(): void {
    this.waiting = true;
  }

  get isQueued(): boolean {
    return this.waiting;
  }

  stop(): void {
    this.stopping?.abort();
    this.waiting = false;
    const ms = this.elapsed();
    if (ms !== undefined) this.result = { status: "stopped", output: "", ms };
    this.startedAt = undefined;
  }
}
