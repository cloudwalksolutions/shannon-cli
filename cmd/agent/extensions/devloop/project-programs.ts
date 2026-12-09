import { isDeepStrictEqual } from "node:util";
import type { Exec } from "./command.ts";
import type { FailureReports } from "./failure-reports.ts";
import { KeptList } from "./kept-list.ts";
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

type Written = { kind: ProgramKind; definition: ServerDefinition };

const listWritten = ({ servers, jobs }: ProgramDefinitions): Written[] => [
  ...servers.map((definition) => ({ kind: "server" as const, definition })),
  ...jobs.map((definition) => ({ kind: "job" as const, definition })),
];

const isOfKind = (program: Program, kind: ProgramKind) => isServer(program) === (kind === "server");

export class ProjectPrograms {
  private readonly stoppingAll = new AbortController();
  private readonly kept: KeptList<Program, Written, ProgramDefinitions>;
  private copies: Server[] = [];

  constructor(
    definitions: ProgramDefinitions | undefined,
    private readonly world: World,
  ) {
    this.kept = new KeptList(definitions, {
      file: world.file,
      list: listWritten,
      write: (programs) => ({
        servers: programs.filter(isServer).map((server) => server.toDefinition()),
        jobs: programs.filter((program) => !isServer(program)).map((job) => job.toDefinition()),
      }),
      build: ({ kind, definition }) => (kind === "server" ? this.buildServer(definition) : this.buildJob(definition)),
      isAsWritten: (program, { kind, definition }) =>
        isOfKind(program, kind) && isDeepStrictEqual(program.toDefinition(), definition),
      findUp: (program) => this.findUp(program),
      validate: ({ definition }, others) => validateProgram(definition, [...others, ...this.copies]),
      redraw: world.redraw,
    });
  }

  get all(): Program[] | undefined {
    const written = this.kept.all;
    if (!written) return undefined;
    const servers = written.filter(isServer).flatMap((server) => [server, ...this.copiesOf(server)]);
    return [...servers, ...this.jobs];
  }

  private get jobs(): Job[] {
    return (this.kept.all ?? []).filter((program): program is Job => !isServer(program));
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
    return this.kept.reload();
  }

  add(kind: ProgramKind, definition: ServerDefinition): string | undefined {
    return this.kept.add({ kind, definition });
  }

  change(program: Program, to: ServerDefinition): string | undefined {
    if (isCopy(program)) return `Edit ${program.toDefinition().name} instead`;
    return this.kept.change(program, { kind: isServer(program) ? "server" : "job", definition: to });
  }

  remove(program: Program): string | undefined {
    if (!isCopy(program)) return this.kept.remove(program);
    return isUp(program) ? `Stop ${program.name} first` : this.forgetCopy(program);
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

  private findUp(program: Program): Program | undefined {
    const withItsCopies = isServer(program) && !isCopy(program) ? [program, ...this.copiesOf(program)] : [program];
    return withItsCopies.find(isUp);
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
