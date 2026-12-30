// The part of a long grid of equal tiles worth mounting: the rows around the focused one, the
// rest standing as padding.

/** Tops closer than this are one row's. */
const SAME_ROW = 1;

/** The columns of a grid, from the tops of its tiles in order: those sharing the first's row. */
export function columnsOf(tops: number[]): number {
  const next = tops.findIndex((t) => Math.abs(t - tops[0]) > SAME_ROW);
  return next < 0 ? tops.length : next;
}

export interface GridWindow {
  /** The tiles to mount are start up to, not including, end. */
  start: number;
  end: number;
  /** The rows left out above and below. */
  before: number;
  after: number;
}

/**
 * The window around the tile at focused: the rows that can show with it, visibleRows to either side,
 * and one more each way, so a move up or down finds a tile to land on.
 */
export function gridWindow(
  count: number,
  cols: number,
  focused: number,
  visibleRows: number,
): GridWindow {
  if (count < 1 || cols < 1) return { start: 0, end: 0, before: 0, after: 0 };
  const rows = Math.ceil(count / cols);
  const row = Math.min(Math.max(Math.floor(focused / cols), 0), rows - 1);
  const first = Math.max(0, row - visibleRows - 1);
  const last = Math.min(rows - 1, row + visibleRows + 1);
  return {
    start: first * cols,
    end: Math.min(count, (last + 1) * cols),
    before: first,
    after: rows - 1 - last,
  };
}

export interface GridMetrics {
  cols: number;
  /** A row's height and the gap under it, in layout pixels. */
  pitch: number;
  /** The rows that fit the grid's scroll root. */
  visibleRows: number;
  /** The grid's padding, which the rows left out add to. */
  paddingTop: number;
  paddingBottom: number;
}

/**
 * The layout of a grid with its first rows mounted; none where it has no size to read, as hidden
 * or without layout, or fewer than two rows to read a pitch from.
 */
export function measureGrid(grid: HTMLElement): GridMetrics | undefined {
  const tops = [...grid.children].map((c) => c.getBoundingClientRect().top);
  const cols = columnsOf(tops);
  const first = grid.firstElementChild?.getBoundingClientRect();
  if (!first?.height || cols >= tops.length) return undefined;
  // Rects include the root's scale; the scroller's height and the grid's padding do not.
  const scale = grid.getBoundingClientRect().width / grid.offsetWidth || 1;
  const pitch = (tops[cols] - tops[0]) / scale;
  const scroller = grid.closest("[data-scroll]");
  const height = scroller ? scroller.clientHeight : window.innerHeight;
  if (pitch <= 0 || !height) return undefined;
  const style = getComputedStyle(grid);
  return {
    cols,
    pitch,
    visibleRows: Math.ceil(height / pitch),
    paddingTop: parseFloat(style.paddingTop) || 0,
    paddingBottom: parseFloat(style.paddingBottom) || 0,
  };
}
