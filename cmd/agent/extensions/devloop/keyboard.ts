export type FocusHandle = { focus(): void; unfocus(): void; isFocused(): boolean };

export class Keyboard {
  private handle?: FocusHandle;

  attach(handle: FocusHandle, { focus }: { focus: boolean }): void {
    this.handle = handle;
    if (focus) this.focus();
  }

  detach(): void {
    this.handle = undefined;
  }

  isFocused(): boolean {
    return this.handle?.isFocused() ?? false;
  }

  focus(): void {
    this.handle?.focus();
  }

  unfocus(): void {
    if (this.isFocused()) this.handle?.unfocus();
  }
}
