import {
  AdviceMove,
  BasePieceType,
  BoardState,
  Difficulty,
  Move,
  Piece,
  Side,
} from '../types';
import {
  applyMove,
  findKing,
  formatMoveNotation,
  getAllLegalMoves,
  HAND_ORDER,
  isInCheck,
  opponent,
} from './rules';
import { explainRecommendedMove } from './adviceReason';

const PIECE_VALUE: Record<BasePieceType, number> = {
  K: 15000,
  R: 1020,
  B: 880,
  G: 580,
  S: 510,
  N: 360,
  L: 330,
  P: 100,
};

const PROMOTED_VALUE: Record<BasePieceType, number> = {
  K: 15000,
  R: 1320,
  B: 1180,
  G: 580,
  S: 570,
  N: 550,
  L: 540,
  P: 530,
};

const HAND_VALUE: Record<Exclude<BasePieceType, 'K'>, number> = {
  R: 1100,
  B: 950,
  G: 620,
  S: 550,
  N: 390,
  L: 350,
  P: 115,
};

function getPieceValue(piece: Piece): number {
  return piece.promoted ? PROMOTED_VALUE[piece.type] : PIECE_VALUE[piece.type];
}

/** Static evaluation from Sente's perspective (positive = Sente advantage). */
export function evaluateState(state: BoardState): number {
  let score = 0;

  const senteKing = findKing(state.grid, 'sente');
  const goteKing = findKing(state.grid, 'gote');

  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = state.grid[r][c];
      if (!p) continue;

      const sign = p.owner === 'sente' ? 1 : -1;
      let val = getPieceValue(p);

      // Positional bonuses: advancement & center control
      const adv = p.owner === 'sente' ? 8 - r : r; // 0 (back) .. 8 (enemy back)
      const centerBonus = 4 - Math.abs(c - 4); // 0..4

      if (p.type === 'P' && !p.promoted) {
        val += adv * 8 + centerBonus * 3;
      } else if (p.type === 'S' || p.type === 'N' || p.type === 'L') {
        val += adv * 6 + centerBonus * 4;
      } else if (p.type === 'G' || p.promoted) {
        val += adv * 5 + centerBonus * 5;
      } else if (p.type === 'R' || p.type === 'B') {
        val += adv * 4 + centerBonus * 4;
      } else if (p.type === 'K') {
        // Keep king safer in back 2 ranks and slightly off center (castle)
        const backDist = p.owner === 'sente' ? 8 - r : r;
        val -= backDist * 18;
        val += Math.abs(c - 4) * 6;
      }

      // King defense bonus: friendly Gold/Silver near own king
      const ownKing = p.owner === 'sente' ? senteKing : goteKing;
      if (ownKing && (p.type === 'G' || p.type === 'S') && !p.promoted) {
        const dist = Math.max(Math.abs(r - ownKing[0]), Math.abs(c - ownKing[1]));
        if (dist <= 2) {
          val += (3 - dist) * 14;
        }
      }

      // Attacking proximity to enemy king
      const enemyKing = p.owner === 'sente' ? goteKing : senteKing;
      if (enemyKing && p.type !== 'K') {
        const dist = Math.abs(r - enemyKing[0]) + Math.abs(c - enemyKing[1]);
        if (dist <= 3) {
          val += (4 - dist) * (p.promoted ? 18 : 10);
        }
      }

      score += sign * val;
    }
  }

  // Hand pieces
  for (const pt of HAND_ORDER) {
    const sCnt = state.hands.sente[pt];
    const gCnt = state.hands.gote[pt];
    if (sCnt > 0) score += sCnt * HAND_VALUE[pt];
    if (gCnt > 0) score -= gCnt * HAND_VALUE[pt];
  }

  return score;
}

/** Order moves for better alpha-beta pruning (captures, promotions, central/attacking moves first). */
function scoreMoveOrder(move: Move, enemyKing: [number, number] | null): number {
  let s = 0;
  if (move.kind === 'move') {
    if (move.captured) {
      s += getPieceValue(move.captured) * 10 - getPieceValue(move.piece);
    }
    if (move.promote) {
      s += 450;
    }
  } else {
    // Drops: prioritize dropping stronger pieces near enemy king
    s += HAND_VALUE[move.pieceType] * 0.4;
  }

  if (enemyKing) {
    const dist = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
    if (dist <= 2) s += (3 - dist) * 120;
  }

  return s;
}

function orderMoves(moves: Move[], state: BoardState): Move[] {
  const enemyKing = findKing(state.grid, opponent(state.turn));
  return moves
    .map((m) => ({ m, s: scoreMoveOrder(m, enemyKing) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.m);
}

interface SearchContext {
  deadline: number;
  nodes: number;
  aborted: boolean;
}

const MATE_SCORE = 100000;

function alphaBeta(
  state: BoardState,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  ctx: SearchContext,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 63) === 0 && performance.now() > ctx.deadline) {
    ctx.aborted = true;
    return evaluateState(state);
  }

  if (depth <= 0) {
    return evaluateState(state);
  }

  const moves = getAllLegalMoves(state);
  if (moves.length === 0) {
    // Current side to move is checkmated (prefer faster mates)
    return maximizing ? -MATE_SCORE - depth * 100 : MATE_SCORE + depth * 100;
  }

  const ordered = orderMoves(moves, state);

  if (maximizing) {
    let best = -Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const next = applyMove(state, ordered[i]);
      const val = alphaBeta(next, depth - 1, alpha, beta, false, ctx);
      if (ctx.aborted) break;
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best === -Infinity ? evaluateState(state) : best;
  } else {
    let best = Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const next = applyMove(state, ordered[i]);
      const val = alphaBeta(next, depth - 1, alpha, beta, true, ctx);
      if (ctx.aborted) break;
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return best === Infinity ? evaluateState(state) : best;
  }
}

/** Choose a move for the CPU according to difficulty. */
export function chooseCpuMove(state: BoardState, difficulty: Difficulty): Move | null {
  const moves = getAllLegalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const isMaximizing = state.turn === 'sente';
  const ordered = orderMoves(moves, state);

  if (difficulty === 'easy') {
    // Easy: 1-ply evaluation with soft randomness so beginners have a fair, fun match
    const scored = ordered.map((move) => {
      const next = applyMove(state, move);
      let sc = evaluateState(next);
      if (!isMaximizing) sc = -sc;
      // Check if immediate checkmate
      if (isInCheck(next.grid, next.turn) && getAllLegalMoves(next).length === 0) {
        sc = MATE_SCORE;
      }
      return { move, score: sc + (Math.random() - 0.5) * 260 };
    });
    scored.sort((a, b) => b.score - a.score);
    const poolSize = Math.min(4, scored.length);
    const pickIdx = Math.floor(Math.random() * poolSize);
    return scored[pickIdx].move;
  }

  const depth = difficulty === 'normal' ? 2 : 3;
  const budgetMs = difficulty === 'normal' ? 300 : 650;
  const ctx: SearchContext = {
    deadline: performance.now() + budgetMs,
    nodes: 0,
    aborted: false,
  };

  let bestMove = ordered[0];
  let bestScore = isMaximizing ? -Infinity : Infinity;
  const topCandidates: { move: Move; score: number }[] = [];

  for (let i = 0; i < ordered.length; i++) {
    const move = ordered[i];
    const next = applyMove(state, move);
    const val = alphaBeta(
      next,
      depth - 1,
      -Infinity,
      Infinity,
      !isMaximizing,
      ctx,
    );
    if (ctx.aborted && i > 0) break;

    topCandidates.push({ move, score: val });
    if (isMaximizing ? val > bestScore : val < bestScore) {
      bestScore = val;
      bestMove = move;
    }
  }

  // Slight variety for Normal among nearly-tied top moves
  if (difficulty === 'normal' && topCandidates.length > 1) {
    const nearBest = topCandidates.filter((c) => Math.abs(c.score - bestScore) <= 28);
    if (nearBest.length > 1) {
      return nearBest[Math.floor(Math.random() * nearBest.length)].move;
    }
  }

  return bestMove;
}

/** Compute top recommended winning moves for Advice Mode (shown with blue circles 青丸). */
export function computeAdviceMoves(state: BoardState, side: Side, maxCount = 3): AdviceMove[] {
  if (state.turn !== side) return [];
  const moves = getAllLegalMoves(state);
  if (moves.length === 0) return [];

  const isMaximizing = side === 'sente';
  const ordered = orderMoves(moves, state);
  const ctx: SearchContext = {
    deadline: performance.now() + 260,
    nodes: 0,
    aborted: false,
  };

  const results: { move: Move; score: number }[] = [];

  // Search depth 2 for fast, accurate tactical advice
  for (let i = 0; i < ordered.length; i++) {
    const move = ordered[i];
    const next = applyMove(state, move);
    const val = alphaBeta(next, 1, -Infinity, Infinity, !isMaximizing, ctx);
    if (ctx.aborted && results.length >= 3) break;
    results.push({ move, score: isMaximizing ? val : -val });
  }

  results.sort((a, b) => b.score - a.score);

  const chosen: AdviceMove[] = [];
  const usedTargets = new Set<string>();
  const bestScore = results[0]?.score ?? 0;

  for (const r of results) {
    if (chosen.length >= maxCount) break;
    // Keep moves reasonably close to the best move (always include #1)
    if (chosen.length > 0 && bestScore - r.score > 110) break;
    const key = `${r.move.toR},${r.move.toC}`;
    if (usedTargets.has(key)) continue;
    usedTargets.add(key);
    const isMate = r.score >= MATE_SCORE - 500;
    chosen.push({
      move: r.move,
      score: r.score,
      rank: chosen.length + 1,
      notation: formatMoveNotation(r.move, state),
      isMate,
      reason: explainRecommendedMove(state, r.move, r.score, isMate),
    });
  }

  return chosen;
}
