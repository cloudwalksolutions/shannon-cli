import { isDeepStrictEqual } from "node:util";
import { appendOutputTail, describeExit, type Exit } from "./ending.ts";
import { HIGHEST_PORT, type ServerDefinition } from "./programs.ts";
import { quoteCommand } from "./typed-command.ts";

const PORT_POLL_MS = 500;

type OwnedStatus = "starting" | "running" | "stopping";

export type ServerStatus = OwnedStatus | "idle" | "elsewhere" | "stopped" | "fail";

export type RunToExit = (
  command: string[],
  options: {
    cwd?: string;
    env?: Record<string, string>;
    signal: AbortSignal;
    onOutput(output: string): void;
  },
) => Promise<Exit>;

type World = {
  run: RunToExit;
  isPortOpen(port: number): Promise<boolean>;
  onChange(): void;
  onCrash(report: string): void;
};

const OWNED_STATUSES: ServerStatus[] = ["starting", "running", "stopping"];

const STATUS_PHRASES: Record<ServerStatus, string> = {
  idle: "has not started",
  starting: "is starting",
  running: "is running",
  stopping: "is stopping",
  elsewhere: "is running elsewhere",
  stopped: "was stopped",
  fail: "failed",
};

export class Server {
  readonly kind = "server";
  private state: Exclude<ServerStatus, "elsewhere"> = "idle";
  private isPortOpenElsewhere = false;
  private output = "";
  private outputWatcher?: (output: string) => void;
  private stopController?: AbortController;
  private exited: Promise<void> = Promise.resolve();
  private stopLogStream: () => Promise<void> = async () => {};
  private copyList: Server[] = [];
  private nextDefinition?: ServerDefinition;

  constructor(
    private definition: ServerDefinition,
    private readonly world: World,
    readonly instance = 0,
  ) {}

  get name(): string {
    return this.instance === 0 ? this.definition.name : `${this.definition.name} #${this.instance}`;
  }

  get port(): number | undefined {
    return this.definition.port === undefined ? undefined : this.definition.port + this.instance;
  }

  get isCopy(): boolean {
    return this.instance > 0;
  }

  get copies(): Server[] {
    return this.copyList.toSorted((one, other) => one.instance - other.instance);
  }

  addCopy(instance: number): Server | string {
    const { name, port } = this.definition;
    if (port === undefined) return `${name} names no port, so a copy would be the same program`;
    if (!Number.isInteger(instance) || instance < 1)
      return "The instance number must be a whole number from 1 up";
    if (port + instance > HIGHEST_PORT) {
      return `Instance ${instance} of ${name} would be past the highest port, ${HIGHEST_PORT}`;
    }
    const existing = this.copyList.find((copy) => copy.instance === instance);
    if (existing) return existing;
    const copy = new Server(this.definition, this.world, instance);
    this.copyList.push(copy);
    this.world.onChange();
    return copy;
  }

  findUnusedInstance(): number {
    for (let instance = 1; ; instance++)
      if (!this.copyList.some((copy) => copy.instance === instance)) return instance;
  }

  removeCopy(copy: Server): void {
    this.copyList = this.copyList.filter((other) => other !== copy);
    this.world.onChange();
  }

  findRunning(): Server | undefined {
    return [this, ...this.copies].find((server) => server.isOwned);
  }

  get isBusy(): boolean {
    return this.state === "starting" || this.state === "stopping";
  }

  get isUp(): boolean {
    return this.isOwned;
  }

  findBrowserUrl(): { url: string } | { refusal: string } {
    if (this.port === undefined) return { refusal: `${this.name} names no port to open` };
    const isListening = this.status === "running" || this.status === "elsewhere";
    return isListening
      ? { url: `http://localhost:${this.port}` }
      : { refusal: `Start ${this.name} first` };
  }

  get status(): ServerStatus {
    return !this.isOwned && this.isPortOpenElsewhere ? "elsewhere" : this.state;
  }

  get isOwned(): boolean {
    return OWNED_STATUSES.includes(this.state);
  }

  quoteCommand(): string {
    return quoteCommand(this.definition.command);
  }

  hasDefinition(definition: ServerDefinition): boolean {
    return isDeepStrictEqual(this.toDefinition(), definition);
  }

  toDefinition(): ServerDefinition {
    return this.nextDefinition ?? this.definition;
  }

  get isOnOlderDefinition(): boolean {
    return this.nextDefinition !== undefined;
  }

  redefine(definition: ServerDefinition): void {
    if (this.isOwned) this.nextDefinition = definition;
    else this.definition = definition;
  }

  buildReport(): string {
    const message = `Server ${this.name} ${STATUS_PHRASES[this.status]}: ${this.quoteCommand()}`;
    return this.output ? appendOutputTail(message, this.output) : message;
  }

  readOutput(): string {
    return this.output;
  }

  watchOutput(watch: (output: string) => void): () => void {
    this.outputWatcher = watch;
    return () => {
      this.outputWatcher = undefined;
    };
  }

  async checkPort(): Promise<void> {
    const { port } = this;
    if (port === undefined || this.state === "starting" || this.state === "stopping") return;
    const isOpen = await this.world.isPortOpen(port);
    if (this.state !== "running") this.isPortOpenElsewhere = isOpen;
    else if (this.definition.stop && !isOpen)
      this.fail(`stopped by itself: it no longer answers on port ${port}`);
    this.world.onChange();
  }

  async start(): Promise<void> {
    if (this.isOwned) return;
    this.definition = this.toDefinition();
    this.nextDefinition = undefined;
    await this.checkPort();
    if (this.isPortOpenElsewhere) return;
    this.output = "";
    this.setState("starting");
    const stopController = new AbortController();
    this.stopController = stopController;
    const exit = this.run(this.definition.command, stopController.signal);
    if (this.definition.stop) await this.waitForDetachedStart(exit, stopController.signal);
    else await this.failIfProcessExits(exit, stopController.signal);
  }

  async stop(): Promise<void> {
    if (!this.isOwned) return;
    if (this.state !== "stopping") {
      this.setState("stopping");
      this.stopController?.abort();
      if (this.definition.stop) this.exited = this.runStopCommand(this.definition.stop);
    }
    await this.exited;
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private async failIfProcessExits(exit: Promise<Exit>, stopSignal: AbortSignal): Promise<void> {
    this.exited = exit.then((exited) => {
      if (stopSignal.aborted) this.setState("stopped");
      else this.fail(`stopped by itself: ${this.quoteCommand()}${describeExit(exited)}`);
    });
    if (this.port === undefined) this.setState("running");
    else await this.waitForPort(this.port, stopSignal);
  }

  private async waitForDetachedStart(
    startExit: Promise<Exit>,
    stopSignal: AbortSignal,
  ): Promise<void> {
    const started = await startExit;
    if (stopSignal.aborted) return;
    if (started.code !== 0)
      return this.fail(`could not start: ${this.quoteCommand()}${describeExit(started)}`);
    if (this.port === undefined) this.setState("running");
    else await this.waitForPort(this.port, stopSignal);
    if (this.state === "running" && this.definition.logs) this.streamLogs(this.definition.logs);
  }

  private streamLogs(logs: string[]): void {
    const stopController = new AbortController();
    const exit = this.run(logs, stopController.signal);
    this.stopLogStream = async () => {
      stopController.abort();
      await exit;
    };
  }

  private async waitForPort(port: number, stopSignal: AbortSignal): Promise<void> {
    while (this.state === "starting" && !stopSignal.aborted) {
      if (await this.world.isPortOpen(port)) {
        if (this.state === "starting" && !stopSignal.aborted) this.setState("running");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, PORT_POLL_MS));
    }
  }

  private async runStopCommand(stop: string[]): Promise<void> {
    await this.stopLogStream();
    const stopped = await this.run(stop, new AbortController().signal);
    this.setState(stopped.code === 0 ? "stopped" : "fail");
  }

  private run(command: string[], signal: AbortSignal): Promise<Exit> {
    const previousOutput = this.output;
    return this.world.run(command, {
      cwd: this.definition.cwd,
      env: this.port === undefined ? undefined : { PORT: String(this.port) },
      signal,
      onOutput: (output) => {
        this.output = previousOutput + output;
        this.outputWatcher?.(this.output);
      },
    });
  }

  private fail(reason: string): void {
    void this.stopLogStream();
    this.setState("fail");
    this.world.onCrash(appendOutputTail(`Server ${this.name} ${reason}`, this.output));
  }

  private setState(state: Exclude<ServerStatus, "elsewhere">): void {
    this.state = state;
    this.world.onChange();
  }
}
