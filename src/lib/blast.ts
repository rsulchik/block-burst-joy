export type Cell = number | null; // color index or empty
export type Board = Cell[][];
export const SIZE = 8;

export type Shape = { cells: [number, number][]; w: number; h: number };

type ShapeGroup = "dot" | "shortLine" | "mediumLine" | "line4" | "longLine" | "square2" | "square3" | "rectangle" | "smallL" | "bigL" | "l4" | "t" | "zigzag";
const RAW: { group: ShapeGroup; grid: number[][] }[] = [
  { group: "dot", grid: [[1]] },
  { group: "shortLine", grid: [[1, 1]] }, { group: "shortLine", grid: [[1], [1]] },
  { group: "mediumLine", grid: [[1, 1, 1]] }, { group: "mediumLine", grid: [[1], [1], [1]] },
  { group: "line4", grid: [[1, 1, 1, 1]] }, { group: "line4", grid: [[1], [1], [1], [1]] },
  { group: "longLine", grid: [[1, 1, 1, 1, 1]] }, { group: "longLine", grid: [[1], [1], [1], [1], [1]] },
  { group: "square2", grid: [[1, 1], [1, 1]] },
  { group: "rectangle", grid: [[1, 1, 1], [1, 1, 1]] }, { group: "rectangle", grid: [[1, 1], [1, 1], [1, 1]] },
  { group: "square3", grid: [[1, 1, 1], [1, 1, 1], [1, 1, 1]] },
  // Small L corners (4 orientations)
  { group: "smallL", grid: [[1, 0], [1, 1]] }, { group: "smallL", grid: [[0, 1], [1, 1]] },
  { group: "smallL", grid: [[1, 1], [1, 0]] }, { group: "smallL", grid: [[1, 1], [0, 1]] },
  // Big L corners (3x3, 5 cells; 4 orientations)
  { group: "bigL", grid: [[1, 0, 0], [1, 0, 0], [1, 1, 1]] },
  { group: "bigL", grid: [[0, 0, 1], [0, 0, 1], [1, 1, 1]] },
  { group: "bigL", grid: [[1, 1, 1], [1, 0, 0], [1, 0, 0]] },
  { group: "bigL", grid: [[1, 1, 1], [0, 0, 1], [0, 0, 1]] },
  // L tetrominoes (L and mirrored J, all 8 orientations)
  { group: "l4", grid: [[1, 0], [1, 0], [1, 1]] }, { group: "l4", grid: [[0, 1], [0, 1], [1, 1]] },
  { group: "l4", grid: [[1, 1], [1, 0], [1, 0]] }, { group: "l4", grid: [[1, 1], [0, 1], [0, 1]] },
  { group: "l4", grid: [[1, 0, 0], [1, 1, 1]] }, { group: "l4", grid: [[0, 0, 1], [1, 1, 1]] },
  { group: "l4", grid: [[1, 1, 1], [1, 0, 0]] }, { group: "l4", grid: [[1, 1, 1], [0, 0, 1]] },
  // T (4 orientations)
  { group: "t", grid: [[1, 1, 1], [0, 1, 0]] }, { group: "t", grid: [[0, 1, 0], [1, 1, 1]] },
  { group: "t", grid: [[1, 0], [1, 1], [1, 0]] }, { group: "t", grid: [[0, 1], [1, 1], [0, 1]] },
  // S and Z, horizontal and vertical orientations
  { group: "zigzag", grid: [[1, 1, 0], [0, 1, 1]] }, { group: "zigzag", grid: [[0, 1, 1], [1, 1, 0]] },
  { group: "zigzag", grid: [[1, 0], [1, 1], [0, 1]] }, { group: "zigzag", grid: [[0, 1], [1, 1], [1, 0]] },
];

export const SHAPE_GROUPS: ShapeGroup[] = RAW.map(({ group }) => group);
export const SHAPES: Shape[] = RAW.map(({ grid }) => {
  const cells: [number, number][] = [];
  grid.forEach((row, r) => row.forEach((v, c) => v && cells.push([r, c])));
  return { cells, w: grid[0]!.length, h: grid.length };
});

export const COLORS = 9;

export type Piece = { id: string; shape: Shape; color: number };

/** 0 = легко, 1 = максимум. Растёт со счётом. */
export function difficultyFromScore(score: number): number {
  if (score <= 0) return 0;
  // ~0.25 @ 200, ~0.5 @ 500, ~0.75 @ 900, ~1 @ 1400+
  return Math.min(1, 1 - Math.exp(-score / 700));
}

/** Checks whether a shape has at least one legal position. */
export function canPlaceAnywhere(board: Board, shape: Shape) {
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (canPlace(board, shape, r, c)) return true;
    }
  }
  return false;
}

export function emptyBoard(): Board {
  return Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => null as Cell));
}

export function canPlace(board: Board, shape: Shape, row: number, col: number) {
  return shape.cells.every(([r, c]) => {
    const rr = row + r;
    const cc = col + c;
    return rr >= 0 && cc >= 0 && rr < SIZE && cc < SIZE && board[rr]![cc] === null;
  });
}

export function hasAnyMove(board: Board, pieces: (Piece | null)[]) {
  return pieces.some((p) => {
    if (!p) return false;
    return canPlaceAnywhere(board, p.shape);
  });
}

export function place(board: Board, piece: Piece, row: number, col: number): Board {
  const next = board.map((r) => r.slice());
  piece.shape.cells.forEach(([r, c]) => {
    next[row + r]![col + c] = piece.color;
  });
  return next;
}

export function findClears(board: Board) {
  const rows: number[] = [];
  const cols: number[] = [];
  for (let r = 0; r < SIZE; r++) if (board[r]!.every((c) => c !== null)) rows.push(r);
  for (let c = 0; c < SIZE; c++) if (board.every((row) => row[c] !== null)) cols.push(c);
  return { rows, cols };
}

export function applyClears(board: Board, rows: number[], cols: number[]): Board {
  const next = board.map((r) => r.slice());
  rows.forEach((r) => next[r]!.forEach((_, c) => (next[r]![c] = null)));
  cols.forEach((c) => next.forEach((row) => (row[c] = null)));
  return next;
}

/**
 * Очки за очистку.
 * @param streak — длина серии очисток подряд (1 = первая, 2+ = серия между ходами).
 */
export function clearScore(lines: number, score = 0, streak = 1) {
  if (lines <= 0) return 0;
  const d = difficultyFromScore(score);
  // База растёт со сложностью: 10→22 за линию, комбо в одном ходе 15→35
  const perLine = Math.round(10 + d * 12);
  const sameDropCombo = Math.round(15 + d * 20);
  const base = lines * perLine + (lines - 1) * sameDropCombo;
  // Серия между ходами: бонус с 2-й очистки подряд
  const streakBonus =
    streak > 1 ? Math.round((streak - 1) * (10 + d * 14) + Math.max(0, streak - 2) * (4 + d * 6)) : 0;
  return base + streakBonus;
}
