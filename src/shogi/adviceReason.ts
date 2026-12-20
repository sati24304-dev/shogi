import { BoardState, Move } from '../types';
import {
  applyMove,
  findKing,
  isCheckmate,
  isInCheck,
  isSquareAttacked,
  opponent,
  PIECE_FULL_NAME,
} from './rules';

const PIECE_VALUE_SIMPLE: Record<string, number> = {
  K: 15000,
  R: 1000,
  B: 860,
  G: 580,
  S: 510,
  N: 360,
  L: 330,
  P: 100,
};

function getPieceLabel(type: keyof typeof PIECE_FULL_NAME, promoted: boolean): string {
  const entry = PIECE_FULL_NAME[type];
  return promoted && entry.promoted ? entry.promoted : entry.normal;
}

/**
 * Generate a clear, concise Japanese explanation of why a recommended move is strong.
 */
export function explainRecommendedMove(
  state: BoardState,
  move: Move,
  score: number,
  isMate = false,
): string {
  const side = state.turn;
  const opp = opponent(side);
  const next = applyMove(state, move);
  const wasInCheck = isInCheck(state.grid, side);
  const givesCheck = isInCheck(next.grid, opp);

  // 1. Immediate checkmate or forced mate line
  if (givesCheck && isCheckmate(next)) {
    return 'この一手で相手玉を詰みに追い込めます';
  }
  if (isMate || score >= 90000) {
    return '詰み筋に入る決め手です。確実に仕留めましょう';
  }

  // 2. Escaping check
  if (wasInCheck) {
    if (move.kind === 'move' && move.captured) {
      const capName = getPieceLabel(move.captured.type, move.captured.promoted);
      return `王手してきた${capName}を取り、ピンチを切り抜けます`;
    }
    if (move.kind === 'move' && move.piece.type === 'K') {
      return '玉を安全な位置へ逃がして王手を回避します';
    }
    if (move.kind === 'drop') {
      const pName = getPieceLabel(move.pieceType, false);
      return `${pName}を合駒して王手を防ぎます`;
    }
    return '王手を防ぎつつ受けの形を整えます';
  }

  // 3. Gives check
  if (givesCheck) {
    if (move.kind === 'move' && move.captured) {
      const capName = getPieceLabel(move.captured.type, move.captured.promoted);
      return `${capName}を取りながら王手をかけ、主導権を握ります`;
    }
    if (move.kind === 'move' && move.promote) {
      const promName = getPieceLabel(move.piece.type, true);
      return `${promName}に成って王手をかけ、相手玉に迫ります`;
    }
    if (move.kind === 'drop') {
      const pName = getPieceLabel(move.pieceType, false);
      return `${pName}を打って王手をかけ、相手の受けを強制します`;
    }
    return '王手をかけて主導権を握り、相手玉を追い詰めます';
  }

  const enemyKing = findKing(next.grid, opp);
  const ownKing = findKing(next.grid, side);

  // 4. Captures and promotions
  if (move.kind === 'move') {
    const pName = getPieceLabel(move.piece.type, move.piece.promoted);
    const promName = getPieceLabel(move.piece.type, true);

    if (move.captured && move.promote) {
      const capName = getPieceLabel(move.captured.type, move.captured.promoted);
      return `${capName}を取りつつ${promName}に成り、攻めを強化します`;
    }

    if (move.captured) {
      const capName = getPieceLabel(move.captured.type, move.captured.promoted);
      if (move.captured.type === 'R' || move.captured.type === 'B' || move.captured.promoted) {
        return `相手の強力な${capName}を取って大きく駒得します`;
      }
      if (move.captured.type === 'G' || move.captured.type === 'S') {
        return `相手の${capName}を取って戦力差を広げます`;
      }
      return `相手の${capName}を取って駒得と主導権を狙います`;
    }

    if (move.promote) {
      if (move.piece.type === 'R' || move.piece.type === 'B') {
        return `${pName}を${promName}に成って攻めの威力を高めます`;
      }
      if (move.piece.type === 'P') {
        return '歩を「と金」に成って敵陣への拠点を作ります';
      }
      return `${pName}を成って戦力を強化し、敵陣を圧迫します`;
    }

    // 5. Saving an attacked piece
    const movedVal = PIECE_VALUE_SIMPLE[move.piece.type] ?? 100;
    if (
      movedVal >= 360 &&
      move.piece.type !== 'K' &&
      isSquareAttacked(state.grid, move.fromR, move.fromC, opp) &&
      !isSquareAttacked(next.grid, move.toR, move.toC, opp)
    ) {
      return `狙われていた${pName}を安全な位置へ逃がします`;
    }

    // 6. Opening / Classic Shogi motifs
    if (move.piece.type === 'P' && !move.piece.promoted) {
      // Bishop diagonal opening: Sente 7六歩 (6,2)->(5,2), Gote 3四歩 (2,6)->(3,6)
      if (
        (side === 'sente' && move.fromR === 6 && move.fromC === 2 && move.toR === 5) ||
        (side === 'gote' && move.fromR === 2 && move.fromC === 6 && move.toR === 3)
      ) {
        return '角道を開けて攻めと守りの幅を広げます';
      }
      // Rook pawn advance: Sente 2六歩/2五歩, Gote 8四歩/8五歩
      if (
        (side === 'sente' && move.fromC === 7 && (move.toR === 5 || move.toR === 4)) ||
        (side === 'gote' && move.fromC === 1 && (move.toR === 3 || move.toR === 4))
      ) {
        return '飛車先の歩を伸ばして攻めの形を作ります';
      }
      // Closing bishop diagonal: Sente 6六歩, Gote 4四歩
      if (
        (side === 'sente' && move.fromR === 6 && move.fromC === 3 && move.toR === 5) ||
        (side === 'gote' && move.fromR === 2 && move.fromC === 5 && move.toR === 3)
      ) {
        return '角道を止めて陣形を整え、落ち着いた展開にします';
      }
    }

    // Rook swinging (振り飛車)
    if (
      move.piece.type === 'R' &&
      !move.piece.promoted &&
      move.fromR === move.toR &&
      ((side === 'sente' && move.fromR === 7) || (side === 'gote' && move.fromR === 1))
    ) {
      return '飛車を振って狙いの筋から攻める構えを作ります';
    }

    // King castling / moving to safety
    if (move.piece.type === 'K') {
      const fromDistCenter = Math.abs(move.fromC - 4);
      const toDistCenter = Math.abs(move.toC - 4);
      if (toDistCenter > fromDistCenter) {
        return '玉を囲い寄せて安全な位置へ移します';
      }
      return '玉を安全な位置へ動かして守りを整えます';
    }

    // Gold / Silver strengthening king defense
    if ((move.piece.type === 'G' || move.piece.type === 'S') && ownKing) {
      const distBefore = Math.max(Math.abs(move.fromR - ownKing[0]), Math.abs(move.fromC - ownKing[1]));
      const distAfter = Math.max(Math.abs(move.toR - ownKing[0]), Math.abs(move.toC - ownKing[1]));
      if (distAfter <= 2 && distAfter <= distBefore) {
        return `自玉の近くへ${pName}を寄せて守りを固めます`;
      }
    }

    // Advancing toward enemy king
    if (enemyKing) {
      const distBefore = Math.abs(move.fromR - enemyKing[0]) + Math.abs(move.fromC - enemyKing[1]);
      const distAfter = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
      if (distAfter <= 3 && distAfter < distBefore) {
        return `相手玉の方面へ${pName}を進め、攻めの圧力を高めます`;
      }
    }

    if (score >= 450) {
      return `優勢を広げる${pName}の好手です`;
    }
    return `${pName}を活用して陣形を整え、次の攻めに備えます`;
  }

  // 7. Drop move reasoning
  const dropName = getPieceLabel(move.pieceType, false);
  if (enemyKing) {
    const dist = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
    if (dist <= 2) {
      return `相手玉の近くに${dropName}を打ち込み、厳しく攻め立てます`;
    }
  }
  if (ownKing) {
    const dist = Math.max(Math.abs(move.toR - ownKing[0]), Math.abs(move.toC - ownKing[1]));
    if (dist <= 2) {
      return `自玉の近くに${dropName}を打って守りを固めます`;
    }
  }
  return `持ち駒の${dropName}を要所に打ち込み、局面を優位に進めます`;
}
