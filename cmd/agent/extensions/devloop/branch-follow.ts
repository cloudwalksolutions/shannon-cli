export class BranchFollow {
  private followed?: string;
  private shown?: string;
  private settleTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly settleMs: number,
    private readonly onSwitch: () => void,
  ) {}

  get branch(): string | undefined {
    return this.followed;
  }

  follow(branch?: string): void {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.switchTo(branch), this.settleMs);
  }

  setShown(branch?: string): void {
    this.shown = branch;
  }

  stop(): void {
    clearTimeout(this.settleTimer);
  }

  private switchTo(branch?: string): void {
    const isSameBranch = branch === this.followed || branch === this.shown;
    this.followed = branch;
    if (!isSameBranch) this.onSwitch();
  }
}
