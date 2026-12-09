import { isDeepStrictEqual } from "node:util";
import { describeEnding, type Ending, reportWithItsLastOutput } from "./ending.ts";
import { HIGHEST_PORT, type ServerDefinition } from "./programs.ts";
import { quoteCommand } from "./typed-command.ts";

const ASK_ITS_PORT_EVERY_MS = 500;

type Ours = "starting" | "running" | "stopping";

export type ServerStatus = Ours | "idle" | "elsewhere" | "stopped" | "fail";

export type RunToItsEnd = (
  command: string[],
  given: { cwd?: string; env?: Record<string, string>; signal: AbortSignal; onOutput(soFar: string): void },
) => Promise<Ending>;

type World = {
  run: RunToItsEnd;
  answersOn(port: number): Promise<boolean>;
  changed(): void;
  crashed(report: string): void;
};

const OURS: ServerStatus[] = ["starting", "running", "stopping"];

export class Server {
  readonly kind = "server";
  private state: Exclude<ServerStatus, "elsewhere"> = "idle";
  private answersElsewhere = false;
  private printed = "";
  private watching?: (soFar: string) => void;
  private toldToStop?: AbortController;
  private gone: Promise<void> = Promise.resolve();
  private stopFollowingItsLogs: () => Promise<void> = async () => {};
  private copyList: Server[] = [];

  constructor(
    private readonly definition: ServerDefinition,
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

  copy(instance: number): Server | string {
    const { name, port } = this.definition;
    if (port === undefined) return `${name} names no port, so a copy would be the same program`;
    if (!Number.isInteger(instance) || instance < 1) return "The instance number must be a whole number from 1 up";
    if (port + instance > HIGHEST_PORT) {
      return `Instance ${instance} of ${name} would be past the highest port, ${HIGHEST_PORT}`;
    }
    const existing = this.copyList.find((copy) => copy.instance === instance);
    if (existing) return existing;
    const copy = new Server(this.definition, this.world, instance);
    this.copyList.push(copy);
    this.world.changed();
    return copy;
  }

  findUnusedInstance(): number {
    for (let instance = 1; ; instance++) if (!this.copyList.some((copy) => copy.instance === instance)) return instance;
  }

  forgetCopy(copy: Server): void {
    this.copyList = this.copyList.filter((other) => other !== copy);
    this.world.changed();
  }

  findRunning(): Server | undefined {
    return [this, ...this.copies].find((server) => server.isOurs);
  }

  get isBusy(): boolean {
    return this.state === "starting" || this.state === "stopping";
  }

  get isUp(): boolean {
    return this.isOurs;
  }

  findBrowserUrl(): { url: string } | { refusal: string } {
    if (this.port === undefined) return { refusal: `${this.name} names no port to open` };
    const isListening = this.status === "running" || this.status === "elsewhere";
    return isListening ? { url: `http://localhost:${this.port}` } : { refusal: `Start ${this.name} first` };
  }

  get status(): ServerStatus {
    return !this.isOurs && this.answersElsewhere ? "elsewhere" : this.state;
  }

  get isOurs(): boolean {
    return OURS.includes(this.state);
  }

  quoteCommand(): string {
    return quoteCommand(this.definition.command);
  }

  isAsWritten(definition: ServerDefinition): boolean {
    return isDeepStrictEqual(this.definition, definition);
  }

  toDefinition(): ServerDefinition {
    return this.definition;
  }

  readOutput(): string {
    return this.printed;
  }

  watchOutput(watch: (soFar: string) => void): () => void {
    this.watching = watch;
    return () => {
      this.watching = undefined;
    };
  }

  async check(): Promise<void> {
    const { port } = this;
    if (port === undefined || this.state === "starting" || this.state === "stopping") return;
    const answers = await this.world.answersOn(port);
    if (this.state !== "running") this.answersElsewhere = answers;
    else if (this.definition.stop && !answers) this.fail(`stopped by itself: it no longer answers on port ${port}`);
    this.world.changed();
  }

  async start(): Promise<void> {
    if (this.isOurs) return;
    await this.check();
    if (this.answersElsewhere) return;
    this.printed = "";
    this.become("starting");
    const toldToStop = new AbortController();
    this.toldToStop = toldToStop;
    const ending = this.run(this.definition.command, toldToStop.signal);
    if (this.definition.stop) await this.comeUpOnceStartedBy(ending, toldToStop.signal);
    else await this.stayUpUntil(ending, toldToStop.signal);
  }

  async stop(): Promise<void> {
    if (!this.isOurs) return;
    if (this.state !== "stopping") {
      this.become("stopping");
      this.toldToStop?.abort();
      if (this.definition.stop) this.gone = this.stopWithItsOwnCommand(this.definition.stop);
    }
    await this.gone;
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private async stayUpUntil(ending: Promise<Ending>, toldToStop: AbortSignal): Promise<void> {
    this.gone = ending.then((ended) => {
      if (toldToStop.aborted) this.become("stopped");
      else this.fail(`stopped by itself: ${this.quoteCommand()}${describeEnding(ended)}`);
    });
    if (this.port === undefined) this.become("running");
    else await this.becomeRunningOnceItsPortAnswers(this.port, toldToStop);
  }

  private async comeUpOnceStartedBy(starting: Promise<Ending>, toldToStop: AbortSignal): Promise<void> {
    const started = await starting;
    if (toldToStop.aborted) return;
    if (started.code !== 0) return this.fail(`could not start: ${this.quoteCommand()}${describeEnding(started)}`);
    if (this.port === undefined) this.become("running");
    else await this.becomeRunningOnceItsPortAnswers(this.port, toldToStop);
    if (this.state === "running" && this.definition.logs) this.followItsLogs(this.definition.logs);
  }

  private followItsLogs(logs: string[]): void {
    const toldToStop = new AbortController();
    const ended = this.run(logs, toldToStop.signal);
    this.stopFollowingItsLogs = async () => {
      toldToStop.abort();
      await ended;
    };
  }

  private async becomeRunningOnceItsPortAnswers(port: number, toldToStop: AbortSignal): Promise<void> {
    while (this.state === "starting" && !toldToStop.aborted) {
      if (await this.world.answersOn(port)) {
        if (this.state === "starting" && !toldToStop.aborted) this.become("running");
        return;
      }
      await new Promise((later) => setTimeout(later, ASK_ITS_PORT_EVERY_MS));
    }
  }

  private async stopWithItsOwnCommand(stop: string[]): Promise<void> {
    await this.stopFollowingItsLogs();
    const stopped = await this.run(stop, new AbortController().signal);
    this.become(stopped.code === 0 ? "stopped" : "fail");
  }

  private run(command: string[], signal: AbortSignal): Promise<Ending> {
    const before = this.printed;
    return this.world.run(command, {
      cwd: this.definition.cwd,
      env: this.port === undefined ? undefined : { PORT: String(this.port) },
      signal,
      onOutput: (soFar) => {
        this.printed = before + soFar;
        this.watching?.(this.printed);
      },
    });
  }

  private fail(how: string): void {
    void this.stopFollowingItsLogs();
    this.become("fail");
    this.world.crashed(reportWithItsLastOutput(`Server ${this.name} ${how}`, this.printed));
  }

  private become(state: Exclude<ServerStatus, "elsewhere">): void {
    this.state = state;
    this.world.changed();
  }
}
