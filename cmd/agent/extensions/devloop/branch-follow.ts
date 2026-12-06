export class BranchFollow {
  private followed?: string;
  private shown?: string;
  private settling?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly settleMs: number,
    private readonly onSwitch: () => void,
  ) {}

  get branch(): string | undefined {
    return this.followed;
  }

  to(branch?: string): void {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.settle(branch), this.settleMs);
  }

  showing(branch?: string): void {
    this.shown = branch;
  }

  stop(): void {
    clearTimeout(this.settling);
  }

  private settle(branch?: string): void {
    const already = branch === this.followed || branch === this.shown;
    this.followed = branch;
    if (!already) this.onSwitch();
  }
}
