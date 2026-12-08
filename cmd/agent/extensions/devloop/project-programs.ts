import { isDeepStrictEqual } from "node:util";
import type { Exec } from "./command.ts";
import type { FailureReports } from "./failure-reports.ts";
import { type JobDefinition, type ProgramDefinitions, type ServerDefinition, validateProgram } from "./programs.ts";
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

const isUp = (program: Program) => (isServer(program) ? program.isOurs : program.isBusy);

export class ProjectPrograms {
  private readonly stoppingAll = new AbortController();
  private servers: Server[] | undefined;
  private jobs: Job[];

  constructor(
    definitions: ProgramDefinitions | undefined,
    private readonly world: World,
  ) {
    this.servers = definitions?.servers.map((definition) => this.serverRunning(definition));
    this.jobs = (definitions?.jobs ?? []).map((definition) => this.jobRunning(definition));
  }

  get all(): Program[] | undefined {
    return this.servers && [...this.servers, ...this.jobs];
  }

  named(name: string): Program | undefined {
    return this.all?.find((program) => program.name === name);
  }

  anyRunning(): boolean {
    return (this.all ?? []).some(isUp);
  }

  count(status: Program["status"]): number {
    return (this.all ?? []).filter((program) => program.status === status).length;
  }

  async check(): Promise<void> {
    await Promise.all((this.servers ?? []).map((server) => server.check()));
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
    await Promise.all((this.servers ?? []).map((server) => server.stop()));
  }

  add(kind: ProgramKind, definition: ServerDefinition): string | undefined {
    this.takeInItsFile();
    const refusal = validateProgram(definition, this.all ?? []);
    if (refusal) return refusal;
    return kind === "server"
      ? this.become([...(this.servers ?? []), this.serverRunning(definition)], this.jobs)
      : this.become(this.servers ?? [], [...this.jobs, this.jobRunning(definition)]);
  }

  change(program: Program, to: ServerDefinition): string | undefined {
    this.takeInItsFile();
    const held = this.named(program.name);
    if (!held) return `${program.name} is no longer in the file`;
    const others = (this.all ?? []).filter((other) => other !== held);
    const refusal = this.refuseWhileUp(held) ?? validateProgram(to, others);
    if (refusal) return refusal;
    return this.become(
      (this.servers ?? []).map((server) => (server === held ? this.serverRunning(to) : server)),
      this.jobs.map((job) => (job === held ? this.jobRunning(to) : job)),
    );
  }

  remove(program: Program): string | undefined {
    this.takeInItsFile();
    const held = this.named(program.name);
    const refusal = held && this.refuseWhileUp(held);
    if (refusal) return refusal;
    return this.become(
      (this.servers ?? []).filter((server) => server !== held),
      this.jobs.filter((job) => job !== held),
    );
  }

  private refuseWhileUp(program: Program): string | undefined {
    return isUp(program) ? `Stop ${program.name} first` : undefined;
  }

  private takeInItsFile(): void {
    const { programs: written, problems } = this.world.file.load();
    if (!written || problems.length > 0) return;
    const [servers, jobs] = [this.servers ?? [], this.jobs];
    const asWritten = <Held extends Program>(held: Held[], definition: ServerDefinition, running: () => Held) =>
      held.find((program) => isDeepStrictEqual(program.toDefinition(), definition)) ?? running();
    const serversWritten = written.servers.map((each) => asWritten(servers, each, () => this.serverRunning(each)));
    const jobsWritten = written.jobs.map((each) => asWritten(jobs, each, () => this.jobRunning(each)));
    this.servers = [...serversWritten, ...servers.filter((server) => isUp(server) && !serversWritten.includes(server))];
    this.jobs = [...jobsWritten, ...jobs.filter((job) => isUp(job) && !jobsWritten.includes(job))];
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

  private serverRunning(definition: ServerDefinition): Server {
    const { exec, answersOn, reports, redraw } = this.world;
    return new Server(definition, {
      run: ([command, ...args], given) => exec(command, args, given),
      answersOn,
      changed: redraw,
      crashed: (report) => reports.report(report),
    });
  }

  private jobRunning(definition: JobDefinition): Job {
    const run = (job: JobDefinition, signal: AbortSignal, onOutput: (soFar: string) => void) =>
      runCommandOf(this.world.exec, job, signal, onOutput);
    return new Job(definition, { run }, "Job");
  }
}
