import type { Exec } from "./command.ts";
import type { FailureReports } from "./failure-reports.ts";
import { Job } from "./job.ts";
import { type JobDefinition, type ProgramDefinitions, type ServerDefinition, validateProgram } from "./programs.ts";
import type { ProgramsFile } from "./programs-file.ts";
import { runCommandOf } from "./runners.ts";
import { Server } from "./server.ts";
import { syncWithDefinitions } from "./sync-with-definitions.ts";

export type Program = Server | Job;

export type ProgramKind = "server" | "job";

type World = {
  exec: Exec;
  answersOn(port: number): Promise<boolean>;
  reports: FailureReports;
  redraw(): void;
  file: Pick<ProgramsFile, "load" | "save">;
};

export const isServer = (program: Program): program is Server => program instanceof Server;

export const isCopy = (program: Program): boolean => isServer(program) && program.isCopy;

const isUp = (program: Program) => (isServer(program) ? program.isOurs : program.isBusy);

export class ProjectPrograms {
  private readonly stoppingAll = new AbortController();
  private servers: Server[] | undefined;
  private jobs: Job[];

  constructor(
    definitions: ProgramDefinitions | undefined,
    private readonly world: World,
  ) {
    this.servers = definitions?.servers.map((definition) => this.buildServer(definition));
    this.jobs = (definitions?.jobs ?? []).map((definition) => this.buildJob(definition));
  }

  get all(): Program[] | undefined {
    return this.servers && [...this.servers.flatMap((server) => [server, ...server.copies]), ...this.jobs];
  }

  find(name: string): Program | undefined {
    return this.all?.find((program) => program.name === name);
  }

  isAnyRunning(): boolean {
    return (this.all ?? []).some(isUp);
  }

  count(status: Program["status"]): number {
    return (this.all ?? []).filter((program) => program.status === status).length;
  }

  async check(): Promise<void> {
    await Promise.all(this.serversAndCopies().map((server) => server.check()));
  }

  private serversAndCopies(): Server[] {
    return (this.all ?? []).filter(isServer);
  }

  async start(program: Program): Promise<void> {
    if (isServer(program)) return program.isOurs ? program.restart() : program.start();
    const result = await program.run(this.stoppingAll.signal);
    const failure = result && program.failureReport();
    if (failure) this.world.reports.report(failure);
    this.world.redraw();
  }

  async stop(program: Program): Promise<void> {
    await program.stop();
    this.world.redraw();
  }

  async stopAll(): Promise<void> {
    this.stoppingAll.abort();
    for (const job of this.jobs) job.stop();
    await Promise.all(this.serversAndCopies().map((server) => server.stop()));
  }

  reload(): string[] {
    const problems = this.syncWithFile();
    this.world.redraw();
    return problems;
  }

  add(kind: ProgramKind, definition: ServerDefinition): string | undefined {
    this.syncWithFile();
    const refusal = validateProgram(definition, this.all ?? []);
    if (refusal) return refusal;
    return kind === "server"
      ? this.save([...(this.servers ?? []), this.buildServer(definition)], this.jobs)
      : this.save(this.servers ?? [], [...this.jobs, this.buildJob(definition)]);
  }

  change(program: Program, to: ServerDefinition): string | undefined {
    this.syncWithFile();
    const current = this.find(program.name);
    if (!current) return `${program.name} is no longer in the file`;
    if (isCopy(current)) return `Edit ${current.toDefinition().name} instead`;
    const others = (this.all ?? []).filter((other) => other !== current);
    const refusal = this.refuseWhileRunning(current) ?? validateProgram(to, others);
    if (refusal) return refusal;
    return this.save(
      (this.servers ?? []).map((server) => (server === current ? this.buildServer(to) : server)),
      this.jobs.map((job) => (job === current ? this.buildJob(to) : job)),
    );
  }

  remove(program: Program): string | undefined {
    this.syncWithFile();
    const current = this.find(program.name);
    const refusal = current && this.refuseWhileRunning(current);
    if (refusal) return refusal;
    if (current && isServer(current) && current.isCopy) {
      this.findOriginal(current)?.forgetCopy(current);
      return undefined;
    }
    return this.save(
      (this.servers ?? []).filter((server) => server !== current),
      this.jobs.filter((job) => job !== current),
    );
  }

  addCopy(program: Program, instance: number): Server | string {
    const original = isServer(program) ? this.findOriginal(program) : undefined;
    if (!original) return `${program.name} names no port, so a copy would be the same program`;
    return original.copy(instance);
  }

  findUnusedInstance(program: Program): number {
    const original = isServer(program) ? this.findOriginal(program) : undefined;
    return original?.findUnusedInstance() ?? 1;
  }

  private findOriginal(server: Server): Server | undefined {
    if (!server.isCopy) return server;
    return (this.servers ?? []).find((each) => each.copies.includes(server));
  }

  private refuseWhileRunning(program: Program): string | undefined {
    const running = this.findRunning(program);
    return running && `Stop ${running.name} first`;
  }

  private findRunning(program: Program): Program | undefined {
    if (isServer(program) && !program.isCopy) return program.findRunning();
    return isUp(program) ? program : undefined;
  }

  private syncWithFile(): string[] {
    const { definitions, problems } = this.world.file.load();
    if (!definitions || problems.length > 0) return problems;
    this.servers = syncWithDefinitions(
      this.servers ?? [],
      definitions.servers,
      (definition) => this.buildServer(definition),
      (server) => this.findRunning(server) !== undefined,
    );
    this.jobs = syncWithDefinitions(this.jobs, definitions.jobs, (definition) => this.buildJob(definition), isUp);
    return [];
  }

  private save(servers: Server[], jobs: Job[]): string | undefined {
    const refused = this.world.file.save({
      servers: servers.map((server) => server.toDefinition()),
      jobs: jobs.map((job) => job.toDefinition()),
    });
    if (refused) return refused;
    this.servers = servers;
    this.jobs = jobs;
    this.world.redraw();
    return undefined;
  }

  private buildServer(definition: ServerDefinition): Server {
    const { exec, answersOn, reports, redraw } = this.world;
    const world: ConstructorParameters<typeof Server>[1] = {
      run: ([command, ...args], given) => exec(command, args, given),
      answersOn,
      changed: redraw,
      crashed: (report) => reports.report(report),
    };
    return new Server(definition, world);
  }

  private buildJob(definition: JobDefinition): Job {
    const run = (job: JobDefinition, signal: AbortSignal, onOutput: (soFar: string) => void) =>
      runCommandOf(this.world.exec, job, signal, onOutput);
    return new Job(definition, run);
  }
}
