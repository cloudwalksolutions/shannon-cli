const BORDER_ROWS = 2;

const MAX_ROWS = 8;

export type Arrangement = {
  lines: string[];
  findPanelAt(x: number, y: number): number;
  findRowAt(panel: number, x: number, y: number): number | undefined;
};

export type Layout = {
  countColumns(width: number, panels: number): number;
  countRows(terminalRows: number, panels: number): number;
  countFillRows(panelRows: number, tallest: number): number;
  arrange(frames: string[][], panelColumns: number): Arrangement;
};

type Box = { left: number; width: number; top: number; bottom: number };

function findRowInBox({ left, width, top, bottom }: Box, x: number, y: number): number | undefined {
  const isInsideColumns = x > left && x < left + width - 1;
  const isInsideRows = y > top && y <= bottom - BORDER_ROWS;
  return isInsideColumns && isInsideRows ? y - top - 1 : undefined;
}

function buildStackedLayout({
  maxRows,
  fillsHeight,
}: {
  maxRows?: number;
  fillsHeight: boolean;
}): Layout {
  return {
    countColumns: (width) => width,
    countRows: (terminalRows, panels) => {
      const share = Math.floor((terminalRows - BORDER_ROWS * panels) / panels);
      return Math.max(Math.min(share, maxRows ?? share), 1);
    },
    countFillRows: (panelRows) => (fillsHeight ? panelRows : 0),
    arrange: (frames, width) => {
      let bottom = 0;
      const bottoms = frames.map((lines) => (bottom += lines.length));
      return {
        lines: frames.flat(),
        findPanelAt: (_x, y) => {
          const panel = bottoms.findIndex((end) => y < end);
          return panel < 0 ? frames.length - 1 : panel;
        },
        findRowAt: (panel, x, y) =>
          findRowInBox(
            { left: 0, width, top: bottoms[panel - 1] ?? 0, bottom: bottoms[panel] },
            x,
            y,
          ),
      };
    },
  };
}

export const SIDE_BY_SIDE_LAYOUT: Layout = {
  countColumns: (width, panels) => Math.floor(width / panels),
  countRows: (terminalRows) => Math.max(Math.min(terminalRows - BORDER_ROWS, MAX_ROWS), 1),
  countFillRows: (_panelRows, tallest) => tallest,
  arrange: (frames, panelColumns) => ({
    lines: frames[0].map((_, line) => frames.map((lines) => lines[line]).join("")),
    findPanelAt: (x) =>
      panelColumns > 0 ? Math.min(Math.floor(x / panelColumns), frames.length - 1) : 0,
    findRowAt: (panel, x, y) =>
      findRowInBox(
        { left: panel * panelColumns, width: panelColumns, top: 0, bottom: frames[panel].length },
        x,
        y,
      ),
  }),
};

export const FITTED_STACK_LAYOUT = buildStackedLayout({ maxRows: MAX_ROWS, fillsHeight: false });

export const FULL_HEIGHT_STACK_LAYOUT = buildStackedLayout({ fillsHeight: true });
