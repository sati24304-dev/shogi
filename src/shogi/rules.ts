import {
  BasePieceType,
  BoardMove,
  BoardState,
  DropMove,
  HandCounts,
  HandPieceType,
  Move,
  Piece,
  Side,
} from '../types';

export const HAND_ORDER: HandPieceType[] = ['R', 'B', 'G', 'S', 'N', 'L', 'P'];

export const PIECE_KANJI: Record<BasePieceType, { normal: string; promoted?: string; goteNormal?: string }> = {
  K: { normal: '王', goteNormal: '玉' },
  R: { normal: '飛', promoted: '龍' },
  B: { normal: '角', promoted: '馬' },
  G: { normal: '金' },
  S: { normal: '銀', promoted: '全' },
  N: { normal: '桂', promoted: '圭' },
  L: { normal: '香', promoted: '杏' },
  P: { normal: '歩', promoted: 'と' },
};

export const PIECE_FULL_NAME: Record<BasePieceType, { normal: string; promoted?: string }> = {
  K: { normal: '王将' },
  R: { normal: '飛車', promoted: '龍王' },
  B: { normal: '角行', promoted: '龍馬' },
  G: { normal: '金将' },
  S: { normal: '銀将', promoted: '成銀' },
  N: { normal: '桂馬', promoted: '成桂' },
  L: { normal: '香車', promoted: '成香' },
  P: { normal: '歩兵', promoted: 'と金' },
};

const FILE_KANJI = ['９', '８', '７', '６', '５', '４', '３', '２', '１'];
const RANK_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

export function opponent(side: Side): Side {
  return side === 'sente' ? 'gote' : 'sente';
}

export function createEmptyHands(): HandCounts {
  return { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
}

export function cloneState(state: BoardState): BoardState {
  const grid: (Piece | null)[][] = new Array(9);
  for (let r = 0; r < 9; r++) {
    const row: (Piece | null)[] = new Array(9);
    for (let c = 0; c < 9; c++) {
      const p = state.grid[r][c];
      row[c] = p ? { type: p.type, owner: p.owner, promoted: p.promoted } : null;
    }
    grid[r] = row;
  }
  return {
    grid,
    hands: {
      sente: { ...state.hands.sente },
      gote: { ...state.hands.gote },
    },
    turn: state.turn,
    moveCount: state.moveCount,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
  };
}

export function createInitialState(): BoardState {
  const grid: (Piece | null)[][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => null),
  );

  const place = (r: number, c: number, type: BasePieceType, owner: Side) => {
    grid[r][c] = { type, owner, promoted: false };
  };

  const backRank: BasePieceType[] = ['L', 'N', 'S', 'G', 'K', 'G', 'S', 'N', 'L'];
  for (let c = 0; c < 9; c++) {
    place(0, c, backRank[c], 'gote');
    place(2, c, 'P', 'gote');
    place(6, c, 'P', 'sente');
    place(8, c, backRank[c], 'sente');
  }
  // Gote: Rook at 8二 (row 1, col 1), Bishop at 2二 (row 1, col 7)
  place(1, 1, 'R', 'gote');
  place(1, 7, 'B', 'gote');
  // Sente: Bishop at 8八 (row 7, col 1), Rook at 2八 (row 7, col 7)
  place(7, 1, 'B', 'sente');
  place(7, 7, 'R', 'sente');

  return {
    grid,
    hands: {
      sente: createEmptyHands(),
      gote: createEmptyHands(),
    },
    turn: 'sente',
    moveCount: 0,
    lastMove: null,
  };
}

export function canPromotePiece(type: BasePieceType): boolean {
  return type !== 'K' && type !== 'G';
}

export function isInPromotionZone(row: number, side: Side): boolean {
  return side === 'sente' ? row <= 2 : row >= 6;
}

export function mustPromote(type: BasePieceType, toR: number, side: Side): boolean {
  if (type === 'P' || type === 'L') {
    return side === 'sente' ? toR === 0 : toR === 8;
  }
  if (type === 'N') {
    return side === 'sente' ? toR <= 1 : toR >= 7;
  }
  return false;
}

export function canDropAt(type: HandPieceType, toR: number, side: Side): boolean {
  if (type === 'P' || type === 'L') {
    return side === 'sente' ? toR > 0 : toR < 8;
  }
  if (type === 'N') {
    return side === 'sente' ? toR > 1 : toR < 7;
  }
  return true;
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 9 && c >= 0 && c < 9;
}

/** Generate all pseudo-legal target squares for a piece at (r, c). */
function getPieceTargets(grid: (Piece | null)[][], r: number, c: number, piece: Piece): [number, number][] {
  const dir = piece.owner === 'sente' ? -1 : 1;
  const targets: [number, number][] = [];

  const addStep = (dr: number, dc: number) => {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc)) return;
    const occ = grid[nr][nc];
    if (!occ || occ.owner !== piece.owner) {
      targets.push([nr, nc]);
    }
  };

  const addSlide = (dr: number, dc: number) => {
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      const occ = grid[nr][nc];
      if (!occ) {
        targets.push([nr, nc]);
      } else {
        if (occ.owner !== piece.owner) {
          targets.push([nr, nc]);
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  };

  const addGoldSteps = () => {
    addStep(dir, -1);
    addStep(dir, 0);
    addStep(dir, 1);
    addStep(0, -1);
    addStep(0, 1);
    addStep(-dir, 0);
  };

  if (piece.promoted) {
    if (piece.type === 'R') {
      // Dragon King (龍王)
      addSlide(-1, 0);
      addSlide(1, 0);
      addSlide(0, -1);
      addSlide(0, 1);
      addStep(-1, -1);
      addStep(-1, 1);
      addStep(1, -1);
      addStep(1, 1);
    } else if (piece.type === 'B') {
      // Dragon Horse (龍馬)
      addSlide(-1, -1);
      addSlide(-1, 1);
      addSlide(1, -1);
      addSlide(1, 1);
      addStep(-1, 0);
      addStep(1, 0);
      addStep(0, -1);
      addStep(0, 1);
    } else {
      // Promoted S, N, L, P all move like Gold
      addGoldSteps();
    }
    return targets;
  }

  switch (piece.type) {
    case 'K':
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr !== 0 || dc !== 0) addStep(dr, dc);
        }
      }
      break;
    case 'R':
      addSlide(-1, 0);
      addSlide(1, 0);
      addSlide(0, -1);
      addSlide(0, 1);
      break;
    case 'B':
      addSlide(-1, -1);
      addSlide(-1, 1);
      addSlide(1, -1);
      addSlide(1, 1);
      break;
    case 'G':
      addGoldSteps();
      break;
    case 'S':
      addStep(dir, -1);
      addStep(dir, 0);
      addStep(dir, 1);
      addStep(-dir, -1);
      addStep(-dir, 1);
      break;
    case 'N':
      addStep(dir * 2, -1);
      addStep(dir * 2, 1);
      break;
    case 'L':
      addSlide(dir, 0);
      break;
    case 'P':
      addStep(dir, 0);
      break;
  }

  return targets;
}

export function findKing(grid: (Piece | null)[][], side: Side): [number, number] | null {
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = grid[r][c];
      if (p && p.owner === side && p.type === 'K') {
        return [r, c];
      }
    }
  }
  return null;
}

/** Check if square (tr, tc) is attacked by any piece belonging to `attacker`. */
export function isSquareAttacked(grid: (Piece | null)[][], tr: number, tc: number, attacker: Side): boolean {
  // Reverse lookup from target square is much faster than scanning all 81 squares!
  // Direction FROM attacker TO target is `attDir`, so FROM target TO attacker is `-attDir`.
  const attDir = attacker === 'sente' ? -1 : 1;
  const backDir = -attDir; // step from target towards where attacker would be

  // 1. Check Knight attacks
  const kr = tr + backDir * 2;
  if (kr >= 0 && kr < 9) {
    for (const dc of [-1, 1]) {
      const kc = tc + dc;
      if (kc >= 0 && kc < 9) {
        const p = grid[kr][kc];
        if (p && p.owner === attacker && !p.promoted && p.type === 'N') return true;
      }
    }
  }

  // 2. Adjacent 8 squares (King, Gold, Silver, Pawn, promoted pieces)
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = tr + dr;
      const nc = tc + dc;
      if (!inBounds(nr, nc)) continue;
      const p = grid[nr][nc];
      if (!p || p.owner !== attacker) continue;

      // Movement vector from (nr, nc) to (tr, tc) is (-dr, -dc)
      const mr = -dr;
      const mc = -dc;
      const isOrtho = dr === 0 || dc === 0;
      const isDiag = !isOrtho;

      if (p.type === 'K') return true;
      if (p.promoted) {
        if (p.type === 'R' || p.type === 'B') return true; // Dragon King/Horse attack all 8 adjacent
        // Gold-like promoted pieces
        if (mr === attDir || (mr === 0 && Math.abs(mc) === 1) || (mr === -attDir && mc === 0)) {
          return true;
        }
      } else {
        if (p.type === 'G') {
          if (mr === attDir || (mr === 0 && Math.abs(mc) === 1) || (mr === -attDir && mc === 0)) {
            return true;
          }
        } else if (p.type === 'S') {
          if (isDiag || (mr === attDir && mc === 0)) return true;
        } else if (p.type === 'P') {
          if (mr === attDir && mc === 0) return true;
        }
      }
    }
  }

  // 3. Orthogonal rays (Rook, Dragon King, and Lance from backDir)
  const orthoDirs: [number, number][] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of orthoDirs) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (inBounds(nr, nc)) {
      const p = grid[nr][nc];
      if (p) {
        if (p.owner === attacker) {
          if (p.type === 'R') return true;
          if (!p.promoted && p.type === 'L' && dr === backDir && dc === 0) return true;
        }
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // 4. Diagonal rays (Bishop, Dragon Horse)
  const diagDirs: [number, number][] = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diagDirs) {
    let nr = tr + dr;
    let nc = tc + dc;
    while (inBounds(nr, nc)) {
      const p = grid[nr][nc];
      if (p) {
        if (p.owner === attacker && p.type === 'B') return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isInCheck(grid: (Piece | null)[][], side: Side): boolean {
  const king = findKing(grid, side);
  if (!king) return false;
  return isSquareAttacked(grid, king[0], king[1], opponent(side));
}

export function applyMove(state: BoardState, move: Move): BoardState {
  const next = cloneState(state);
  if (move.kind === 'move') {
    const piece = next.grid[move.fromR][move.fromC];
    if (!piece) return next;
    const target = next.grid[move.toR][move.toC];
    if (target && target.type !== 'K') {
      next.hands[piece.owner][target.type as HandPieceType] += 1;
    }
    next.grid[move.fromR][move.fromC] = null;
    next.grid[move.toR][move.toC] = {
      type: piece.type,
      owner: piece.owner,
      promoted: piece.promoted || move.promote,
    };
  } else {
    next.hands[move.owner][move.pieceType] -= 1;
    next.grid[move.toR][move.toC] = {
      type: move.pieceType,
      owner: move.owner,
      promoted: false,
    };
  }
  next.turn = opponent(state.turn);
  next.moveCount = state.moveCount + 1;
  next.lastMove = move;
  return next;
}

/** Check if column `c` already contains an unpromoted friendly Pawn (二歩 check). */
export function hasUnpromotedPawnOnFile(grid: (Piece | null)[][], c: number, side: Side): boolean {
  for (let r = 0; r < 9; r++) {
    const p = grid[r][c];
    if (p && p.owner === side && p.type === 'P' && !p.promoted) {
      return true;
    }
  }
  return false;
}

/** Generate all legal board moves for a specific piece at (r, c). */
export function getLegalMovesForSquare(state: BoardState, r: number, c: number): BoardMove[] {
  const piece = state.grid[r][c];
  if (!piece || piece.owner !== state.turn) return [];

  const legal: BoardMove[] = [];
  const targets = getPieceTargets(state.grid, r, c, piece);

  for (const [toR, toC] of targets) {
    const captured = state.grid[toR][toC] ?? undefined;
    const canProm =
      !piece.promoted &&
      canPromotePiece(piece.type) &&
      (isInPromotionZone(r, piece.owner) || isInPromotionZone(toR, piece.owner));
    const forcedProm = canProm && mustPromote(piece.type, toR, piece.owner);

    const variants: boolean[] = forcedProm ? [true] : canProm ? [false, true] : [false];

    // Check king safety once (promotion doesn't affect whether own king is left in check)
    const testMove: BoardMove = {
      kind: 'move',
      fromR: r,
      fromC: c,
      toR,
      toC,
      promote: variants[0],
      piece: { ...piece },
      captured: captured ? { ...captured } : undefined,
    };
    const nextState = applyMove(state, testMove);
    if (isInCheck(nextState.grid, piece.owner)) continue;

    for (const promote of variants) {
      legal.push({
        kind: 'move',
        fromR: r,
        fromC: c,
        toR,
        toC,
        promote,
        piece: { ...piece },
        captured: captured ? { ...captured } : undefined,
      });
    }
  }

  return legal;
}

/** Check if side has ANY legal response (used for checkmate & uchifuzume). */
export function hasAnyLegalMove(state: BoardState, skipUchifuzumeCheck = false): boolean {
  const side = state.turn;
  // 1. Board moves
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = state.grid[r][c];
      if (!p || p.owner !== side) continue;
      const targets = getPieceTargets(state.grid, r, c, p);
      for (const [toR, toC] of targets) {
        const move: BoardMove = {
          kind: 'move',
          fromR: r,
          fromC: c,
          toR,
          toC,
          promote: !p.promoted && canPromotePiece(p.type) && mustPromote(p.type, toR, side),
          piece: p,
        };
        const next = applyMove(state, move);
        if (!isInCheck(next.grid, side)) return true;
      }
    }
  }

  // 2. Drops
  for (const pt of HAND_ORDER) {
    if (state.hands[side][pt] <= 0) continue;
    for (let r = 0; r < 9; r++) {
      if (!canDropAt(pt, r, side)) continue;
      for (let c = 0; c < 9; c++) {
        if (state.grid[r][c] !== null) continue;
        if (pt === 'P' && hasUnpromotedPawnOnFile(state.grid, c, side)) continue;
        const drop: DropMove = { kind: 'drop', pieceType: pt, toR: r, toC: c, owner: side };
        const next = applyMove(state, drop);
        if (isInCheck(next.grid, side)) continue;
        if (!skipUchifuzumeCheck && pt === 'P' && isInCheck(next.grid, opponent(side))) {
          if (!hasAnyLegalMove(next, true)) continue; // Uchifuzume
        }
        return true;
      }
    }
  }

  return false;
}

/** Generate all legal drop moves for a specific hand piece type. */
export function getLegalDropsForPiece(state: BoardState, pieceType: HandPieceType): DropMove[] {
  const side = state.turn;
  if (state.hands[side][pieceType] <= 0) return [];

  const opp = opponent(side);
  const oppKing = findKing(state.grid, opp);
  const pawnCheckRow = oppKing ? oppKing[0] + (side === 'sente' ? 1 : -1) : -1;

  const drops: DropMove[] = [];
  for (let r = 0; r < 9; r++) {
    if (!canDropAt(pieceType, r, side)) continue;
    for (let c = 0; c < 9; c++) {
      if (state.grid[r][c] !== null) continue;
      if (pieceType === 'P' && hasUnpromotedPawnOnFile(state.grid, c, side)) continue;

      const drop: DropMove = { kind: 'drop', pieceType, toR: r, toC: c, owner: side };
      const next = applyMove(state, drop);
      if (isInCheck(next.grid, side)) continue;

      // Official Uchifuzume (打ち歩詰め) prohibition:
      // Only possible when dropping a Pawn directly in front of the opponent's King.
      if (pieceType === 'P' && oppKing && r === pawnCheckRow && c === oppKing[1]) {
        if (!hasAnyLegalMove(next, true)) {
          continue;
        }
      }

      drops.push(drop);
    }
  }
  return drops;
}

/** Generate ALL legal moves (board moves + drops) for state.turn. */
export function getAllLegalMoves(state: BoardState): Move[] {
  const moves: Move[] = [];
  const side = state.turn;

  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 9; c++) {
      const p = state.grid[r][c];
      if (p && p.owner === side) {
        const pieceMoves = getLegalMovesForSquare(state, r, c);
        for (let i = 0; i < pieceMoves.length; i++) {
          moves.push(pieceMoves[i]);
        }
      }
    }
  }

  for (const pt of HAND_ORDER) {
    if (state.hands[side][pt] > 0) {
      const drops = getLegalDropsForPiece(state, pt);
      for (let i = 0; i < drops.length; i++) {
        moves.push(drops[i]);
      }
    }
  }

  return moves;
}

export function isCheckmate(state: BoardState): boolean {
  return !hasAnyLegalMove(state);
}

/** Format a move in traditional Japanese Shogi Kifu notation (e.g., ▲７六歩, △２二角成, ▲５五角打). */
export function formatMoveNotation(move: Move, prevState: BoardState): string {
  const sideMark = prevState.turn === 'sente' ? '▲' : '△';
  const sameSquare =
    prevState.lastMove !== null &&
    prevState.lastMove.toR === move.toR &&
    prevState.lastMove.toC === move.toC;
  const destStr = sameSquare ? '同' : `${FILE_KANJI[move.toC]}${RANK_KANJI[move.toR]}`;

  if (move.kind === 'drop') {
    const name = PIECE_KANJI[move.pieceType].normal;
    return `${sideMark}${destStr}${name}打`;
  }

  const p = move.piece;
  const label = p.promoted
    ? PIECE_KANJI[p.type].promoted ?? PIECE_KANJI[p.type].normal
    : p.type === 'K' && p.owner === 'gote'
      ? '玉'
      : PIECE_KANJI[p.type].normal;
  const promStr = move.promote ? '成' : '';
  return `${sideMark}${destStr}${label}${promStr}`;
}
