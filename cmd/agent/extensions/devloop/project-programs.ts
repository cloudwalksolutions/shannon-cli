import type { AgentReports } from "./agent-reports.ts";
import type { Exec } from "./command.ts";
import { Job } from "./job.ts";
import {
  type JobDefinition,
  type ProgramDefinitions,
  type ServerDefinition,
  validateProgram,
} from "./programs.ts";
import type { ProgramsFile } from "./programs-file.ts";
import { runDefinition } from "./runners.ts";
import { Server } from "./server.ts";
import { syncWithDefinitions } from "./sync-with-definitions.ts";

export type Program = Server | Job;

export type ProgramKind = "server" | "job";

type World = {
  exec: Exec;
  isPortOpen(port: number): Promise<boolean>;
  reports: AgentReports;
  redraw(): void;
  file: Pick<ProgramsFile, "load" | "save">;
};

export const isServer = (program: Program): program is Server => program instanceof Server;

export class ProjectPrograms {
  private readonly stopAllController = new AbortController();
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
    return (
      this.servers && [
        ...this.servers.flatMap((server) => [server, ...server.copies]),
        ...this.jobs,
      ]
    );
  }

  find(name: string): Program | undefined {
    return this.all?.find((program) => program.name === name);
  }

  isAnyRunning(): boolean {
    return (this.all ?? []).some((program) => program.isUp);
  }

  count(status: Program["status"]): number {
    return (this.all ?? []).filter((program) => program.status === status).length;
  }

  async checkPorts(): Promise<void> {
    await Promise.all(this.listServers().map((server) => server.checkPort()));
  }

  private listServers(): Server[] {
    return (this.all ?? []).filter(isServer);
  }

  async startOrRestart(program: Program): Promise<void> {
    if (isServer(program)) return program.isOwned ? program.restart() : program.start();
    const result = await program.run(this.stopAllController.signal);
    if (result) this.world.reports.reportFinish(program.name, program.buildReport());
    this.world.redraw();
  }

  async stop(program: Program): Promise<void> {
    await program.stop();
    this.world.redraw();
  }

  async stopAll(): Promise<void> {
    this.stopAllController.abort();
    for (const job of this.jobs) job.stop();
    await Promise.all(this.listServers().map((server) => server.stop()));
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

  change(program: Program, definition: ServerDefinition): string | undefined {
    this.syncWithFile();
    const current = this.find(program.name);
    if (!current) return `${program.name} is no longer in the file`;
    if (current.isCopy) return `Edit ${current.toDefinition().name} instead`;
    const others = (this.all ?? []).filter((other) => other !== current);
    const refusal = this.validateStopped(current) ?? validateProgram(definition, others);
    if (refusal) return refusal;
    return this.save(
      (this.servers ?? []).map((server) =>
        server === current ? this.buildServer(definition) : server,
      ),
      this.jobs.map((job) => (job === current ? this.buildJob(definition) : job)),
    );
  }

  remove(program: Program): string | undefined {
    this.syncWithFile();
    const current = this.find(program.name);
    const refusal = current && this.validateStopped(current);
    if (refusal) return refusal;
    if (current && isServer(current) && current.isCopy) {
      this.findOriginal(current)?.removeCopy(current);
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
    return original.addCopy(instance);
  }

  findUnusedInstance(program: Program): number {
    const original = isServer(program) ? this.findOriginal(program) : undefined;
    return original?.findUnusedInstance() ?? 1;
  }

  private findOriginal(server: Server): Server | undefined {
    if (!server.isCopy) return server;
    return (this.servers ?? []).find((original) => original.copies.includes(server));
  }

  private validateStopped(program: Program): string | undefined {
    const running = this.findRunning(program);
    return running && `Stop ${running.name} first`;
  }

  private findRunning(program: Program): Program | undefined {
    if (isServer(program) && !program.isCopy) return program.findRunning();
    return program.isUp ? program : undefined;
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
    this.jobs = syncWithDefinitions(
      this.jobs,
      definitions.jobs,
      (definition) => this.buildJob(definition),
      (job) => job.isUp,
    );
    return [];
  }

  private save(servers: Server[], jobs: Job[]): string | undefined {
    const saveError = this.world.file.save({
      servers: servers.map((server) => server.toDefinition()),
      jobs: jobs.map((job) => job.toDefinition()),
    });
    if (saveError) return saveError;
    this.servers = servers;
    this.jobs = jobs;
    this.world.redraw();
    return undefined;
  }

  private buildServer(definition: ServerDefinition): Server {
    const { exec, isPortOpen, reports, redraw } = this.world;
    const world: ConstructorParameters<typeof Server>[1] = {
      run: ([command, ...args], options) => exec(command, args, options),
      isPortOpen,
      onChange: redraw,
      onCrash: (report) => reports.reportFinish(definition.name, report),
    };
    return new Server(definition, world);
  }

  private buildJob(definition: JobDefinition): Job {
    const run = (job: JobDefinition, signal: AbortSignal, onOutput: (output: string) => void) =>
      runDefinition(this.world.exec, job, signal, onOutput);
    return new Job(definition, run);
  }
}
