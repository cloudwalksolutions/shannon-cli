import { appendOutputTail, describeExit } from "./ending.ts";
import type { RunnerDefinition, RunResult } from "./runners.ts";
import { quoteCommand } from "./typed-command.ts";

export type JobStatus = RunResult["status"] | "idle" | "running" | "stopping";

export type RunCommand = (
  definition: RunnerDefinition,
  signal: AbortSignal,
  onOutput: (output: string) => void,
) => Promise<RunResult>;

const readClockMs = () => Math.round(performance.now());

const STATUS_PHRASES: Record<JobStatus, string> = {
  idle: "has not run",
  running: "is running",
  stopping: "is stopping",
  pass: "passed",
  fail: "failed",
  stopped: "was stopped",
};

export class Job {
  readonly kind = "job";
  readonly port = undefined;
  readonly isCopy = false;
  protected readonly label: string = "Job";
  private startedAt?: number;
  private result?: RunResult;
  private liveOutput?: string;
  private outputWatcher?: (output: string) => void;
  private isStopping = false;
  private stopController?: AbortController;

  private nextDefinition?: RunnerDefinition;

  constructor(
    private definition: RunnerDefinition,
    private readonly runCommand: RunCommand,
  ) {}

  get name(): string {
    return this.definition.name;
  }

  get isOnOlderDefinition(): boolean {
    return this.nextDefinition !== undefined;
  }

  redefine(definition: RunnerDefinition): void {
    if (this.isBusy) this.nextDefinition = definition;
    else this.definition = definition;
  }

  hasDefinition({ name, command, cwd }: RunnerDefinition): boolean {
    const own = this.toDefinition();
    const isSameCommand =
      own.command.length === command.length &&
      own.command.every((part, index) => part === command[index]);
    return own.name === name && isSameCommand && own.cwd === cwd;
  }

  quoteCommand(): string {
    return quoteCommand(this.definition.command);
  }

  toDefinition(): RunnerDefinition {
    return this.nextDefinition ?? this.definition;
  }

  readOutput(): string | undefined {
    return this.liveOutput ?? this.result?.output;
  }

  watchOutput(watch: (output: string) => void): () => void {
    this.outputWatcher = watch;
    return () => {
      this.outputWatcher = undefined;
    };
  }

  readLastMs(): number | undefined {
    return this.result?.ms;
  }

  get status(): JobStatus {
    if (this.isStopping) return "stopping";
    return this.startedAt === undefined ? (this.result?.status ?? "idle") : "running";
  }

  get isBusy(): boolean {
    return this.startedAt !== undefined || this.isStopping;
  }

  get isUp(): boolean {
    return this.isBusy;
  }

  readElapsedMs(): number | undefined {
    return this.startedAt === undefined ? undefined : readClockMs() - this.startedAt;
  }

  async run(stopAllSignal = new AbortController().signal): Promise<RunResult | undefined> {
    if (this.isBusy) return undefined;
    this.definition = this.toDefinition();
    this.nextDefinition = undefined;
    const stopController = new AbortController();
    this.stopController = stopController;
    this.startedAt = readClockMs();
    const stopSignal = AbortSignal.any([stopAllSignal, stopController.signal]);
    this.liveOutput = "";
    const result = await this.runCommand(this.definition, stopSignal, (output) => {
      this.liveOutput = output;
      this.outputWatcher?.(output);
    });
    this.liveOutput = undefined;
    if (this.isStopping && this.result) this.result = { ...this.result, output: result.output };
    this.isStopping = false;
    if (stopSignal.aborted) return undefined;
    this.result = result;
    this.startedAt = undefined;
    return result;
  }

  buildReport(): string {
    const { status } = this;
    const ended = status === "pass" || status === "fail" ? describeExit(this.result ?? {}) : "";
    const message = `${this.label} ${this.name} ${STATUS_PHRASES[status]}: ${this.quoteCommand()}${ended}`;
    const output = this.readOutput();
    return output === undefined ? message : appendOutputTail(message, output);
  }

  stop(): void {
    this.stopController?.abort();
    const ms = this.readElapsedMs();
    if (ms === undefined) return;
    this.result = { status: "stopped", output: "", ms };
    this.startedAt = undefined;
    this.isStopping = true;
  }
}
