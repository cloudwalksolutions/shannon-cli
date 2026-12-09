import { isDeepStrictEqual } from "node:util";
import type { Exec } from "./command.ts";
import type { FailureReports } from "./failure-reports.ts";
import {
  HIGHEST_PORT,
  type JobDefinition,
  type ProgramDefinitions,
  type ServerDefinition,
  validateProgram,
} from "./programs.ts";
import type { ProgramsFile } from "./programs-file.ts";
import { runCommandOf } from "./runners.ts";
import { Server } from "./server.ts";
import { TestRunner as Job } from "./test-runner.ts";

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

export const isCopy = (program: Program): boolean => isServer(program) && program.instance > 0;

const isUp = (program: Program) => (isServer(program) ? program.isOurs : program.isBusy);

export class ProjectPrograms {
  private readonly stoppingAll = new AbortController();
  private servers: Server[] | undefined;
  private jobs: Job[];
  private copies: Server[] = [];

  constructor(
    definitions: ProgramDefinitions | undefined,
    private readonly world: World,
  ) {
    this.servers = definitions?.servers.map((definition) => this.buildServer(definition));
    this.jobs = (definitions?.jobs ?? []).map((definition) => this.buildJob(definition));
  }

  get all(): Program[] | undefined {
    return this.servers && [...this.servers.flatMap((server) => [server, ...this.copiesOf(server)]), ...this.jobs];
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
    const problems = this.reloadFromFile();
    this.world.redraw();
    return problems;
  }

  add(kind: ProgramKind, definition: ServerDefinition): string | undefined {
    this.reloadFromFile();
    const refusal = validateProgram(definition, this.all ?? []);
    if (refusal) return refusal;
    return kind === "server"
      ? this.become([...(this.servers ?? []), this.buildServer(definition)], this.jobs)
      : this.become(this.servers ?? [], [...this.jobs, this.buildJob(definition)]);
  }

  change(program: Program, to: ServerDefinition): string | undefined {
    this.reloadFromFile();
    const held = this.find(program.name);
    if (!held) return `${program.name} is no longer in the file`;
    if (isCopy(held)) return `Edit ${held.toDefinition().name} instead`;
    const others = (this.all ?? []).filter((other) => other !== held);
    const refusal = this.refuseWhileUp(held) ?? validateProgram(to, others);
    if (refusal) return refusal;
    return this.become(
      (this.servers ?? []).map((server) => (server === held ? this.buildServer(to) : server)),
      this.jobs.map((job) => (job === held ? this.buildJob(to) : job)),
    );
  }

  remove(program: Program): string | undefined {
    this.reloadFromFile();
    const held = this.find(program.name);
    const refusal = held && this.refuseWhileUp(held);
    if (refusal) return refusal;
    if (held && isCopy(held)) return this.forgetCopy(held);
    return this.become(
      (this.servers ?? []).filter((server) => server !== held),
      this.jobs.filter((job) => job !== held),
    );
  }

  addCopy(program: Program, instance: number): Server | string {
    const written: ServerDefinition = program.toDefinition();
    const { name, port } = written;
    if (!isServer(program) || port === undefined) return `${name} names no port, so a copy would be the same program`;
    if (!Number.isInteger(instance) || instance < 1) return "The instance number must be a whole number from 1 up";
    if (port + instance > HIGHEST_PORT) {
      return `Instance ${instance} of ${name} would be past the highest port, ${HIGHEST_PORT}`;
    }
    const held = this.copies.find((copy) => copy.toDefinition() === written && copy.instance === instance);
    if (held) return held;
    const copy = this.buildServer(written, instance);
    this.copies.push(copy);
    this.world.redraw();
    return copy;
  }

  findUnusedInstance(program: Program): number {
    const used = this.copies.filter((copy) => copy.toDefinition() === program.toDefinition());
    for (let instance = 1; ; instance++) if (!used.some((copy) => copy.instance === instance)) return instance;
  }

  private forgetCopy(copy: Program): undefined {
    this.copies = this.copies.filter((other) => other !== copy);
    this.world.redraw();
  }

  private copiesOf(server: Server): Server[] {
    const itsCopies = this.copies.filter((copy) => copy.toDefinition() === server.toDefinition());
    return itsCopies.sort((one, other) => one.instance - other.instance);
  }

  private refuseWhileUp(program: Program): string | undefined {
    const up = this.findUp(program);
    return up && `Stop ${up.name} first`;
  }

  private findUp(program: Program): Program | undefined {
    const withItsCopies = isServer(program) && !isCopy(program) ? [program, ...this.copiesOf(program)] : [program];
    return withItsCopies.find(isUp);
  }

  private reloadFromFile(): string[] {
    const { programs: written, problems } = this.world.file.load();
    if (!written || problems.length > 0) return problems;
    const [servers, jobs] = [this.servers ?? [], this.jobs];
    const findOrBuild = <Held extends Program>(held: Held[], definition: ServerDefinition, running: () => Held) =>
      held.find((program) => isDeepStrictEqual(program.toDefinition(), definition)) ?? running();
    const serversWritten = written.servers.map((each) => findOrBuild(servers, each, () => this.buildServer(each)));
    const jobsWritten = written.jobs.map((each) => findOrBuild(jobs, each, () => this.buildJob(each)));
    const stillUp = servers.filter((server) => this.findUp(server) && !serversWritten.includes(server));
    this.servers = [...serversWritten, ...stillUp];
    this.jobs = [...jobsWritten, ...jobs.filter((job) => isUp(job) && !jobsWritten.includes(job))];
    return [];
  }

  private become(servers: Server[], jobs: Job[]): string | undefined {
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

  private buildServer(definition: ServerDefinition, instance = 0): Server {
    const { exec, answersOn, reports, redraw } = this.world;
    const world: ConstructorParameters<typeof Server>[1] = {
      run: ([command, ...args], given) => exec(command, args, given),
      answersOn,
      changed: redraw,
      crashed: (report) => reports.report(report),
    };
    return new Server(definition, world, instance);
  }

  private buildJob(definition: JobDefinition): Job {
    const run = (job: JobDefinition, signal: AbortSignal, onOutput: (soFar: string) => void) =>
      runCommandOf(this.world.exec, job, signal, onOutput);
    return new Job(definition, { run }, "Job");
  }
}
