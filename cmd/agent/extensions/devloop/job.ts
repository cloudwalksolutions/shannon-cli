import { describeEnding, reportWithItsLastOutput } from "./ending.ts";
import type { Result, Runner } from "./runners.ts";
import { quoteCommand } from "./typed-command.ts";

export type JobStatus = Result["status"] | "idle" | "running" | "stopping";

export type RunCommand = (
  definition: Runner,
  signal: AbortSignal,
  onOutput: (soFar: string) => void,
) => Promise<Result>;

const now = () => Math.round(performance.now());

export class Job {
  readonly kind = "job";
  readonly port = undefined;
  readonly isCopy = false;
  protected readonly label: string = "Job";
  private startedAt?: number;
  private result?: Result;
  private printing?: string;
  private outputWatcher?: (soFar: string) => void;
  private stillEnding = false;
  private stopping?: AbortController;

  constructor(
    private readonly definition: Runner,
    private readonly runCommand: RunCommand,
  ) {}

  get name(): string {
    return this.definition.name;
  }

  isAsWritten({ name, command, cwd }: Runner): boolean {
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

  readOutput(): string | undefined {
    return this.printing ?? this.result?.output;
  }

  watchOutput(watch: (soFar: string) => void): () => void {
    this.outputWatcher = watch;
    return () => {
      this.outputWatcher = undefined;
    };
  }

  lastMs(): number | undefined {
    return this.result?.ms;
  }

  get status(): JobStatus {
    if (this.stillEnding) return "stopping";
    return this.startedAt === undefined ? (this.result?.status ?? "idle") : "running";
  }

  get isBusy(): boolean {
    return this.startedAt !== undefined || this.stillEnding;
  }

  get isUp(): boolean {
    return this.isBusy;
  }

  elapsed(): number | undefined {
    return this.startedAt === undefined ? undefined : now() - this.startedAt;
  }

  async run(everythingStops = new AbortController().signal): Promise<Result | undefined> {
    if (this.isBusy) return undefined;
    const stopping = new AbortController();
    this.stopping = stopping;
    this.startedAt = now();
    const stopped = AbortSignal.any([everythingStops, stopping.signal]);
    this.printing = "";
    const result = await this.runCommand(this.definition, stopped, (soFar) => {
      this.printing = soFar;
      this.outputWatcher?.(soFar);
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
    const failed = `${this.label} ${this.name} failed: ${this.quoteCommand()}${describeEnding(this.result)}`;
    return reportWithItsLastOutput(failed, this.result.output);
  }

  stop(): void {
    this.stopping?.abort();
    const ms = this.elapsed();
    if (ms === undefined) return;
    this.result = { status: "stopped", output: "", ms };
    this.startedAt = undefined;
    this.stillEnding = true;
  }
}
