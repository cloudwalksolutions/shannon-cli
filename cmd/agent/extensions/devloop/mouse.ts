import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { toWidthPercent } from "./width.ts";

export class DoubleClick {
  private firstClick?: { x: number; y: number; at: number };

  constructor(private readonly withinMs: number) {}

  registerClick(x: number, y: number): boolean {
    const { firstClick } = this;
    const now = Date.now();
    const isSecondClick =
      firstClick !== undefined &&
      firstClick.x === x &&
      firstClick.y === y &&
      now - firstClick.at <= this.withinMs;
    this.firstClick = isSecondClick ? undefined : { x, y, at: now };
    return isSecondClick;
  }
}

type DragEvent = Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">;

export class BorderDrag {
  private active = false;
  private widthPercent?: number;

  get isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.active = true;
  }

  reset(): void {
    this.active = false;
    this.widthPercent = undefined;
  }

  handleEvent({ type, x, screenX, width }: DragEvent): number | undefined {
    if (type === "drag") this.widthPercent = toWidthPercent(screenX, screenX - x + width);
    if (type !== "release") return undefined;
    const finalPercent = this.widthPercent;
    this.reset();
    return finalPercent;
  }
}
