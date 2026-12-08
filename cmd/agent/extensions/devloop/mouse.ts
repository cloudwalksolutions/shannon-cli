import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { draggedTo } from "./width.ts";

export class DoubleClick {
  private first?: { x: number; y: number; at: number };

  constructor(private readonly withinMs: number) {}

  registerClick(x: number, y: number): boolean {
    const { first } = this;
    const now = Date.now();
    const second = first !== undefined && first.x === x && first.y === y && now - first.at <= this.withinMs;
    this.first = second ? undefined : { x, y, at: now };
    return second;
  }
}

type Dragging = Pick<TuiMouseEvent, "type" | "x" | "screenX" | "width">;

export class BorderDrag {
  private held = false;
  private widthPercent?: number;

  get isHeld(): boolean {
    return this.held;
  }

  grab(): void {
    this.held = true;
  }

  letGo(): void {
    this.held = false;
    this.widthPercent = undefined;
  }

  follow({ type, x, screenX, width }: Dragging): number | undefined {
    if (type === "drag") this.widthPercent = draggedTo(screenX, screenX - x + width);
    if (type !== "release") return undefined;
    const dropped = this.widthPercent;
    this.letGo();
    return dropped;
  }
}
