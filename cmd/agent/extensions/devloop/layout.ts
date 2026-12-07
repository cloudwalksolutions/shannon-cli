const BORDER_ROWS = 2;

const MOST_ROWS = 8;

export type Arranged = {
  lines: string[];
  panelAt(x: number, y: number): number;
  rowAt(panel: number, x: number, y: number): number | undefined;
};

export type Layout = {
  columnsEach(width: number, panels: number): number;
  rowsEach(terminalRows: number, panels: number): number;
  rowsToFill(rowsEach: number, tallest: number): number;
  arrange(frames: string[][], columnsEach: number): Arranged;
};

type Box = { left: number; width: number; top: number; bottom: number };

function rowWithin({ left, width, top, bottom }: Box, x: number, y: number): number | undefined {
  const besideTheBorders = x > left && x < left + width - 1;
  const betweenTheBorders = y > top && y <= bottom - BORDER_ROWS;
  return besideTheBorders && betweenTheBorders ? y - top - 1 : undefined;
}

function stacked({ mostRows, fillsHeight }: { mostRows?: number; fillsHeight: boolean }): Layout {
  return {
    columnsEach: (width) => width,
    rowsEach: (terminalRows, panels) => {
      const share = Math.floor((terminalRows - BORDER_ROWS * panels) / panels);
      return Math.max(Math.min(share, mostRows ?? share), 1);
    },
    rowsToFill: (rowsEach) => (fillsHeight ? rowsEach : 0),
    arrange: (frames, width) => {
      let bottom = 0;
      const bottoms = frames.map((lines) => (bottom += lines.length));
      return {
        lines: frames.flat(),
        panelAt: (_x, y) => {
          const below = bottoms.findIndex((end) => y < end);
          return below < 0 ? frames.length - 1 : below;
        },
        rowAt: (panel, x, y) =>
          rowWithin({ left: 0, width, top: bottoms[panel - 1] ?? 0, bottom: bottoms[panel] }, x, y),
      };
    },
  };
}

export const sideBySide: Layout = {
  columnsEach: (width, panels) => Math.floor(width / panels),
  rowsEach: (terminalRows) => Math.max(Math.min(terminalRows - BORDER_ROWS, MOST_ROWS), 1),
  rowsToFill: (_rowsEach, tallest) => tallest,
  arrange: (frames, columnsEach) => ({
    lines: frames[0].map((_, line) => frames.map((lines) => lines[line]).join("")),
    panelAt: (x) => (columnsEach > 0 ? Math.min(Math.floor(x / columnsEach), frames.length - 1) : 0),
    rowAt: (panel, x, y) =>
      rowWithin({ left: panel * columnsEach, width: columnsEach, top: 0, bottom: frames[panel].length }, x, y),
  }),
};

export const stackedToFit = stacked({ mostRows: MOST_ROWS, fillsHeight: false });

export const stackedFillingTheHeight = stacked({ fillsHeight: true });
