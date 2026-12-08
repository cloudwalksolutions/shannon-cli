import { describeEnding, reportWithItsLastOutput } from "./ending.ts";
import type { Result, Runner } from "./runners.ts";
import { quoteCommand } from "./typed-command.ts";

export type RunnerStatus = Result["status"] | "idle" | "running" | "stopping";

type World = {
  run(definition: Runner, signal: AbortSignal, onOutput: (soFar: string) => void): Promise<Result>;
};

const now = () => Math.round(performance.now());

export class TestRunner {
  private startedAt?: number;
  private result?: Result;
  private printing?: string;
  private watching?: (soFar: string) => void;
  private waiting = false;
  private stillEnding = false;
  private stopping?: AbortController;

  constructor(
    private readonly definition: Runner,
    private readonly world: World,
    private readonly called = "Test runner",
  ) {}

  get name(): string {
    return this.definition.name;
  }

  isNamed(name: string): boolean {
    return this.definition.name === name;
  }

  runsAsWritten({ name, command, cwd }: Runner): boolean {
    const mine = this.definition;
    const sameCommand =
      mine.command.length === command.length && mine.command.every((part, at) => part === command[at]);
    return mine.name === name && sameCommand && mine.cwd === cwd;
  }

  quoteCommand(): string {
    return quoteCommand(this.definition.command);
  }

  toDefinition(): Runner {
    return this.definition;
  }

  lastOutput(): string | undefined {
    return this.printing ?? this.result?.output;
  }

  watchOutput(watch: (soFar: string) => void): () => void {
    this.watching = watch;
    return () => {
      this.watching = undefined;
    };
  }

  lastMs(): number | undefined {
    return this.result?.ms;
  }

  get status(): RunnerStatus {
    if (this.stillEnding) return "stopping";
    return this.startedAt === undefined ? (this.result?.status ?? "idle") : "running";
  }

  get isBusy(): boolean {
    return this.startedAt !== undefined || this.stillEnding;
  }

  elapsed(): number | undefined {
    return this.startedAt === undefined ? undefined : now() - this.startedAt;
  }

  async run(everythingStops = new AbortController().signal): Promise<Result | undefined> {
    if (this.isBusy) return undefined;
    const stopping = new AbortController();
    this.stopping = stopping;
    this.waiting = false;
    this.startedAt = now();
    const stopped = AbortSignal.any([everythingStops, stopping.signal]);
    this.printing = "";
    const result = await this.world.run(this.definition, stopped, (soFar) => {
      this.printing = soFar;
      this.watching?.(soFar);
    });
    this.printing = undefined;
    if (this.stillEnding && this.result) this.result = { ...this.result, output: result.output };
    this.stillEnding = false;
    if (stopped.aborted) return undefined;
    this.result = result;
    this.startedAt = undefined;
    return result;
  }

  failureReport(): string | undefined {
    if (this.result?.status !== "fail") return undefined;
    const failed = `${this.called} ${this.name} failed: ${this.quoteCommand()}${describeEnding(this.result)}`;
    return reportWithItsLastOutput(failed, this.result.output);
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
    if (ms === undefined) return;
    this.result = { status: "stopped", output: "", ms };
    this.startedAt = undefined;
    this.stillEnding = true;
  }
}
