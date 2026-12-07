import {
  COLORS,
  SHAPE_GROUPS,
  SHAPES,
  SIZE,
  type Board,
  type Piece,
  type Shape,
} from "./blast.ts";

/** Tuning values for piece frequency and adaptive difficulty. */
export const PIECE_GENERATOR_CONFIG = {
  baseWeight: {
    dot: 2.2,
    shortLine: 2.4,
    mediumLine: 1.4,
    line4: 0.65,
    longLine: 0.28,
    square2: 2.2,
    square3: 0.55,
    rectangle: 0.75,
    smallL: 0.9,
    bigL: 0.3,
    l4: 0.45,
    t: 0.48,
    zigzag: 0.45,
  },
  boardAlmostEmpty: 0.25,
  boardCrowded: 0.6,
  nearFullCells: 6,
  turnsBeforeClearBoost: 3,
  hardThresholdScore: 700,
  scoreForPreThresholdHardShift: 1800,
  hardShiftAtThreshold: 0.65,
  scoreAfterThresholdForMaxHardShift: 900,
  maxHardShift: 1.4,
  easyWeightReductionAtThreshold: 0.15,
  maxEasyWeightReduction: 0.4,
  dailyExtreme: {
    minimumDifficultyScore: 1600,
    hardShapeBoost: 2.8,
    easyShapeMultiplier: 0.35,
  },
  emptyBoardLargeBoost: 1.8,
  emptyBoardAwkwardBoost: 1.55,
  crowdedSmallBoost: 2.0,
  crowdedLineClearBoost: 2.2,
  missedClearBoost: 2.5,
  maxAttempts: 8,
  colors: COLORS,
} as const;

type ShapeGroup = (typeof SHAPE_GROUPS)[number];
type Placement = { rows: number[] };
type BoardBits = number[];
type ShapeStats = { moves: number; clearMoves: number };

const FULL_ROW = (1 << SIZE) - 1;

const SHAPE_PLACEMENTS: Placement[][] = SHAPES.map((shape) => buildPlacements(shape));
const GROUP_BASE_WEIGHT: Record<ShapeGroup, number> = PIECE_GENERATOR_CONFIG.baseWeight;
const AWKWARD_GROUPS = new Set<ShapeGroup>(["longLine", "bigL", "l4", "t", "zigzag"]);
const SCORE_HARD_GROUPS = new Set<ShapeGroup>(["line4", "longLine", "square3", "rectangle", "bigL", "l4", "t", "zigzag"]);
const SCORE_EASY_GROUPS = new Set<ShapeGroup>(["dot", "shortLine", "mediumLine", "square2", "smallL"]);
const LARGE_GROUPS = new Set<ShapeGroup>(["mediumLine", "line4", "longLine", "square3", "rectangle", "bigL", "l4", "t", "zigzag"]);
const SMALL_GROUPS = new Set<ShapeGroup>(["dot", "shortLine", "square2", "smallL"]);
const FALLBACK_GROUPS = new Set<ShapeGroup>(["dot", "shortLine", "square2"]);

function buildPlacements(shape: Shape): Placement[] {
  const placements: Placement[] = [];
  const shapeRows = Array.from({ length: shape.h }, () => 0);
  for (const [row, col] of shape.cells) shapeRows[row] = shapeRows[row]! | (1 << col);
  for (let row = 0; row <= SIZE - shape.h; row++) {
    for (let col = 0; col <= SIZE - shape.w; col++) {
      const rows = Array.from({ length: SIZE }, () => 0);
      for (let shapeRow = 0; shapeRow < shape.h; shapeRow++) rows[row + shapeRow] = shapeRows[shapeRow]! << col;
      placements.push({ rows });
    }
  }
  return placements;
}

function toBits(board: Board): BoardBits {
  return board.map((row) => {
    let bits = 0;
    for (let col = 0; col < SIZE; col++) if (row[col] !== null) bits |= 1 << col;
    return bits;
  });
}

function popcount(value: number): number {
  value -= (value >>> 1) & 0x55;
  value = (value & 0x33) + ((value >>> 2) & 0x33);
  return (value + (value >>> 4)) & 0x0f;
}

function occupiedCells(rows: BoardBits): number {
  let total = 0;
  for (const row of rows) total += popcount(row);
  return total;
}

/** Add a shape and apply row/column clears simultaneously, matching game rules. */
function applyPlacement(board: BoardBits, placement: Placement): BoardBits | null {
  const next = new Array<number>(SIZE);
  let fullColumns = FULL_ROW;
  for (let row = 0; row < SIZE; row++) {
    const mask = placement.rows[row]!;
    if ((board[row]! & mask) !== 0) return null;
    next[row] = board[row]! | mask;
    fullColumns &= next[row]!;
  }

  if (fullColumns === 0 && !next.some((row) => row === FULL_ROW)) return next;
  const clearRows = new Uint8Array(SIZE);
  for (let row = 0; row < SIZE; row++) if (next[row] === FULL_ROW) clearRows[row] = 1;
  for (let row = 0; row < SIZE; row++) {
    if (clearRows[row]) next[row] = 0;
    else next[row] = next[row]! & ~fullColumns;
  }
  return next;
}

function placementClearsLine(board: BoardBits, placement: Placement): boolean {
  let fullColumns = FULL_ROW;
  for (let row = 0; row < SIZE; row++) {
    const next = board[row]! | placement.rows[row]!;
    fullColumns &= next;
    if (next === FULL_ROW) return true;
  }
  return fullColumns !== 0;
}

function countNearlyFullLines(rows: BoardBits): number {
  let count = 0;
  for (const row of rows) if (popcount(row) >= PIECE_GENERATOR_CONFIG.nearFullCells) count++;
  for (let col = 0; col < SIZE; col++) {
    let filled = 0;
    for (let row = 0; row < SIZE; row++) if (rows[row]! & (1 << col)) filled++;
    if (filled >= PIECE_GENERATOR_CONFIG.nearFullCells) count++;
  }
  return count;
}

function analyzeShapes(board: BoardBits): ShapeStats[] {
  return SHAPE_PLACEMENTS.map((placements) => {
    let moves = 0;
    let clearMoves = 0;
    for (const placement of placements) {
      let fits = true;
      for (let row = 0; row < SIZE; row++) {
        if (board[row]! & placement.rows[row]!) { fits = false; break; }
      }
      if (!fits) continue;
      moves++;
      if (placementClearsLine(board, placement)) clearMoves++;
    }
    return { moves, clearMoves };
  });
}

function weightedIndex(weights: number[], excluded: Set<number>, random: () => number): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) if (!excluded.has(i)) total += weights[i]!;
  let point = random() * total;
  for (let i = 0; i < weights.length; i++) {
    if (excluded.has(i)) continue;
    point -= weights[i]!;
    if (point <= 0) return i;
  }
  for (let i = weights.length - 1; i >= 0; i--) if (!excluded.has(i)) return i;
  return 0;
}

function makeCandidate(weights: number[], random: () => number): number[] {
  const result: number[] = [];
  const excluded = new Set<number>();
  while (result.length < 3) {
    const index = weightedIndex(weights, excluded, random);
    excluded.add(index);
    result.push(index);
  }
  return result;
}

/** Exhaustively tries all six piece orders and every legal placement. */
export function isSolvableTriple(board: Board, shapeIndexes: readonly number[]): boolean {
  if (shapeIndexes.length !== 3 || new Set(shapeIndexes).size !== 3) return false;
  const start = toBits(board);
  const failed = new Set<string>();
  const pieceOrder = [0, 1, 2].sort((a, b) => {
    const countMoves = (piece: number) => {
      let count = 0;
      for (const placement of SHAPE_PLACEMENTS[shapeIndexes[piece]!]!) {
        let fits = true;
        for (let row = 0; row < SIZE; row++) if (start[row]! & placement.rows[row]!) { fits = false; break; }
        if (fits) count++;
      }
      return count;
    };
    return countMoves(a) - countMoves(b);
  });

  const search = (current: BoardBits, used: number): boolean => {
    if (used === 0b111) return true;
    const key = `${used}:${current.join(",")}`;
    if (failed.has(key)) return false;
    for (const piece of pieceOrder) {
      const bit = 1 << piece;
      if (used & bit) continue;
      for (const placement of SHAPE_PLACEMENTS[shapeIndexes[piece]!]!) {
        const after = applyPlacement(current, placement);
        if (after && search(after, used | bit)) return true;
      }
    }
    failed.add(key);
    return false;
  };

  return search(start, 0);
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function createPieces(indexes: number[], random: () => number): Piece[] {
  const usedColors = new Set<number>();
  return indexes.map((index) => {
    let color = Math.floor(random() * PIECE_GENERATOR_CONFIG.colors);
    while (usedColors.has(color) && usedColors.size < PIECE_GENERATOR_CONFIG.colors) color = (color + 1) % PIECE_GENERATOR_CONFIG.colors;
    usedColors.add(color);
    return { id: random().toString(36).slice(2), shape: SHAPES[index]!, color };
  });
}

function findFallback(board: BoardBits, needsClear: boolean, stats: ShapeStats[]): number[] | null {
  const small = SHAPE_GROUPS.map((group, index) => index).filter((index) => FALLBACK_GROUPS.has(SHAPE_GROUPS[index]!));
  let best: number[] | null = null;
  let bestClearScore = -1;
  for (let a = 0; a < small.length; a++) for (let b = a + 1; b < small.length; b++) for (let c = b + 1; c < small.length; c++) {
    const candidate = [small[a]!, small[b]!, small[c]!];
    if (!isSolvableTriple(board.map((bits) => Array.from({ length: SIZE }, (_, col) => bits & (1 << col) ? 0 : null)), candidate)) continue;
    const clearScore = candidate.reduce((sum, index) => sum + stats[index]!.clearMoves, 0);
    if (needsClear && clearScore === 0) continue;
    if (clearScore > bestClearScore) { best = candidate; bestClearScore = clearScore; }
  }
  return best;
}

/** Generates three distinct shapes that remain playable in some order. */
function generateTripleWithMode(
  board: Board,
  score: number,
  turnsSinceLastClear: number,
  seed: number | undefined,
  dailyExtreme: boolean,
): Piece[] {
  const random = seed === undefined ? Math.random : seededRandom(seed);
  const boardBits = toBits(board);
  const stats = analyzeShapes(boardBits);
  const occupiedRatio = occupiedCells(boardBits) / (SIZE * SIZE);
  const nearlyFullLines = countNearlyFullLines(boardBits);
  const difficultyScore = dailyExtreme
    ? Math.max(score, PIECE_GENERATOR_CONFIG.dailyExtreme.minimumDifficultyScore)
    : score;
  const afterThreshold = Math.max(0, difficultyScore - PIECE_GENERATOR_CONFIG.hardThresholdScore);
  const postThresholdProgress = Math.min(1, afterThreshold / PIECE_GENERATOR_CONFIG.scoreAfterThresholdForMaxHardShift);
  const hardShift = difficultyScore < PIECE_GENERATOR_CONFIG.hardThresholdScore
    ? Math.min(PIECE_GENERATOR_CONFIG.hardShiftAtThreshold, Math.max(0, difficultyScore) / PIECE_GENERATOR_CONFIG.scoreForPreThresholdHardShift)
    : PIECE_GENERATOR_CONFIG.hardShiftAtThreshold + postThresholdProgress * (PIECE_GENERATOR_CONFIG.maxHardShift - PIECE_GENERATOR_CONFIG.hardShiftAtThreshold);
  const easyWeightReduction = difficultyScore < PIECE_GENERATOR_CONFIG.hardThresholdScore
    ? 0
    : PIECE_GENERATOR_CONFIG.easyWeightReductionAtThreshold + postThresholdProgress * (PIECE_GENERATOR_CONFIG.maxEasyWeightReduction - PIECE_GENERATOR_CONFIG.easyWeightReductionAtThreshold);
  const weights = SHAPES.map((shape, index) => {
    const group = SHAPE_GROUPS[index]!;
    let weight = GROUP_BASE_WEIGHT[group];
    if (occupiedRatio < PIECE_GENERATOR_CONFIG.boardAlmostEmpty && LARGE_GROUPS.has(group)) {
      weight *= PIECE_GENERATOR_CONFIG.emptyBoardLargeBoost;
      if (AWKWARD_GROUPS.has(group)) weight *= PIECE_GENERATOR_CONFIG.emptyBoardAwkwardBoost;
    }
    if (occupiedRatio > PIECE_GENERATOR_CONFIG.boardCrowded && SMALL_GROUPS.has(group)) weight *= PIECE_GENERATOR_CONFIG.crowdedSmallBoost;
    if (occupiedRatio > PIECE_GENERATOR_CONFIG.boardCrowded && stats[index]!.clearMoves > 0) weight *= PIECE_GENERATOR_CONFIG.crowdedLineClearBoost;
    if (turnsSinceLastClear >= PIECE_GENERATOR_CONFIG.turnsBeforeClearBoost && stats[index]!.clearMoves > 0) weight *= PIECE_GENERATOR_CONFIG.missedClearBoost;
    if (nearlyFullLines > 0 && stats[index]!.clearMoves > 0) weight *= PIECE_GENERATOR_CONFIG.crowdedLineClearBoost;
    if (difficultyScore < PIECE_GENERATOR_CONFIG.hardThresholdScore && AWKWARD_GROUPS.has(group)) weight *= 1 + hardShift;
    if (difficultyScore >= PIECE_GENERATOR_CONFIG.hardThresholdScore && SCORE_HARD_GROUPS.has(group)) weight *= 1 + hardShift;
    if (SCORE_EASY_GROUPS.has(group)) weight *= 1 - easyWeightReduction;
    if (dailyExtreme && SCORE_HARD_GROUPS.has(group)) weight *= PIECE_GENERATOR_CONFIG.dailyExtreme.hardShapeBoost;
    if (dailyExtreme && SCORE_EASY_GROUPS.has(group)) weight *= PIECE_GENERATOR_CONFIG.dailyExtreme.easyShapeMultiplier;
    if (stats[index]!.moves === 0) weight = 0;
    return weight;
  });

  const requireClear = nearlyFullLines > 0 && stats.some((entry) => entry.clearMoves > 0);
  for (let attempt = 0; attempt < PIECE_GENERATOR_CONFIG.maxAttempts; attempt++) {
    const candidate = makeCandidate(weights, random);
    if (requireClear && !candidate.some((index) => stats[index]!.clearMoves > 0)) continue;
    if (isSolvableTriple(board, candidate)) return createPieces(candidate, random);
  }

  const fallback = findFallback(boardBits, requireClear, stats) ?? findFallback(boardBits, false, stats);
  if (fallback) return createPieces(fallback, random);

  // No valid three-move sequence exists on this board; return unique, placeable
  // small shapes when possible so the caller can still show the normal end state.
  const available = SHAPES.map((shape, index) => ({ shape, index, weight: stats[index]!.moves }))
    .filter(({ index, weight }) => weight > 0 && FALLBACK_GROUPS.has(SHAPE_GROUPS[index]!))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map(({ index }) => index);
  while (available.length < 3) {
    const next = SHAPE_GROUPS.findIndex((group, index) => FALLBACK_GROUPS.has(group) && !available.includes(index));
    if (next < 0) break;
    available.push(next);
  }
  return createPieces(available, random);
}

/** Standard generator used by the regular game. */
export function generateTriple(board: Board, score = 0, turnsSinceLastClear = 0, seed?: number): Piece[] {
  return generateTripleWithMode(board, score, turnsSinceLastClear, seed, false);
}

/** Deterministic high-difficulty generator reserved for the daily challenge. */
export function generateDailyTriple(board: Board, score = 0, turnsSinceLastClear = 0, seed?: number): Piece[] {
  return generateTripleWithMode(board, score, turnsSinceLastClear, seed, true);
}

