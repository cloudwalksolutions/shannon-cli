const BORDER_ROWS = 2;

const MOST_ROWS = 8;

export type Arranged = {
  lines: string[];
  panelAt(x: number, y: number): number;
  rowAt(panel: number, y: number): number | undefined;
};

export type Layout = {
  dragsToResize: boolean;
  columnsEach(width: number, panels: number): number;
  rowsEach(terminalRows: number, panels: number): number;
  rowsToFill(rowsEach: number, tallest: number): number;
  arrange(frames: string[][], columnsEach: number): Arranged;
};

const rowWithin = (y: number, top: number, bottom: number) =>
  y > top && y <= bottom - BORDER_ROWS ? y - top - 1 : undefined;

function stacked({ mostRows, fillsHeight }: { mostRows?: number; fillsHeight: boolean }): Layout {
  return {
    dragsToResize: true,
    columnsEach: (width) => width,
    rowsEach: (terminalRows, panels) => {
      const share = Math.floor((terminalRows - BORDER_ROWS * panels) / panels);
      return Math.max(Math.min(share, mostRows ?? share), 1);
    },
    rowsToFill: (rowsEach) => (fillsHeight ? rowsEach : 0),
    arrange: (frames) => {
      let bottom = 0;
      const bottoms = frames.map((lines) => (bottom += lines.length));
      return {
        lines: frames.flat(),
        panelAt: (_x, y) => {
          const below = bottoms.findIndex((end) => y < end);
          return below < 0 ? frames.length - 1 : below;
        },
        rowAt: (panel, y) => rowWithin(y, bottoms[panel - 1] ?? 0, bottoms[panel]),
      };
    },
  };
}

export const sideBySide: Layout = {
  dragsToResize: false,
  columnsEach: (width, panels) => Math.floor(width / panels),
  rowsEach: (terminalRows) => Math.max(Math.min(terminalRows - BORDER_ROWS, MOST_ROWS), 1),
  rowsToFill: (_rowsEach, tallest) => tallest,
  arrange: (frames, columnsEach) => ({
    lines: frames[0].map((_, line) => frames.map((lines) => lines[line]).join("")),
    panelAt: (x) => Math.min(Math.floor(x / columnsEach), frames.length - 1),
    rowAt: (panel, y) => rowWithin(y, 0, frames[panel].length),
  }),
};

export const stackedToFit = stacked({ mostRows: MOST_ROWS, fillsHeight: false });

export const stackedFillingTheHeight = stacked({ fillsHeight: true });
