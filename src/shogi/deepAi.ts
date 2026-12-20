import {
  AdviceMove,
  BasePieceType,
  BoardState,
  HandPieceType,
  Move,
  Side,
} from '../types';
import { formatMoveNotation, getAllLegalMoves } from './rules';
import { explainRecommendedMove } from './adviceReason';

/**
 * High-performance Shogi deep search engine for 攻略モード (Strategy Mode).
 * Uses compact Int8Array(81) board, in-place make/unmake, Zobrist Transposition Table,
 * Iterative Deepening, Principal Variation Search (PVS), Null-Move Pruning,
 * Late Move Reductions (LMR), Check Extensions, Quiescence Search, Killer & History heuristics,
 * and Piece-Square + King-Safety evaluation.
 *
 * Cooperative time-sliced stepping keeps the UI responsive at 60 FPS with zero Web Worker CSP issues.
 */

// Piece codes (1..15). Positive = Sente, Negative = Gote.
const EMPTY = 0;
const P = 1;
const L = 2;
const N = 3;
const S = 4;
const G = 5;
const B = 6;
const R = 7;
const K = 8;
const PP = 9;  // +P (と)
const PL = 10; // +L (杏)
const PN = 11; // +N (圭)
const PS = 12; // +S (全)
const PB = 14; // +B (馬)
const PR = 15; // +R (龍)

const BASE_TYPE_TO_CODE: Record<BasePieceType, number> = {
  P,
  L,
  N,
  S,
  G,
  B,
  R,
  K,
};

const CODE_TO_HAND_TYPE: (HandPieceType | null)[] = [
  null,
  'P',
  'L',
  'N',
  'S',
  'G',
  'B',
  'R',
];

// Piece values (board)
const PIECE_VAL = new Int16Array([
  0,     // 0: empty
  90,    // 1: P
  320,   // 2: L
  400,   // 3: N
  540,   // 4: S
  600,   // 5: G
  860,   // 6: B
  1000,  // 7: R
  15000, // 8: K
  540,   // 9: +P
  540,   // 10: +L
  540,   // 11: +N
  540,   // 12: +S
  0,     // 13: unused
  1080,  // 14: +B
  1320,  // 15: +R
]);

// Piece values in hand (slightly higher due to drop flexibility)
const HAND_VAL = new Int16Array([
  0,
  105,  // P
  350,  // L
  435,  // N
  585,  // S
  645,  // G
  930,  // B
  1090, // R
]);

// Piece-square tables from Sente's perspective (row 0 = top/enemy back rank, row 8 = own back rank)
// Indexed by sq = r * 9 + c. For Gote, mirror with 80 - sq.
const PST_PAWN = new Int16Array([
   0,  0,  0,  0,  0,  0,  0,  0,  0,
  48, 48, 52, 54, 56, 54, 52, 50, 48,
  38, 40, 46, 48, 50, 48, 46, 44, 38,
  26, 28, 36, 38, 42, 38, 36, 36, 26,
  14, 18, 28, 28, 32, 28, 26, 32, 14,
   6, 10, 24, 18, 24, 18, 16, 26,  6,
   0,  2,  4,  4,  4,  4,  4,  6,  0,
   0,  0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,  0,
]);

const PST_KING = new Int16Array([
  -90,-90,-90,-90,-90,-90,-90,-90,-90,
  -80,-80,-80,-80,-80,-80,-80,-80,-80,
  -70,-70,-70,-70,-70,-70,-70,-70,-70,
  -60,-60,-60,-60,-60,-60,-60,-60,-60,
  -50,-50,-50,-50,-50,-50,-50,-50,-50,
  -35,-35,-35,-40,-45,-40,-35,-35,-35,
  -15,-10, -8,-16,-22,-16, -8,-10,-15,
    5, 28, 22,  8, -4,  8, 22, 28,  5,
   18, 34, 26, 12,  0, 12, 26, 34, 18,
]);

const PST_GOLD = new Int16Array([
  15, 22, 26, 30, 32, 30, 26, 22, 15,
  20, 28, 32, 36, 38, 36, 32, 28, 20,
  18, 24, 30, 34, 36, 34, 30, 24, 18,
  12, 18, 22, 26, 28, 26, 22, 18, 12,
   6, 12, 16, 20, 22, 20, 16, 12,  6,
   2,  6, 12, 14, 16, 14, 12,  6,  2,
   0,  8, 12, 14, 14, 14, 12,  8,  0,
   2, 12, 16, 16, 14, 16, 16, 12,  2,
  -4,  4,  8, 10,  6, 10,  8,  4, -4,
]);

const PST_SILVER = new Int16Array([
  10, 14, 18, 20, 22, 20, 18, 14, 10,
  16, 22, 26, 30, 32, 30, 26, 22, 16,
  18, 24, 30, 34, 36, 34, 30, 24, 18,
  14, 20, 26, 30, 32, 30, 26, 20, 14,
   8, 14, 20, 24, 26, 24, 20, 14,  8,
   4, 10, 16, 18, 20, 18, 16, 10,  4,
   2,  8, 14, 16, 14, 16, 14,  8,  2,
   0,  8, 12, 12, 10, 12, 12,  8,  0,
  -6,  0,  4,  4,  2,  4,  4,  0, -6,
]);

const PST_MAJOR = new Int16Array([
  24, 28, 32, 34, 36, 34, 32, 28, 24,
  26, 34, 38, 40, 42, 40, 38, 34, 26,
  22, 30, 36, 38, 40, 38, 36, 30, 22,
  16, 22, 28, 32, 34, 32, 28, 22, 16,
  10, 16, 22, 26, 28, 26, 22, 16, 10,
   6, 12, 16, 20, 22, 20, 16, 12,  6,
   4,  8, 12, 14, 16, 14, 12,  8,  4,
   2,  8, 10, 10, 12, 10, 10,  8,  2,
   0,  4,  6,  6,  6,  6,  6,  4,  0,
]);

// Move bit-packing (32-bit int):
// bits 0..6:   toSq (0..80)
// bits 7..13:  fromSq (0..80) OR (81 + pieceType) for drop (82..88)
// bit  14:     promote (0 or 1)
// bits 15..19: captured unsigned piece code (0..15)
// bits 20..23: moved unsigned piece code (1..15)
const DROP_BASE = 81;

function encodeBoardMove(
  fromSq: number,
  toSq: number,
  promote: number,
  capturedAbs: number,
  movedAbs: number,
): number {
  return (
    toSq |
    (fromSq << 7) |
    (promote << 14) |
    (capturedAbs << 15) |
    (movedAbs << 20)
  );
}

function encodeDropMove(pieceCode: number, toSq: number): number {
  return toSq | ((DROP_BASE + pieceCode) << 7) | (pieceCode << 20);
}

// Zobrist hashing tables (deterministic PRNG for reproducibility)
const Z_BOARD_LO = new Int32Array(81 * 32);
const Z_BOARD_HI = new Int32Array(81 * 32);
const Z_HAND_LO = new Int32Array(16 * 19);
const Z_HAND_HI = new Int32Array(16 * 19);
let Z_TURN_LO = 0;
let Z_TURN_HI = 0;

(function initZobrist() {
  let seed = 0x9e3779b9;
  const next32 = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed | 0;
  };
  for (let i = 0; i < Z_BOARD_LO.length; i++) {
    Z_BOARD_LO[i] = next32();
    Z_BOARD_HI[i] = next32();
  }
  for (let i = 0; i < Z_HAND_LO.length; i++) {
    Z_HAND_LO[i] = next32();
    Z_HAND_HI[i] = next32();
  }
  Z_TURN_LO = next32();
  Z_TURN_HI = next32();
})();

// Transposition Table (65536 entries)
const TT_SIZE = 65536;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_ALPHA = 2; // upper bound
const TT_BETA = 3;  // lower bound

const MATE_SCORE = 100000;
const MATE_THRESHOLD = 90000;
const MAX_PLY = 64;

class FastBoard {
  grid = new Int8Array(81);
  hands = new Int8Array(16); // 1..7 sente, 9..15 gote
  turn = 1; // 1 = sente, -1 = gote
  senteKing = -1;
  goteKing = -1;
  hashLo = 0;
  hashHi = 0;

  loadFrom(state: BoardState): void {
    this.grid.fill(0);
    this.hands.fill(0);
    this.senteKing = -1;
    this.goteKing = -1;
    this.hashLo = 0;
    this.hashHi = 0;

    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.grid[r][c];
        if (!p) continue;
        let code = BASE_TYPE_TO_CODE[p.type];
        if (p.promoted) code += 8;
        const signed = p.owner === 'sente' ? code : -code;
        const sq = r * 9 + c;
        this.grid[sq] = signed;
        if (p.type === 'K') {
          if (p.owner === 'sente') this.senteKing = sq;
          else this.goteKing = sq;
        }
        const zIdx = sq * 32 + (signed + 16);
        this.hashLo ^= Z_BOARD_LO[zIdx];
        this.hashHi ^= Z_BOARD_HI[zIdx];
      }
    }

    const handMap: [HandPieceType, number][] = [
      ['P', P],
      ['L', L],
      ['N', N],
      ['S', S],
      ['G', G],
      ['B', B],
      ['R', R],
    ];
    for (const [pt, code] of handMap) {
      const sc = state.hands.sente[pt];
      if (sc > 0) {
        this.hands[code] = sc;
        const hIdx = code * 19 + Math.min(18, sc);
        this.hashLo ^= Z_HAND_LO[hIdx];
        this.hashHi ^= Z_HAND_HI[hIdx];
      }
      const gc = state.hands.gote[pt];
      if (gc > 0) {
        this.hands[8 + code] = gc;
        const hIdx = (8 + code) * 19 + Math.min(18, gc);
        this.hashLo ^= Z_HAND_LO[hIdx];
        this.hashHi ^= Z_HAND_HI[hIdx];
      }
    }

    this.turn = state.turn === 'sente' ? 1 : -1;
    if (this.turn === -1) {
      this.hashLo ^= Z_TURN_LO;
      this.hashHi ^= Z_TURN_HI;
    }
  }

  private xorBoard(sq: number, signedPiece: number): void {
    const zIdx = sq * 32 + (signedPiece + 16);
    this.hashLo ^= Z_BOARD_LO[zIdx];
    this.hashHi ^= Z_BOARD_HI[zIdx];
  }

  private xorHand(slot: number, count: number): void {
    const hIdx = slot * 19 + Math.min(18, count);
    this.hashLo ^= Z_HAND_LO[hIdx];
    this.hashHi ^= Z_HAND_HI[hIdx];
  }

  makeMove(move: number): void {
    const toSq = move & 0x7f;
    const fromRaw = (move >> 7) & 0x7f;
    const side = this.turn;

    if (fromRaw > DROP_BASE) {
      // Drop move
      const pCode = fromRaw - DROP_BASE;
      const hSlot = side === 1 ? pCode : 8 + pCode;
      const oldCnt = this.hands[hSlot];
      this.xorHand(hSlot, oldCnt);
      this.hands[hSlot] = oldCnt - 1;
      this.xorHand(hSlot, oldCnt - 1);

      const placed = side * pCode;
      this.grid[toSq] = placed;
      this.xorBoard(toSq, placed);
    } else {
      const fromSq = fromRaw;
      const promote = (move >> 14) & 1;
      const capAbs = (move >> 15) & 0x1f;
      const movedSigned = this.grid[fromSq];
      const movedAbs = movedSigned > 0 ? movedSigned : -movedSigned;

      this.xorBoard(fromSq, movedSigned);
      this.grid[fromSq] = EMPTY;

      if (capAbs !== 0) {
        const capSigned = -side * capAbs;
        this.xorBoard(toSq, capSigned);
        const baseCap = capAbs > 8 ? capAbs - 8 : capAbs;
        if (baseCap !== K) {
          const hSlot = side === 1 ? baseCap : 8 + baseCap;
          const oldCnt = this.hands[hSlot];
          this.xorHand(hSlot, oldCnt);
          this.hands[hSlot] = oldCnt + 1;
          this.xorHand(hSlot, oldCnt + 1);
        } else {
          if (side === 1) this.goteKing = -1;
          else this.senteKing = -1;
        }
      }

      const finalAbs = promote ? movedAbs + 8 : movedAbs;
      const finalSigned = side * finalAbs;
      this.grid[toSq] = finalSigned;
      this.xorBoard(toSq, finalSigned);

      if (movedAbs === K) {
        if (side === 1) this.senteKing = toSq;
        else this.goteKing = toSq;
      }
    }

    this.turn = -side;
    this.hashLo ^= Z_TURN_LO;
    this.hashHi ^= Z_TURN_HI;
  }

  unmakeMove(move: number): void {
    this.turn = -this.turn;
    this.hashLo ^= Z_TURN_LO;
    this.hashHi ^= Z_TURN_HI;

    const side = this.turn;
    const toSq = move & 0x7f;
    const fromRaw = (move >> 7) & 0x7f;

    if (fromRaw > DROP_BASE) {
      const pCode = fromRaw - DROP_BASE;
      const placed = side * pCode;
      this.xorBoard(toSq, placed);
      this.grid[toSq] = EMPTY;

      const hSlot = side === 1 ? pCode : 8 + pCode;
      const oldCnt = this.hands[hSlot];
      this.xorHand(hSlot, oldCnt);
      this.hands[hSlot] = oldCnt + 1;
      this.xorHand(hSlot, oldCnt + 1);
    } else {
      const fromSq = fromRaw;
      const capAbs = (move >> 15) & 0x1f;
      const movedAbs = (move >> 20) & 0xf;
      const placedSigned = this.grid[toSq];

      this.xorBoard(toSq, placedSigned);
      if (capAbs !== 0) {
        const capSigned = -side * capAbs;
        this.grid[toSq] = capSigned;
        this.xorBoard(toSq, capSigned);

        const baseCap = capAbs > 8 ? capAbs - 8 : capAbs;
        if (baseCap !== K) {
          const hSlot = side === 1 ? baseCap : 8 + baseCap;
          const oldCnt = this.hands[hSlot];
          this.xorHand(hSlot, oldCnt);
          this.hands[hSlot] = oldCnt - 1;
          this.xorHand(hSlot, oldCnt - 1);
        } else {
          if (side === 1) this.goteKing = toSq;
          else this.senteKing = toSq;
        }
      } else {
        this.grid[toSq] = EMPTY;
      }

      const origSigned = side * movedAbs;
      this.grid[fromSq] = origSigned;
      this.xorBoard(fromSq, origSigned);

      if (movedAbs === K) {
        if (side === 1) this.senteKing = fromSq;
        else this.goteKing = fromSq;
      }
    }
  }

  makeNullMove(): void {
    this.turn = -this.turn;
    this.hashLo ^= Z_TURN_LO;
    this.hashHi ^= Z_TURN_HI;
  }

  /** Fast reverse-lookup attack check: is `sq` attacked by `attacker` (1 or -1)? */
  isAttacked(sq: number, attacker: number): boolean {
    const tr = (sq / 9) | 0;
    const tc = sq % 9;
    const attDir = attacker === 1 ? -1 : 1;
    const backDir = -attDir;
    const grid = this.grid;

    // 1. Knight
    const kr = tr + backDir * 2;
    if (kr >= 0 && kr < 9) {
      const knightSigned = attacker * N;
      if (tc > 0 && grid[kr * 9 + tc - 1] === knightSigned) return true;
      if (tc < 8 && grid[kr * 9 + tc + 1] === knightSigned) return true;
    }

    // 2. Adjacent 8 squares
    for (let dr = -1; dr <= 1; dr++) {
      const nr = tr + dr;
      if (nr < 0 || nr >= 9) continue;
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nc = tc + dc;
        if (nc < 0 || nc >= 9) continue;
        const p = grid[nr * 9 + nc];
        if (p === 0 || (p > 0 ? 1 : -1) !== attacker) continue;

        const abs = p > 0 ? p : -p;
        if (abs === K || abs === PR || abs === PB) return true;

        const mr = -dr;
        const mc = -dc;
        if (abs === G || (abs >= PP && abs <= PS)) {
          if (mr === attDir || (mr === 0 && (mc === 1 || mc === -1)) || (mr === -attDir && mc === 0)) {
            return true;
          }
        } else if (abs === S) {
          if ((dr !== 0 && dc !== 0) || (mr === attDir && mc === 0)) return true;
        } else if (abs === P) {
          if (mr === attDir && mc === 0) return true;
        }
      }
    }

    // 3. Orthogonal rays (R, +R, and L from backDir)
    const rook1 = attacker * R;
    const rook2 = attacker * PR;
    const lance = attacker * L;

    // Up (dr=-1, dc=0)
    for (let nr = tr - 1; nr >= 0; nr--) {
      const p = grid[nr * 9 + tc];
      if (p !== 0) {
        if (p === rook1 || p === rook2 || (backDir === -1 && p === lance)) return true;
        break;
      }
    }
    // Down (dr=1, dc=0)
    for (let nr = tr + 1; nr < 9; nr++) {
      const p = grid[nr * 9 + tc];
      if (p !== 0) {
        if (p === rook1 || p === rook2 || (backDir === 1 && p === lance)) return true;
        break;
      }
    }
    // Left
    for (let nc = tc - 1; nc >= 0; nc--) {
      const p = grid[tr * 9 + nc];
      if (p !== 0) {
        if (p === rook1 || p === rook2) return true;
        break;
      }
    }
    // Right
    for (let nc = tc + 1; nc < 9; nc++) {
      const p = grid[tr * 9 + nc];
      if (p !== 0) {
        if (p === rook1 || p === rook2) return true;
        break;
      }
    }

    // 4. Diagonal rays (B, +B)
    const bish1 = attacker * B;
    const bish2 = attacker * PB;
    for (let nr = tr - 1, nc = tc - 1; nr >= 0 && nc >= 0; nr--, nc--) {
      const p = grid[nr * 9 + nc];
      if (p !== 0) {
        if (p === bish1 || p === bish2) return true;
        break;
      }
    }
    for (let nr = tr - 1, nc = tc + 1; nr >= 0 && nc < 9; nr--, nc++) {
      const p = grid[nr * 9 + nc];
      if (p !== 0) {
        if (p === bish1 || p === bish2) return true;
        break;
      }
    }
    for (let nr = tr + 1, nc = tc - 1; nr < 9 && nc >= 0; nr++, nc--) {
      const p = grid[nr * 9 + nc];
      if (p !== 0) {
        if (p === bish1 || p === bish2) return true;
        break;
      }
    }
    for (let nr = tr + 1, nc = tc + 1; nr < 9 && nc < 9; nr++, nc++) {
      const p = grid[nr * 9 + nc];
      if (p !== 0) {
        if (p === bish1 || p === bish2) return true;
        break;
      }
    }

    return false;
  }

  isInCheck(side: number): boolean {
    const kSq = side === 1 ? this.senteKing : this.goteKing;
    if (kSq < 0) return false;
    return this.isAttacked(kSq, -side);
  }

  hasPawnOnFile(c: number, side: number): boolean {
    const target = side * P;
    const grid = this.grid;
    for (let r = 0; r < 9; r++) {
      if (grid[r * 9 + c] === target) return true;
    }
    return false;
  }

  /** Generate pseudo-legal moves into `out` buffer starting at `offset`. Returns new end index. */
  generatePseudoMoves(out: Int32Array, offset: number, capturesOnly: boolean): number {
    let idx = offset;
    const side = this.turn;
    const dir = side === 1 ? -1 : 1;
    const grid = this.grid;

    const pushBoardMove = (fromSq: number, toSq: number, movedAbs: number, capAbs: number) => {
      if (capturesOnly && capAbs === 0) {
        // Also allow promotions in quiescence
        const fromR = (fromSq / 9) | 0;
        const toR = (toSq / 9) | 0;
        const canProm =
          movedAbs < 8 &&
          movedAbs !== G &&
          (side === 1 ? fromR <= 2 || toR <= 2 : fromR >= 6 || toR >= 6);
        if (!canProm) return;
        out[idx++] = encodeBoardMove(fromSq, toSq, 1, capAbs, movedAbs);
        return;
      }

      const fromR = (fromSq / 9) | 0;
      const toR = (toSq / 9) | 0;
      const canProm =
        movedAbs < 8 &&
        movedAbs !== G &&
        (side === 1 ? fromR <= 2 || toR <= 2 : fromR >= 6 || toR >= 6);

      if (canProm) {
        const mustProm =
          ((movedAbs === P || movedAbs === L) && (side === 1 ? toR === 0 : toR === 8)) ||
          (movedAbs === N && (side === 1 ? toR <= 1 : toR >= 7));
        out[idx++] = encodeBoardMove(fromSq, toSq, 1, capAbs, movedAbs);
        if (!mustProm) {
          // Prune clearly inferior non-promotions of R, B, P in deep search? Keep Silver/Knight/Lance unpromoted.
          if (movedAbs !== R && movedAbs !== B && movedAbs !== P) {
            out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
          } else if (capturesOnly) {
            // Skip unpromoted R/B/P in quiescence
          } else {
            out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
          }
        }
      } else {
        out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
      }
    };

    const tryStep = (fromSq: number, r: number, c: number, dr: number, dc: number, movedAbs: number) => {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= 9 || nc < 0 || nc >= 9) return;
      const toSq = nr * 9 + nc;
      const occ = grid[toSq];
      if (occ !== 0) {
        if ((occ > 0 ? 1 : -1) === side) return;
        pushBoardMove(fromSq, toSq, movedAbs, occ > 0 ? occ : -occ);
      } else {
        pushBoardMove(fromSq, toSq, movedAbs, 0);
      }
    };

    const trySlide = (fromSq: number, r: number, c: number, dr: number, dc: number, movedAbs: number) => {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 9 && nc >= 0 && nc < 9) {
        const toSq = nr * 9 + nc;
        const occ = grid[toSq];
        if (occ !== 0) {
          if ((occ > 0 ? 1 : -1) !== side) {
            pushBoardMove(fromSq, toSq, movedAbs, occ > 0 ? occ : -occ);
          }
          break;
        }
        pushBoardMove(fromSq, toSq, movedAbs, 0);
        nr += dr;
        nc += dc;
      }
    };

    // 1. Board moves
    for (let sq = 0; sq < 81; sq++) {
      const p = grid[sq];
      if (p === 0 || (p > 0 ? 1 : -1) !== side) continue;
      const abs = p > 0 ? p : -p;
      const r = (sq / 9) | 0;
      const c = sq % 9;

      switch (abs) {
        case P:
          tryStep(sq, r, c, dir, 0, abs);
          break;
        case L:
          trySlide(sq, r, c, dir, 0, abs);
          break;
        case N:
          tryStep(sq, r, c, dir * 2, -1, abs);
          tryStep(sq, r, c, dir * 2, 1, abs);
          break;
        case S:
          tryStep(sq, r, c, dir, -1, abs);
          tryStep(sq, r, c, dir, 0, abs);
          tryStep(sq, r, c, dir, 1, abs);
          tryStep(sq, r, c, -dir, -1, abs);
          tryStep(sq, r, c, -dir, 1, abs);
          break;
        case G:
        case PP:
        case PL:
        case PN:
        case PS:
          tryStep(sq, r, c, dir, -1, abs);
          tryStep(sq, r, c, dir, 0, abs);
          tryStep(sq, r, c, dir, 1, abs);
          tryStep(sq, r, c, 0, -1, abs);
          tryStep(sq, r, c, 0, 1, abs);
          tryStep(sq, r, c, -dir, 0, abs);
          break;
        case B:
          trySlide(sq, r, c, -1, -1, abs);
          trySlide(sq, r, c, -1, 1, abs);
          trySlide(sq, r, c, 1, -1, abs);
          trySlide(sq, r, c, 1, 1, abs);
          break;
        case R:
          trySlide(sq, r, c, -1, 0, abs);
          trySlide(sq, r, c, 1, 0, abs);
          trySlide(sq, r, c, 0, -1, abs);
          trySlide(sq, r, c, 0, 1, abs);
          break;
        case PB:
          trySlide(sq, r, c, -1, -1, abs);
          trySlide(sq, r, c, -1, 1, abs);
          trySlide(sq, r, c, 1, -1, abs);
          trySlide(sq, r, c, 1, 1, abs);
          tryStep(sq, r, c, -1, 0, abs);
          tryStep(sq, r, c, 1, 0, abs);
          tryStep(sq, r, c, 0, -1, abs);
          tryStep(sq, r, c, 0, 1, abs);
          break;
        case PR:
          trySlide(sq, r, c, -1, 0, abs);
          trySlide(sq, r, c, 1, 0, abs);
          trySlide(sq, r, c, 0, -1, abs);
          trySlide(sq, r, c, 0, 1, abs);
          tryStep(sq, r, c, -1, -1, abs);
          tryStep(sq, r, c, -1, 1, abs);
          tryStep(sq, r, c, 1, -1, abs);
          tryStep(sq, r, c, 1, 1, abs);
          break;
        case K:
          tryStep(sq, r, c, -1, -1, abs);
          tryStep(sq, r, c, -1, 0, abs);
          tryStep(sq, r, c, -1, 1, abs);
          tryStep(sq, r, c, 0, -1, abs);
          tryStep(sq, r, c, 0, 1, abs);
          tryStep(sq, r, c, 1, -1, abs);
          tryStep(sq, r, c, 1, 0, abs);
          tryStep(sq, r, c, 1, 1, abs);
          break;
      }
    }

    if (capturesOnly) return idx;

    // 2. Drops
    const handOffset = side === 1 ? 0 : 8;
    const pawnFileMask = new Uint8Array(9);
    if (this.hands[handOffset + P] > 0) {
      for (let c = 0; c < 9; c++) {
        if (this.hasPawnOnFile(c, side)) pawnFileMask[c] = 1;
      }
    }

    for (let pCode = R; pCode >= P; pCode--) {
      if (this.hands[handOffset + pCode] <= 0) continue;
      let minR = 0;
      let maxR = 8;
      if (pCode === P || pCode === L) {
        if (side === 1) minR = 1;
        else maxR = 7;
      } else if (pCode === N) {
        if (side === 1) minR = 2;
        else maxR = 6;
      }

      for (let r = minR; r <= maxR; r++) {
        const rowBase = r * 9;
        for (let c = 0; c < 9; c++) {
          if (grid[rowBase + c] !== EMPTY) continue;
          if (pCode === P && pawnFileMask[c]) continue;
          out[idx++] = encodeDropMove(pCode, rowBase + c);
        }
      }
    }

    return idx;
  }

  /** Check if current side has any legal move (used for Uchifuzume check). */
  hasAnyLegalMove(scratchBuf: Int32Array, offset: number): boolean {
    const side = this.turn;
    const end = this.generatePseudoMoves(scratchBuf, offset, false);
    for (let i = offset; i < end; i++) {
      const m = scratchBuf[i];
      this.makeMove(m);
      const illegal = this.isInCheck(side);
      this.unmakeMove(m);
      if (!illegal) return true;
    }
    return false;
  }

  /** Static evaluation from current side-to-move's perspective (negamax convention). */
  evaluate(): number {
    let score = 0; // Sente perspective
    const grid = this.grid;
    const sk = this.senteKing;
    const gk = this.goteKing;
    const skR = sk >= 0 ? (sk / 9) | 0 : 8;
    const skC = sk >= 0 ? sk % 9 : 4;
    const gkR = gk >= 0 ? (gk / 9) | 0 : 0;
    const gkC = gk >= 0 ? gk % 9 : 4;

    let senteKingDef = 0;
    let goteKingDef = 0;
    let senteAttackOnGote = 0;
    let goteAttackOnSente = 0;

    for (let sq = 0; sq < 81; sq++) {
      const p = grid[sq];
      if (p === 0) continue;

      const isSente = p > 0;
      const abs = isSente ? p : -p;
      const pstSq = isSente ? sq : 80 - sq;
      let val = PIECE_VAL[abs];

      switch (abs) {
        case P:
          val += PST_PAWN[pstSq];
          break;
        case K:
          val += PST_KING[pstSq];
          break;
        case G:
        case PP:
        case PL:
        case PN:
        case PS:
          val += PST_GOLD[pstSq];
          break;
        case S:
          val += PST_SILVER[pstSq];
          break;
        case B:
        case R:
        case PB:
        case PR:
          val += PST_MAJOR[pstSq];
          break;
        case N:
        case L: {
          const adv = isSente ? 8 - ((sq / 9) | 0) : (sq / 9) | 0;
          val += adv * 6;
          break;
        }
      }

      const r = (sq / 9) | 0;
      const c = sq % 9;

      if (isSente) {
        if (abs === G || abs === S) {
          const dOwn = Math.max(Math.abs(r - skR), Math.abs(c - skC));
          if (dOwn <= 2) senteKingDef += dOwn === 1 ? 24 : 12;
        }
        if (abs !== K) {
          const dEnemy = Math.abs(r - gkR) + Math.abs(c - gkC);
          if (dEnemy <= 3) {
            const weight = abs >= PB ? 24 : abs >= G ? 16 : abs >= S ? 12 : 7;
            senteAttackOnGote += (4 - dEnemy) * weight;
          }
        }
        score += val;
      } else {
        if (abs === G || abs === S) {
          const dOwn = Math.max(Math.abs(r - gkR), Math.abs(c - gkC));
          if (dOwn <= 2) goteKingDef += dOwn === 1 ? 24 : 12;
        }
        if (abs !== K) {
          const dEnemy = Math.abs(r - skR) + Math.abs(c - skC);
          if (dEnemy <= 3) {
            const weight = abs >= PB ? 24 : abs >= G ? 16 : abs >= S ? 12 : 7;
            goteAttackOnSente += (4 - dEnemy) * weight;
          }
        }
        score -= val;
      }
    }

    // Hand pieces & drop threat
    let senteHandPower = 0;
    let goteHandPower = 0;
    for (let pt = P; pt <= R; pt++) {
      const sc = this.hands[pt];
      if (sc > 0) {
        score += sc * HAND_VAL[pt];
        if (pt >= S) senteHandPower += sc * (pt >= B ? 20 : 12);
      }
      const gc = this.hands[8 + pt];
      if (gc > 0) {
        score -= gc * HAND_VAL[pt];
        if (pt >= S) goteHandPower += gc * (pt >= B ? 20 : 12);
      }
    }

    score += senteKingDef - goteKingDef;
    score += senteAttackOnGote - goteAttackOnSente;
    // Extra threat when attacker holds hand pieces against an under-defended king
    if (goteKingDef < 24 && senteHandPower > 0) score += Math.min(80, senteHandPower);
    if (senteKingDef < 24 && goteHandPower > 0) score -= Math.min(80, goteHandPower);

    // Slight tempo bonus for side to move
    score += this.turn * 12;

    return this.turn === 1 ? score : -score;
  }

  hasNonPawnMaterial(side: number): boolean {
    const grid = this.grid;
    for (let sq = 0; sq < 81; sq++) {
      const p = grid[sq];
      if (p === 0 || (p > 0 ? 1 : -1) !== side) continue;
      const abs = p > 0 ? p : -p;
      if (abs !== K && abs !== P) return true;
    }
    const off = side === 1 ? 0 : 8;
    for (let pt = L; pt <= R; pt++) {
      if (this.hands[off + pt] > 0) return true;
    }
    return false;
  }
}

export interface DeepSearchOptions {
  maxDepth?: number;
  maxNodes?: number;
  maxTimeMs?: number;
  maxAdviceCount?: number;
}

export interface DeepSearchProgress {
  done: boolean;
  depth: number;
  nodes: number;
  bestMove: Move | null;
  adviceMoves: AdviceMove[];
  bestScore: number;
  isMate: boolean;
}

interface RootEntry {
  packed: number;
  move: Move;
  notation: string;
  score: number;
}

export class DeepSearchSession {
  private fb = new FastBoard();
  private rootState: BoardState;
  private rootMoves: RootEntry[] = [];
  private maxDepth: number;
  private maxNodes: number;
  private maxTimeMs: number;
  private maxAdviceCount: number;

  // Transposition table
  private ttKeyHi = new Int32Array(TT_SIZE);
  private ttKeyLo = new Int32Array(TT_SIZE);
  private ttDepth = new Int8Array(TT_SIZE);
  private ttFlag = new Uint8Array(TT_SIZE);
  private ttScore = new Int32Array(TT_SIZE);
  private ttMove = new Int32Array(TT_SIZE);

  // Move buffers & ordering heuristics
  private moveBuf = new Int32Array(MAX_PLY * 512);
  private scoreBuf = new Int32Array(MAX_PLY * 512);
  private killer1 = new Int32Array(MAX_PLY);
  private killer2 = new Int32Array(MAX_PLY);
  private history = new Int32Array(16 * 81);

  // Iterative deepening state
  private currentDepth = 1;
  private rootIdx = 0;
  private rootAlpha = -Infinity;
  private rootBestScore = -Infinity;
  private completedDepth = 0;
  private totalNodes = 0;
  private startWallMs = 0;
  private done = false;
  private cancelled = false;

  // Per-slice limits
  private sliceDeadline = 0;
  private sliceNodeLimit = 0;
  private sliceAborted = false;

  // Latest completed/best results
  private latestAdvice: AdviceMove[] = [];
  private latestBestScore = 0;

  constructor(state: BoardState, side: Side, options: DeepSearchOptions = {}) {
    this.rootState = state;
    this.maxDepth = options.maxDepth ?? 6;
    this.maxNodes = options.maxNodes ?? 240000;
    this.maxTimeMs = options.maxTimeMs ?? 2800;
    this.maxAdviceCount = options.maxAdviceCount ?? 3;

    this.fb.loadFrom(state);
    this.startWallMs = performance.now();

    if (state.turn !== side) {
      this.done = true;
      return;
    }

    // Build exact legal root moves using rules.ts so every returned Move is 100% rules-verified
    const legalMoves = getAllLegalMoves(state);
    if (legalMoves.length === 0) {
      this.done = true;
      return;
    }

    for (const m of legalMoves) {
      let packed = 0;
      if (m.kind === 'drop') {
        packed = encodeDropMove(BASE_TYPE_TO_CODE[m.pieceType], m.toR * 9 + m.toC);
      } else {
        const fromSq = m.fromR * 9 + m.fromC;
        const toSq = m.toR * 9 + m.toC;
        const movedAbs =
          BASE_TYPE_TO_CODE[m.piece.type] + (m.piece.promoted ? 8 : 0);
        const capAbs = m.captured
          ? BASE_TYPE_TO_CODE[m.captured.type] + (m.captured.promoted ? 8 : 0)
          : 0;
        packed = encodeBoardMove(fromSq, toSq, m.promote ? 1 : 0, capAbs, movedAbs);
      }
      this.rootMoves.push({
        packed,
        move: m,
        notation: formatMoveNotation(m, state),
        score: -Infinity,
      });
    }

    // Initial ordering of root moves (captures, promotions, attacks near enemy king)
    const enemyKingSq = side === 'sente' ? this.fb.goteKing : this.fb.senteKing;
    const ekR = enemyKingSq >= 0 ? (enemyKingSq / 9) | 0 : 0;
    const ekC = enemyKingSq >= 0 ? enemyKingSq % 9 : 4;
    this.rootMoves.sort((a, b) => {
      return this.scoreMoveQuick(b.packed, ekR, ekC) - this.scoreMoveQuick(a.packed, ekR, ekC);
    });

    if (this.rootMoves.length === 1) {
      this.latestBestScore = 0;
      this.latestAdvice = [
        {
          move: this.rootMoves[0].move,
          score: 0,
          rank: 1,
          notation: this.rootMoves[0].notation,
          isMate: false,
          reason: explainRecommendedMove(state, this.rootMoves[0].move, 0, false),
        },
      ];
      this.completedDepth = 1;
      this.done = true;
    }
  }

  public cancel(): void {
    this.cancelled = true;
    this.done = true;
  }

  public isDone(): boolean {
    return this.done;
  }

  private scoreMoveQuick(packed: number, ekR: number, ekC: number): number {
    let s = 0;
    const capAbs = (packed >> 15) & 0x1f;
    const movedAbs = (packed >> 20) & 0xf;
    const promote = (packed >> 14) & 1;
    const toSq = packed & 0x7f;
    if (capAbs > 0) s += PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs] + 20000;
    if (promote) s += 8000;
    const dist = Math.abs(((toSq / 9) | 0) - ekR) + Math.abs((toSq % 9) - ekC);
    if (dist <= 2) s += (3 - dist) * 600;
    return s;
  }

  /** Advance search by one cooperative time/node slice. */
  public stepChunk(timeBudgetMs = 14, nodeBudget = 7500): DeepSearchProgress {
    if (this.done || this.cancelled) {
      return this.buildProgress();
    }

    const now = performance.now();
    this.sliceDeadline = now + timeBudgetMs;
    this.sliceNodeLimit = this.totalNodes + nodeBudget;
    this.sliceAborted = false;

    while (!this.done && !this.cancelled) {
      if (this.currentDepth > this.maxDepth) {
        this.done = true;
        break;
      }

      // Initialize new depth iteration
      if (this.rootIdx === 0) {
        this.rootAlpha = -MATE_SCORE * 2;
        this.rootBestScore = -MATE_SCORE * 2;
      }

      // Search remaining root moves at currentDepth
      while (this.rootIdx < this.rootMoves.length) {
        const entry = this.rootMoves[this.rootIdx];
        this.fb.makeMove(entry.packed);

        let val: number;
        const depthLeft = this.currentDepth - 1;
        if (this.rootIdx === 0 || this.currentDepth <= 2) {
          val = -this.negamax(depthLeft, -MATE_SCORE * 2, -this.rootAlpha, 1, true);
        } else {
          // Principal Variation Search (null window)
          val = -this.negamax(depthLeft, -(this.rootAlpha + 1), -this.rootAlpha, 1, true);
          if (!this.sliceAborted && val > this.rootAlpha) {
            val = -this.negamax(depthLeft, -MATE_SCORE * 2, -this.rootAlpha, 1, true);
          }
        }

        this.fb.unmakeMove(entry.packed);

        if (this.sliceAborted) {
          // Check if overall budget exhausted
          if (
            this.completedDepth >= 2 &&
            (this.totalNodes >= this.maxNodes || performance.now() - this.startWallMs >= this.maxTimeMs)
          ) {
            this.done = true;
          }
          return this.buildProgress();
        }

        entry.score = val;
        if (val > this.rootBestScore) {
          this.rootBestScore = val;
        }
        if (val > this.rootAlpha) {
          this.rootAlpha = val;
        }

        this.rootIdx++;

        // Immediate forced mate found at root — no need to search deeper!
        if (val >= MATE_THRESHOLD && this.rootIdx >= 1) {
          // Finish remaining moves at this depth only if depth === 1 (to find mate-in-1), else stop
          if (this.currentDepth >= 2) {
            this.completedDepth = this.currentDepth;
            this.finalizeDepthResults(this.rootIdx);
            this.done = true;
            return this.buildProgress();
          }
        }

        // Yield back to UI if slice budget reached
        if (this.totalNodes >= this.sliceNodeLimit || performance.now() >= this.sliceDeadline) {
          // Update partial advice if depth >= 2 and we found a better move
          if (this.completedDepth >= 2 && this.totalNodes >= this.maxNodes) {
            this.done = true;
          }
          return this.buildProgress();
        }
      }

      // Finished all root moves for `currentDepth`!
      this.completedDepth = this.currentDepth;
      this.finalizeDepthResults(this.rootMoves.length);

      // Stop early if forced mate found or overall budget reached
      if (
        Math.abs(this.latestBestScore) >= MATE_THRESHOLD ||
        this.currentDepth >= this.maxDepth ||
        this.totalNodes >= this.maxNodes ||
        performance.now() - this.startWallMs >= this.maxTimeMs
      ) {
        this.done = true;
        break;
      }

      // Advance to next depth
      this.currentDepth++;
      this.rootIdx = 0;

      // Yield between depths if slice time used
      if (this.totalNodes >= this.sliceNodeLimit || performance.now() >= this.sliceDeadline) {
        break;
      }
    }

    return this.buildProgress();
  }

  private finalizeDepthResults(evaluatedCount: number): void {
    // Sort evaluated root moves descending by score so next depth searches best move first
    const slice = this.rootMoves.slice(0, evaluatedCount);
    slice.sort((a, b) => b.score - a.score);
    for (let i = 0; i < slice.length; i++) {
      this.rootMoves[i] = slice[i];
    }

    const best = this.rootMoves[0];
    if (!best) return;
    this.latestBestScore = best.score;

    const chosen: AdviceMove[] = [];
    const usedTargets = new Set<string>();
    const bestScore = best.score;

    for (let i = 0; i < evaluatedCount && chosen.length < this.maxAdviceCount; i++) {
      const r = this.rootMoves[i];
      if (chosen.length > 0 && bestScore - r.score > 95) break;
      const key = `${r.move.toR},${r.move.toC}`;
      if (usedTargets.has(key)) continue;
      usedTargets.add(key);
      const isMate = r.score >= MATE_THRESHOLD;
      chosen.push({
        move: r.move,
        score: r.score,
        rank: chosen.length + 1,
        notation: r.notation,
        isMate,
        reason: explainRecommendedMove(this.rootState, r.move, r.score, isMate),
      });
    }

    this.latestAdvice = chosen;
  }

  private buildProgress(): DeepSearchProgress {
    return {
      done: this.done,
      depth: this.completedDepth,
      nodes: this.totalNodes,
      bestMove: this.latestAdvice[0]?.move ?? this.rootMoves[0]?.move ?? null,
      adviceMoves: this.latestAdvice,
      bestScore: this.latestBestScore,
      isMate: this.latestBestScore >= MATE_THRESHOLD,
    };
  }

  private checkAbort(): boolean {
    if ((this.totalNodes & 255) === 0) {
      if (
        this.cancelled ||
        this.totalNodes >= this.sliceNodeLimit ||
        performance.now() >= this.sliceDeadline
      ) {
        this.sliceAborted = true;
        return true;
      }
    }
    return this.sliceAborted;
  }

  private negamax(
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
    allowNull: boolean,
  ): number {
    this.totalNodes++;
    if (this.checkAbort()) return 0;

    if (ply >= MAX_PLY - 1) {
      return this.fb.evaluate();
    }

    const side = this.fb.turn;
    const inCheck = this.fb.isInCheck(side);

    // Check extension: never enter quiescence while in check
    if (inCheck && ply < MAX_PLY - 8) {
      depth++;
    }

    if (depth <= 0) {
      return this.quiescence(alpha, beta, ply, 4);
    }

    // Transposition Table lookup
    const ttIdx = this.fb.hashLo & TT_MASK;
    let ttBestMove = 0;
    if (
      this.ttFlag[ttIdx] !== 0 &&
      this.ttKeyHi[ttIdx] === this.fb.hashHi &&
      this.ttKeyLo[ttIdx] === this.fb.hashLo
    ) {
      ttBestMove = this.ttMove[ttIdx];
      if (this.ttDepth[ttIdx] >= depth) {
        let ttScore = this.ttScore[ttIdx];
        if (ttScore > MATE_THRESHOLD) ttScore -= ply;
        else if (ttScore < -MATE_THRESHOLD) ttScore += ply;

        const flag = this.ttFlag[ttIdx];
        if (flag === TT_EXACT) return ttScore;
        if (flag === TT_BETA && ttScore >= beta) return ttScore;
        if (flag === TT_ALPHA && ttScore <= alpha) return ttScore;
      }
    }

    // Null-Move Pruning (skip in check, low depth, or low material)
    if (
      allowNull &&
      !inCheck &&
      depth >= 3 &&
      beta < MATE_THRESHOLD &&
      this.fb.hasNonPawnMaterial(side)
    ) {
      this.fb.makeNullMove();
      const nullScore = -this.negamax(depth - 1 - 2, -beta, -beta + 1, ply + 1, false);
      this.fb.makeNullMove();
      if (this.sliceAborted) return 0;
      if (nullScore >= beta && nullScore < MATE_THRESHOLD) {
        return beta;
      }
    }

    const bufStart = ply * 512;
    const bufEnd = this.fb.generatePseudoMoves(this.moveBuf, bufStart, false);
    const count = bufEnd - bufStart;

    // Score moves for incremental selection sort
    const k1 = this.killer1[ply];
    const k2 = this.killer2[ply];
    const enemyKingSq = side === 1 ? this.fb.goteKing : this.fb.senteKing;
    const ekR = enemyKingSq >= 0 ? (enemyKingSq / 9) | 0 : 0;
    const ekC = enemyKingSq >= 0 ? enemyKingSq % 9 : 4;

    for (let i = bufStart; i < bufEnd; i++) {
      const m = this.moveBuf[i];
      let s = 0;
      if (m === ttBestMove) {
        s = 1000000;
      } else {
        const capAbs = (m >> 15) & 0x1f;
        const movedAbs = (m >> 20) & 0xf;
        const promote = (m >> 14) & 1;
        if (capAbs > 0) {
          s = 100000 + PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs];
        }
        if (promote) s += 30000;
        if (s === 0) {
          if (m === k1) s = 25000;
          else if (m === k2) s = 24000;
          else {
            const toSq = m & 0x7f;
            s = this.history[movedAbs * 81 + toSq];
            const dist = Math.abs(((toSq / 9) | 0) - ekR) + Math.abs((toSq % 9) - ekC);
            if (dist <= 2) s += (3 - dist) * 200;
          }
        }
      }
      this.scoreBuf[i] = s;
    }

    const origAlpha = alpha;
    let bestScore = -MATE_SCORE * 2;
    let bestMove = 0;
    let legalCount = 0;

    for (let i = bufStart; i < bufEnd; i++) {
      // Pick highest-scored move remaining
      let bestJ = i;
      let bestS = this.scoreBuf[i];
      for (let j = i + 1; j < bufEnd; j++) {
        if (this.scoreBuf[j] > bestS) {
          bestS = this.scoreBuf[j];
          bestJ = j;
        }
      }
      if (bestJ !== i) {
        const tmpM = this.moveBuf[i];
        this.moveBuf[i] = this.moveBuf[bestJ];
        this.moveBuf[bestJ] = tmpM;
        this.scoreBuf[bestJ] = this.scoreBuf[i];
      }

      const move = this.moveBuf[i];
      this.fb.makeMove(move);

      // Legality check: did we leave our own king in check?
      if (this.fb.isInCheck(side)) {
        this.fb.unmakeMove(move);
        continue;
      }

      // Uchifuzume check: pawn drop directly in front of enemy king causing mate
      const fromRaw = (move >> 7) & 0x7f;
      if (fromRaw === DROP_BASE + P) {
        const toSq = move & 0x7f;
        const expectedSq = enemyKingSq + (side === 1 ? 9 : -9);
        if (toSq === expectedSq && this.fb.isInCheck(-side)) {
          if (!this.fb.hasAnyLegalMove(this.moveBuf, (ply + 1) * 512)) {
            this.fb.unmakeMove(move);
            continue;
          }
        }
      }

      legalCount++;

      const isQuiet = ((move >> 15) & 0x1f) === 0 && ((move >> 14) & 1) === 0;
      let score: number;

      if (legalCount === 1) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        // Late Move Reductions (LMR) for late quiet moves
        let reduction = 0;
        if (depth >= 3 && legalCount >= 5 && isQuiet && !inCheck) {
          reduction = legalCount >= 14 && depth >= 4 ? 2 : 1;
        }
        score = -this.negamax(depth - 1 - reduction, -(alpha + 1), -alpha, ply + 1, true);
        if (!this.sliceAborted && score > alpha && reduction > 0) {
          score = -this.negamax(depth - 1, -(alpha + 1), -alpha, ply + 1, true);
        }
        if (!this.sliceAborted && score > alpha && score < beta) {
          score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        }
      }

      this.fb.unmakeMove(move);
      if (this.sliceAborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (isQuiet) {
            if (this.killer1[ply] !== move) {
              this.killer2[ply] = this.killer1[ply];
              this.killer1[ply] = move;
            }
            const movedAbs = (move >> 20) & 0xf;
            const toSq = move & 0x7f;
            const hIdx = movedAbs * 81 + toSq;
            this.history[hIdx] = Math.min(20000, this.history[hIdx] + depth * depth);
          }
          break;
        }
      }
    }

    if (legalCount === 0) {
      // Checkmated (prefer faster mates)
      return -MATE_SCORE + ply;
    }

    // Store in Transposition Table
    let storeScore = bestScore;
    if (storeScore > MATE_THRESHOLD) storeScore += ply;
    else if (storeScore < -MATE_THRESHOLD) storeScore -= ply;

    this.ttKeyHi[ttIdx] = this.fb.hashHi;
    this.ttKeyLo[ttIdx] = this.fb.hashLo;
    this.ttDepth[ttIdx] = depth;
    this.ttScore[ttIdx] = storeScore;
    this.ttMove[ttIdx] = bestMove;
    this.ttFlag[ttIdx] =
      bestScore <= origAlpha ? TT_ALPHA : bestScore >= beta ? TT_BETA : TT_EXACT;

    return bestScore;
  }

  private quiescence(alpha: number, beta: number, ply: number, qDepth: number): number {
    this.totalNodes++;
    if (this.checkAbort()) return 0;

    const standPat = this.fb.evaluate();
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;

    if (qDepth <= 0 || ply >= MAX_PLY - 1) return alpha;

    const side = this.fb.turn;
    const bufStart = ply * 512;
    const bufEnd = this.fb.generatePseudoMoves(this.moveBuf, bufStart, true);

    for (let i = bufStart; i < bufEnd; i++) {
      const m = this.moveBuf[i];
      const capAbs = (m >> 15) & 0x1f;
      const movedAbs = (m >> 20) & 0xf;
      const promote = (m >> 14) & 1;
      this.scoreBuf[i] = PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs] + (promote ? 5000 : 0);
    }

    for (let i = bufStart; i < bufEnd; i++) {
      let bestJ = i;
      let bestS = this.scoreBuf[i];
      for (let j = i + 1; j < bufEnd; j++) {
        if (this.scoreBuf[j] > bestS) {
          bestS = this.scoreBuf[j];
          bestJ = j;
        }
      }
      if (bestJ !== i) {
        const tmpM = this.moveBuf[i];
        this.moveBuf[i] = this.moveBuf[bestJ];
        this.moveBuf[bestJ] = tmpM;
        this.scoreBuf[bestJ] = this.scoreBuf[i];
      }

      const move = this.moveBuf[i];
      // Delta pruning: skip hopeless captures far below alpha
      const capAbs = (move >> 15) & 0x1f;
      const promote = (move >> 14) & 1;
      if (standPat + PIECE_VAL[capAbs] + (promote ? 450 : 0) + 180 < alpha) {
        continue;
      }

      this.fb.makeMove(move);
      if (this.fb.isInCheck(side)) {
        this.fb.unmakeMove(move);
        continue;
      }

      const score = -this.quiescence(-beta, -alpha, ply + 1, qDepth - 1);
      this.fb.unmakeMove(move);
      if (this.sliceAborted) return 0;

      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }

    return alpha;
  }
}

/** Format evaluation score into intuitive Japanese Shogi advantage text. */
export function formatEvalLabel(score: number, isMate: boolean): string {
  if (isMate || score >= MATE_THRESHOLD) return '詰みあり！';
  if (score <= -MATE_THRESHOLD) return '被詰み警戒';
  if (score >= 1200) return `勝勢 (+${score})`;
  if (score >= 550) return `優勢 (+${score})`;
  if (score >= 180) return `有利 (+${score})`;
  if (score > -180) return `互角 (${score >= 0 ? '+' : ''}${score})`;
  if (score > -550) return `やや不利 (${score})`;
  if (score > -1200) return `不利 (${score})`;
  return `劣勢 (${score})`;
}
