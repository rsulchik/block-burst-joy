import { emptyBoard, SHAPE_GROUPS, SHAPES, type Board } from "../src/lib/blast.ts";
import { generateTriple, isSolvableTriple } from "../src/lib/piece-generator.ts";

function makeRandomBoard(random: () => number): Board {
  const board = emptyBoard();
  // Keep a random 3x3 pocket so a legal three-piece fallback exists even on
  // otherwise crowded boards. Every other cell is independently randomized.
  const emptyRow = Math.floor(random() * 6);
  const emptyCol = Math.floor(random() * 6);
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const inPocket = row >= emptyRow && row < emptyRow + 3 && col >= emptyCol && col < emptyCol + 3;
    if (!inPocket && random() < 0.28 + random() * 0.56) board[row]![col] = 1;
  }
  return board;
}

let state = 0x6d2b79f5;
const random = () => {
  state = Math.imul(state ^ (state >>> 15), state | 1);
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
};

export function runPieceGeneratorConsoleTest(iterations = 1000): void {
  const expectedCounts: Record<string, number> = {
    dot: 1, shortLine: 2, mediumLine: 2, line4: 2, longLine: 2,
    square2: 1, square3: 1, rectangle: 2, smallL: 4, bigL: 4, l4: 8, t: 4, zigzag: 4,
  };
  const actualCounts = Object.fromEntries([...new Set(SHAPE_GROUPS)].map((group) => [group, SHAPE_GROUPS.filter((item) => item === group).length]));
  if (SHAPES.length !== 37 || Object.entries(expectedCounts).some(([group, count]) => actualCounts[group] !== count)) {
    throw new Error("Shape pool does not match the requested orientations.");
  }
  let solvable = 0;
  let maxGenerationMs = 0;
  for (let i = 0; i < iterations; i++) {
    const board = makeRandomBoard(random);
    const started = performance.now();
    const pieces = generateTriple(board, Math.floor(random() * 4000), Math.floor(random() * 6), i + 1);
    maxGenerationMs = Math.max(maxGenerationMs, performance.now() - started);
    const indexes = pieces.map((piece) => SHAPES.indexOf(piece.shape));
    if (isSolvableTriple(board, indexes)) solvable++;
  }
  const percentage = (solvable / iterations) * 100;
  console.log(`Piece generator solvability: ${solvable}/${iterations} (${percentage.toFixed(1)}%); slowest run: ${maxGenerationMs.toFixed(2)} ms`);
  if (solvable !== iterations) throw new Error("Generator returned an unsolvable triple.");
}

runPieceGeneratorConsoleTest();
