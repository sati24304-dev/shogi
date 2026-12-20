import {
  AdviceMove,
  BoardState,
  GameMode,
  HandPieceType,
  Piece,
  Side,
} from './types';
import { HAND_ORDER, isInCheck, PIECE_KANJI } from './shogi/rules';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HandSlotLayout {
  pieceType: HandPieceType;
  rect: Rect;
  count: number;
}

export interface BoardLayout {
  width: number;
  height: number;
  boardFrame: Rect;
  boardInner: Rect;
  cellW: number;
  cellH: number;
  rightStand: Rect;
  leftStand: Rect;
  advicePanel: Rect;
  rightSlots: HandSlotLayout[];
  leftSlots: HandSlotLayout[];
  compact: boolean;
}

export interface MoveAnimation {
  piece: Piece;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  toR: number;
  toC: number;
  elapsed: number;
  duration: number;
}

export interface RenderState {
  boardState: BoardState;
  playerSide: Side;
  selectedSquare: { r: number; c: number } | null;
  selectedHand: { side: Side; pieceType: HandPieceType } | null;
  legalTargets: { r: number; c: number }[];
  adviceMoves: AdviceMove[];
  adviceActive: boolean;
  cursor: { r: number; c: number } | null;
  animation: MoveAnimation | null;
  time: number;
  isReplay: boolean;
  gameMode: GameMode;
}

const FILE_LABELS = ['９', '８', '７', '６', '５', '４', '３', '２', '１'];
const RANK_LABELS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const JP_FONT =
  '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "IPAPGothic", "WenQuanYi Zen Hei", serif';

export class ShogiRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tatamiImg: HTMLImageElement;
  private kayaImg: HTMLImageElement;
  private komadaiImg: HTMLImageElement;
  private layout: BoardLayout;
  private dpr = 1;
  private flipped = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable');
    this.ctx = ctx;

    this.tatamiImg = this.loadImage('assets/backgrounds/tatami_room.png');
    this.kayaImg = this.loadImage('assets/backgrounds/kaya_wood.png');
    this.komadaiImg = this.loadImage('assets/backgrounds/komadai_wood.png');

    this.layout = this.computeLayout(window.innerWidth, window.innerHeight);
  }

  private loadImage(src: string): HTMLImageElement {
    const img = new Image();
    img.src = src;
    return img;
  }

  public setFlipped(flipped: boolean): void {
    this.flipped = flipped;
  }

  public isFlipped(): boolean {
    return this.flipped;
  }

  private toDisplayRC(r: number, c: number): { dr: number; dc: number } {
    return this.flipped ? { dr: 8 - r, dc: 8 - c } : { dr: r, dc: c };
  }

  private fromDisplayRC(dr: number, dc: number): { r: number; c: number } {
    return this.flipped ? { r: 8 - dr, c: 8 - dc } : { r: dr, c: dc };
  }

  public resize(width: number, height: number): BoardLayout {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(height * this.dpr));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.layout = this.computeLayout(width, height);
    return this.layout;
  }

  public getLayout(): BoardLayout {
    return this.layout;
  }

  public getSquareCenter(r: number, c: number): { x: number; y: number } {
    const { boardInner, cellW, cellH } = this.layout;
    const { dr, dc } = this.toDisplayRC(r, c);
    return {
      x: boardInner.x + (dc + 0.5) * cellW,
      y: boardInner.y + (dr + 0.5) * cellH,
    };
  }

  public getHandSlotCenter(side: Side, pieceType: HandPieceType): { x: number; y: number } {
    const rightSide: Side = this.flipped ? 'gote' : 'sente';
    const isRight = side === rightSide;
    const slots = isRight ? this.layout.rightSlots : this.layout.leftSlots;
    const found = slots.find((s) => s.pieceType === pieceType);
    if (found) {
      return {
        x: found.rect.x + found.rect.w * 0.5,
        y: found.rect.y + found.rect.h * 0.5,
      };
    }
    const stand = isRight ? this.layout.rightStand : this.layout.leftStand;
    return { x: stand.x + stand.w * 0.5, y: stand.y + stand.h * 0.5 };
  }

  private computeLayout(width: number, height: number): BoardLayout {
    const compact = height < 480 || width < 640;
    const topSafe = compact ? 42 : 56;
    const bottomSafe = compact ? 50 : 68;
    const sideSafe = compact ? 10 : 18;

    const availW = Math.max(240, width - sideSafe * 2);
    const availH = Math.max(200, height - topSafe - bottomSafe);

    // Shogi cells are slightly taller than wide (~1 : 1.07)
    const boardAspect = 9 / (9 * 1.07);
    const leftRatio = compact ? 0.27 : 0.28;
    const rightRatio = compact ? 0.48 : 0.45;
    const gap = compact ? 10 : 16;

    const maxBoardH = availH;
    const maxBoardWByH = maxBoardH * boardAspect;
    const maxBoardWByW = (availW - gap * 2) / (1 + leftRatio + rightRatio);

    const frameW = Math.round(Math.max(180, Math.min(maxBoardWByH, maxBoardWByW)));
    const frameH = Math.round(frameW / boardAspect);

    // Use spare horizontal room on wide/short screens (like 844x390 landscape) for a readable right advice column
    const spareW = Math.max(0, availW - frameW - gap * 2);
    let leftStandW = Math.round(
      Math.max(
        compact ? 66 : 112,
        Math.min(compact ? 124 : 164, Math.max(frameW * leftRatio, spareW * 0.32)),
      ),
    );
    let rightColW = Math.round(
      Math.max(
        compact ? 132 : 196,
        Math.min(compact ? 228 : 268, Math.max(frameW * rightRatio, spareW * 0.56)),
      ),
    );

    if (leftStandW + rightColW > spareW && spareW > 0) {
      const scale = spareW / (leftStandW + rightColW);
      leftStandW = Math.max(52, Math.floor(leftStandW * scale));
      rightColW = Math.max(96, Math.floor(rightColW * scale));
    }

    const totalW = leftStandW + gap + frameW + gap + rightColW;
    const startX = Math.round(Math.max(sideSafe, (width - totalW) * 0.5));
    const boardY = Math.round(topSafe + (availH - frameH) * 0.5);

    const boardFrame: Rect = {
      x: startX + leftStandW + gap,
      y: boardY,
      w: frameW,
      h: frameH,
    };

    const padX = Math.max(11, frameW * 0.044);
    const padTop = Math.max(15, frameH * 0.05);
    const padBot = Math.max(11, frameH * 0.038);

    const boardInner: Rect = {
      x: boardFrame.x + padX,
      y: boardFrame.y + padTop,
      w: boardFrame.w - padX * 2,
      h: boardFrame.h - padTop - padBot,
    };

    const cellW = boardInner.w / 9;
    const cellH = boardInner.h / 9;

    // Right column splits vertically into: top Advice Panel + bottom Player Komadai
    const rightColX = boardFrame.x + boardFrame.w + gap;
    const rightGap = compact ? 8 : 12;
    const adviceH = Math.round(
      Math.max(compact ? 116 : 176, Math.min(compact ? 164 : 268, frameH * 0.47)),
    );
    const rightStandH = Math.max(compact ? 104 : 168, frameH - adviceH - rightGap);
    const finalAdviceH = Math.max(88, frameH - rightStandH - rightGap);

    const advicePanel: Rect = {
      x: rightColX,
      y: boardFrame.y,
      w: rightColW,
      h: finalAdviceH,
    };

    const rightStand: Rect = {
      x: rightColX,
      y: boardFrame.y + frameH - rightStandH,
      w: rightColW,
      h: rightStandH,
    };

    // Opponent komadai on the LEFT-HAND SIDE (top-aligned with board)
    const leftStandH = Math.round(
      Math.min(frameH * 0.65, Math.max(compact ? 136 : 220, frameH * 0.56)),
    );
    const leftStand: Rect = {
      x: startX,
      y: boardFrame.y,
      w: leftStandW,
      h: leftStandH,
    };

    return {
      width,
      height,
      boardFrame,
      boardInner,
      cellW,
      cellH,
      rightStand,
      leftStand,
      advicePanel,
      rightSlots: [],
      leftSlots: [],
      compact,
    };
  }

  private computeHandSlots(stand: Rect, hands: Record<HandPieceType, number>, headerH: number): HandSlotLayout[] {
    const owned = HAND_ORDER.filter((pt) => hands[pt] > 0);
    const innerPad = Math.max(6, stand.w * 0.06);
    const innerX = stand.x + innerPad;
    const innerY = stand.y + headerH + 4;
    const innerW = stand.w - innerPad * 2;
    const innerH = stand.h - headerH - innerPad - 4;

    const cols = stand.w >= 110 ? 2 : 1;
    const rows = Math.max(cols === 2 ? 4 : 7, Math.ceil(owned.length / cols));
    const slotW = innerW / cols;
    const slotH = innerH / rows;

    return owned.map((pt, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return {
        pieceType: pt,
        count: hands[pt],
        rect: {
          x: innerX + col * slotW,
          y: innerY + row * slotH,
          w: slotW,
          h: slotH,
        },
      };
    });
  }

  /** Hit test pointer coordinates (CSS px). */
  public hitTest(
    px: number,
    py: number,
  ): { kind: 'board'; r: number; c: number } | { kind: 'hand'; side: Side; pieceType: HandPieceType } | null {
    const { boardInner, cellW, cellH, rightSlots, leftSlots } = this.layout;
    if (
      px >= boardInner.x &&
      px < boardInner.x + boardInner.w &&
      py >= boardInner.y &&
      py < boardInner.y + boardInner.h
    ) {
      const dc = Math.floor((px - boardInner.x) / cellW);
      const dr = Math.floor((py - boardInner.y) / cellH);
      if (dr >= 0 && dr < 9 && dc >= 0 && dc < 9) {
        const { r, c } = this.fromDisplayRC(dr, dc);
        return { kind: 'board', r, c };
      }
    }

    const rightSide: Side = this.flipped ? 'gote' : 'sente';
    const leftSide: Side = this.flipped ? 'sente' : 'gote';

    for (const slot of rightSlots) {
      const { x, y, w, h } = slot.rect;
      if (px >= x && px <= x + w && py >= y && py <= y + h) {
        return { kind: 'hand', side: rightSide, pieceType: slot.pieceType };
      }
    }

    for (const slot of leftSlots) {
      const { x, y, w, h } = slot.rect;
      if (px >= x && px <= x + w && py >= y && py <= y + h) {
        return { kind: 'hand', side: leftSide, pieceType: slot.pieceType };
      }
    }

    return null;
  }

  public render(rs: RenderState): void {
    this.flipped = rs.playerSide === 'gote';
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const { width, height, boardFrame, boardInner, cellW, cellH, rightStand, leftStand, compact } =
      this.layout;

    const rightSide: Side = this.flipped ? 'gote' : 'sente';
    const leftSide: Side = this.flipped ? 'sente' : 'gote';

    // Update hand slot layouts for current counts
    const headerH = compact ? 22 : 28;
    this.layout.rightSlots = this.computeHandSlots(rightStand, rs.boardState.hands[rightSide], headerH);
    this.layout.leftSlots = this.computeHandSlots(leftStand, rs.boardState.hands[leftSide], headerH);

    // 1. Tatami parlor background (cover fit)
    this.drawTatamiBackdrop(ctx, width, height);

    // 2. Wooden Shogi board (kaya wood + bevel + grid + coordinates)
    this.drawShogiBoard(ctx, boardFrame, boardInner, cellW, cellH);

    // 3. Last move subtle warm highlight
    const lastMove = rs.boardState.lastMove;
    if (lastMove) {
      const toDisp = this.toDisplayRC(lastMove.toR, lastMove.toC);
      ctx.fillStyle = 'rgba(217, 155, 38, 0.28)';
      ctx.fillRect(
        boardInner.x + toDisp.dc * cellW + 1,
        boardInner.y + toDisp.dr * cellH + 1,
        cellW - 2,
        cellH - 2,
      );
      if (lastMove.kind === 'move') {
        const fromDisp = this.toDisplayRC(lastMove.fromR, lastMove.fromC);
        ctx.fillStyle = 'rgba(217, 155, 38, 0.16)';
        ctx.fillRect(
          boardInner.x + fromDisp.dc * cellW + 1,
          boardInner.y + fromDisp.dr * cellH + 1,
          cellW - 2,
          cellH - 2,
        );
      }
    }

    // 4. Selected square highlight
    if (rs.selectedSquare) {
      const selDisp = this.toDisplayRC(rs.selectedSquare.r, rs.selectedSquare.c);
      const sx = boardInner.x + selDisp.dc * cellW;
      const sy = boardInner.y + selDisp.dr * cellH;
      ctx.fillStyle = 'rgba(245, 180, 45, 0.36)';
      ctx.fillRect(sx + 1, sy + 1, cellW - 2, cellH - 2);
      ctx.strokeStyle = 'rgba(180, 95, 10, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(sx + 2, sy + 2, cellW - 4, cellH - 4);
    }

    // 5. Thin Red Layer (薄い赤いレイヤー) for legal moves / drops
    if (rs.legalTargets.length > 0) {
      for (const t of rs.legalTargets) {
        const tDisp = this.toDisplayRC(t.r, t.c);
        const tx = boardInner.x + tDisp.dc * cellW;
        const ty = boardInner.y + tDisp.dr * cellH;
        ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
        ctx.fillRect(tx + 1.5, ty + 1.5, cellW - 3, cellH - 3);
        ctx.strokeStyle = 'rgba(195, 24, 24, 0.58)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(tx + 2.5, ty + 2.5, cellW - 5, cellH - 5);
      }
    }

    // 6. King in check pulsing crimson aura
    if (isInCheck(rs.boardState.grid, rs.boardState.turn)) {
      this.drawCheckAura(ctx, rs.boardState, boardInner, cellW, cellH, rs.time);
    }

    // 7. Pieces on the 9x9 board
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const piece = rs.boardState.grid[r][c];
        if (!piece) continue;
        // Skip destination piece while its slide animation is playing
        if (rs.animation && rs.animation.toR === r && rs.animation.toC === c) continue;
        const disp = this.toDisplayRC(r, c);
        const cx = boardInner.x + (disp.dc + 0.5) * cellW;
        const cy = boardInner.y + (disp.dr + 0.5) * cellH;
        const isSelected = rs.selectedSquare?.r === r && rs.selectedSquare?.c === c;
        this.drawPiece(ctx, piece, cx, cy, cellW, cellH, isSelected ? 1.07 : 1.0);
      }
    }

    // 8. Blue Circle Advice Layer (青丸アドバイス)
    if (rs.adviceActive && rs.adviceMoves.length > 0) {
      this.drawAdviceOverlay(ctx, rs.adviceMoves, boardInner, cellW, cellH, rs.time);
    }

    // 9. Keyboard / Gamepad cursor
    if (rs.cursor) {
      const curDisp = this.toDisplayRC(rs.cursor.r, rs.cursor.c);
      const cx = boardInner.x + curDisp.dc * cellW;
      const cy = boardInner.y + curDisp.dr * cellH;
      ctx.strokeStyle = 'rgba(255, 248, 220, 0.92)';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(cx + 3, cy + 3, cellW - 6, cellH - 6);
    }

    // 10. Komadai (Piece Stands) — Player on Right, Opponent on Left
    const isStrategy = rs.gameMode === 'strategy';
    const rightSideName = rightSide === 'sente' ? '先手' : '後手';
    const leftSideName = leftSide === 'sente' ? '先手' : '後手';
    const rightTitle = isStrategy
      ? `持ち駒（${rightSideName}・自分）`
      : `持ち駒（${rightSideName}・あなた）`;
    const leftTitle = isStrategy
      ? `持ち駒（${leftSideName}・手動）`
      : `持ち駒（${leftSideName}・CPU）`;

    this.drawKomadai(
      ctx,
      rightStand,
      this.layout.rightSlots,
      rightSide,
      rightTitle,
      rs.selectedHand,
      rs.adviceActive ? rs.adviceMoves : [],
      headerH,
      rs.time,
      !rs.isReplay && rs.boardState.turn === rightSide,
      rs.playerSide,
    );
    this.drawKomadai(
      ctx,
      leftStand,
      this.layout.leftSlots,
      leftSide,
      leftTitle,
      rs.selectedHand,
      [],
      headerH,
      rs.time,
      !rs.isReplay && rs.boardState.turn === leftSide,
      rs.playerSide,
    );

    // 11. Active slide animation on top of everything
    if (rs.animation) {
      const a = rs.animation;
      const t = Math.min(1, a.elapsed / a.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      const x = a.fromX + (a.toX - a.fromX) * ease;
      const y = a.fromY + (a.toY - a.fromY) * ease;
      const lift = 1 + Math.sin(t * Math.PI) * 0.12;
      this.drawPiece(ctx, a.piece, x, y, cellW, cellH, lift);
    }

    ctx.restore();
  }

  private drawTatamiBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.fillStyle = '#1f1912';
    ctx.fillRect(0, 0, w, h);

    if (this.tatamiImg.complete && this.tatamiImg.naturalWidth > 0) {
      const iw = this.tatamiImg.naturalWidth;
      const ih = this.tatamiImg.naturalHeight;
      const scale = Math.max(w / iw, h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(this.tatamiImg, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
    }

    // Subtle warm lantern vignette so the central kaya board shines
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.04)');
    grad.addColorStop(1, 'rgba(12, 8, 4, 0.52)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  private drawShogiBoard(
    ctx: CanvasRenderingContext2D,
    frame: Rect,
    inner: Rect,
    cellW: number,
    cellH: number,
  ): void {
    // Drop shadow under board
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#c88e42';
    ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
    ctx.restore();

    // Kaya wood surface texture
    ctx.save();
    ctx.beginPath();
    ctx.rect(frame.x, frame.y, frame.w, frame.h);
    ctx.clip();
    if (this.kayaImg.complete && this.kayaImg.naturalWidth > 0) {
      ctx.drawImage(this.kayaImg, frame.x, frame.y, frame.w, frame.h);
    } else {
      const grad = ctx.createLinearGradient(frame.x, frame.y, frame.x + frame.w, frame.y + frame.h);
      grad.addColorStop(0, '#e2b267');
      grad.addColorStop(1, '#c99142');
      ctx.fillStyle = grad;
      ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
    }
    // Gentle bright warm wash to guarantee high ink contrast
    ctx.fillStyle = 'rgba(255, 232, 185, 0.14)';
    ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
    ctx.restore();

    // Wooden bevel border
    ctx.strokeStyle = '#5a3514';
    ctx.lineWidth = 3;
    ctx.strokeRect(frame.x + 1.5, frame.y + 1.5, frame.w - 3, frame.h - 3);
    ctx.strokeStyle = 'rgba(255, 235, 190, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(frame.x + 3.5, frame.y + 3.5, frame.w - 7, frame.h - 7);

    // 9x9 crisp ink grid lines
    ctx.strokeStyle = '#24180c';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (let i = 0; i <= 9; i++) {
      const x = Math.round(inner.x + i * cellW) + 0.5;
      ctx.moveTo(x, inner.y);
      ctx.lineTo(x, inner.y + inner.h);
      const y = Math.round(inner.y + i * cellH) + 0.5;
      ctx.moveTo(inner.x, y);
      ctx.lineTo(inner.x + inner.w, y);
    }
    ctx.stroke();

    // Outer grid border slightly thicker
    ctx.lineWidth = 2;
    ctx.strokeRect(inner.x, inner.y, inner.w, inner.h);

    // 4 Star points (星 - hoshi) at intersections (3,3), (3,6), (6,3), (6,6)
    ctx.fillStyle = '#24180c';
    const dotR = Math.max(2.4, cellW * 0.055);
    for (const r of [3, 6]) {
      for (const c of [3, 6]) {
        ctx.beginPath();
        ctx.arc(inner.x + c * cellW, inner.y + r * cellH, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Traditional coordinates (adapted to board flip)
    const coordSize = Math.max(9, Math.min(13, cellW * 0.22));
    ctx.font = `700 ${coordSize}px ${JP_FONT}`;
    ctx.fillStyle = '#3b2410';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const topLabelY = frame.y + (inner.y - frame.y) * 0.54;
    for (let dc = 0; dc < 9; dc++) {
      const logicalC = this.flipped ? 8 - dc : dc;
      ctx.fillText(FILE_LABELS[logicalC], inner.x + (dc + 0.5) * cellW, topLabelY);
    }

    const rightLabelX = inner.x + inner.w + (frame.x + frame.w - (inner.x + inner.w)) * 0.52;
    for (let dr = 0; dr < 9; dr++) {
      const logicalR = this.flipped ? 8 - dr : dr;
      ctx.fillText(RANK_LABELS[logicalR], rightLabelX, inner.y + (dr + 0.5) * cellH);
    }
  }

  private drawCheckAura(
    ctx: CanvasRenderingContext2D,
    state: BoardState,
    inner: Rect,
    cellW: number,
    cellH: number,
    time: number,
  ): void {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.grid[r][c];
        if (p && p.owner === state.turn && p.type === 'K') {
          const disp = this.toDisplayRC(r, c);
          const pulse = 0.5 + 0.5 * Math.sin(time * 7);
          const cx = inner.x + (disp.dc + 0.5) * cellW;
          const cy = inner.y + (disp.dr + 0.5) * cellH;
          const grad = ctx.createRadialGradient(cx, cy, cellW * 0.1, cx, cy, cellW * 0.65);
          grad.addColorStop(0, `rgba(220, 20, 20, ${0.42 + pulse * 0.22})`);
          grad.addColorStop(1, 'rgba(220, 20, 20, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(inner.x + disp.dc * cellW, inner.y + disp.dr * cellH, cellW, cellH);
          return;
        }
      }
    }
  }

  private drawAdviceOverlay(
    ctx: CanvasRenderingContext2D,
    adviceMoves: AdviceMove[],
    inner: Rect,
    cellW: number,
    cellH: number,
    time: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);

    for (const adv of adviceMoves) {
      const m = adv.move;
      const toDisp = this.toDisplayRC(m.toR, m.toC);
      const tx = inner.x + (toDisp.dc + 0.5) * cellW;
      const ty = inner.y + (toDisp.dr + 0.5) * cellH;
      const isPrimary = adv.rank === 1;
      const radius = Math.min(cellW, cellH) * (isPrimary ? 0.42 : 0.35) + pulse * 1.6;

      // Subtle connecting line from source square for board moves
      if (m.kind === 'move') {
        const fromDisp = this.toDisplayRC(m.fromR, m.fromC);
        const fx = inner.x + (fromDisp.dc + 0.5) * cellW;
        const fy = inner.y + (fromDisp.dr + 0.5) * cellH;
        ctx.save();
        ctx.strokeStyle = isPrimary ? 'rgba(26, 115, 232, 0.72)' : 'rgba(59, 130, 246, 0.45)';
        ctx.lineWidth = isPrimary ? 2.6 : 1.8;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(tx, ty);
        ctx.stroke();

        // Small blue ring around source piece
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(fx, fy, Math.min(cellW, cellH) * 0.22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Blue Circle (青丸) on destination square
      ctx.save();
      ctx.beginPath();
      ctx.arc(tx, ty, radius, 0, Math.PI * 2);
      ctx.fillStyle = isPrimary
        ? `rgba(26, 115, 232, ${0.22 + pulse * 0.1})`
        : 'rgba(59, 130, 246, 0.16)';
      ctx.fill();
      ctx.lineWidth = isPrimary ? 3.2 : 2.2;
      ctx.strokeStyle = isPrimary ? '#1565d8' : '#3b82f6';
      ctx.stroke();

      // Inner bright crisp ring for #1 recommended move
      if (isPrimary) {
        ctx.beginPath();
        ctx.arc(tx, ty, radius - 3, 0, Math.PI * 2);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(191, 219, 254, 0.85)';
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPiece(
    ctx: CanvasRenderingContext2D,
    piece: Piece,
    cx: number,
    cy: number,
    cellW: number,
    cellH: number,
    scale = 1.0,
  ): void {
    // Traditional graduated piece sizing
    const sizeFactor =
      piece.type === 'K'
        ? 0.92
        : piece.type === 'R' || piece.type === 'B'
          ? 0.9
          : piece.type === 'P'
            ? 0.8
            : 0.85;

    const pw = cellW * sizeFactor * scale;
    const ph = cellH * sizeFactor * scale;

    ctx.save();
    ctx.translate(cx, cy);
    const shouldRotate = this.flipped ? piece.owner === 'sente' : piece.owner === 'gote';
    if (shouldRotate) {
      ctx.rotate(Math.PI);
    }

    // Authentic 5-sided Shogi koma pentagon
    const topY = -ph * 0.48;
    const shoulderY = -ph * 0.27;
    const botY = ph * 0.47;
    const shoulderX = pw * 0.35;
    const baseX = pw * 0.45;

    const traceKoma = (offsetY = 0) => {
      ctx.beginPath();
      ctx.moveTo(0, topY + offsetY);
      ctx.lineTo(shoulderX, shoulderY + offsetY);
      ctx.lineTo(baseX, botY + offsetY);
      ctx.lineTo(-baseX, botY + offsetY);
      ctx.lineTo(-shoulderX, shoulderY + offsetY);
      ctx.closePath();
    };

    // Soft drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(15, 8, 2, 0.45)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = 1.5;
    ctx.shadowOffsetY = 2.5;
    traceKoma();
    ctx.fillStyle = '#c49656';
    ctx.fill();
    ctx.restore();

    // 3D wooden thickness bevel at bottom
    traceKoma(2);
    ctx.fillStyle = '#9a6d36';
    ctx.fill();

    // Main boxwood face gradient
    traceKoma();
    const grad = ctx.createLinearGradient(0, topY, 0, botY);
    grad.addColorStop(0, '#fae6bc');
    grad.addColorStop(0.55, '#efd094');
    grad.addColorStop(1, '#d9b06a');
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle wood outline & inner highlight
    ctx.strokeStyle = '#6f481d';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Kanji character
    const entry = PIECE_KANJI[piece.type];
    const kanji = piece.promoted
      ? entry.promoted ?? entry.normal
      : piece.owner === 'gote' && entry.goteNormal
        ? entry.goteNormal
        : entry.normal;

    const fontSize = Math.round(ph * 0.56);
    ctx.font = `700 ${fontSize}px ${JP_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = piece.promoted ? '#b91c1c' : '#1b120b';
    ctx.fillText(kanji, 0, ph * 0.06);

    ctx.restore();
  }

  private drawKomadai(
    ctx: CanvasRenderingContext2D,
    stand: Rect,
    slots: HandSlotLayout[],
    side: Side,
    title: string,
    selectedHand: { side: Side; pieceType: HandPieceType } | null,
    adviceMoves: AdviceMove[],
    headerH: number,
    time: number,
    isActiveTurn = false,
    advisedSide: Side = 'sente',
  ): void {
    // Wooden stand shadow + keyaki texture
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    ctx.fillStyle = '#4a2c16';
    ctx.fillRect(stand.x, stand.y, stand.w, stand.h);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(stand.x, stand.y, stand.w, stand.h);
    ctx.clip();
    if (this.komadaiImg.complete && this.komadaiImg.naturalWidth > 0) {
      ctx.drawImage(this.komadaiImg, stand.x, stand.y, stand.w, stand.h);
    } else {
      ctx.fillStyle = '#5b371c';
      ctx.fillRect(stand.x, stand.y, stand.w, stand.h);
    }
    ctx.restore();

    // Trim border (warm gold glow when active side)
    ctx.strokeStyle = isActiveTurn ? '#f4d28b' : '#2d180a';
    ctx.lineWidth = isActiveTurn ? 2.6 : 2.2;
    ctx.strokeRect(stand.x + 1, stand.y + 1, stand.w - 2, stand.h - 2);
    ctx.strokeStyle = isActiveTurn ? 'rgba(244, 210, 139, 0.55)' : 'rgba(240, 200, 140, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(stand.x + 3.5, stand.y + 3.5, stand.w - 7, stand.h - 7);

    // Header strip
    ctx.fillStyle = isActiveTurn ? 'rgba(42, 26, 10, 0.72)' : 'rgba(20, 11, 5, 0.55)';
    ctx.fillRect(stand.x + 2, stand.y + 2, stand.w - 4, headerH);
    const titleSize = Math.max(9.5, Math.min(12.5, stand.w * 0.085));
    ctx.font = `700 ${titleSize}px ${JP_FONT}`;
    ctx.fillStyle = isActiveTurn ? '#ffe6a8' : '#f3dfc0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, stand.x + stand.w * 0.5, stand.y + 2 + headerH * 0.5, stand.w - 8);

    if (slots.length === 0) {
      ctx.font = `400 ${Math.max(10, titleSize - 1)}px ${JP_FONT}`;
      ctx.fillStyle = 'rgba(243, 223, 192, 0.42)';
      ctx.fillText('なし', stand.x + stand.w * 0.5, stand.y + headerH + (stand.h - headerH) * 0.5);
      return;
    }

    const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);

    for (const slot of slots) {
      const { x, y, w, h } = slot.rect;
      const isSelected =
        selectedHand !== null &&
        selectedHand.side === side &&
        selectedHand.pieceType === slot.pieceType;
      const isAdvisedDrop =
        side === advisedSide &&
        adviceMoves.some(
          (a) => a.move.kind === 'drop' && a.move.pieceType === slot.pieceType,
        );

      if (isSelected) {
        ctx.fillStyle = 'rgba(245, 180, 45, 0.35)';
        ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
        ctx.strokeStyle = '#f5b42d';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
      }

      if (isAdvisedDrop) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.44 + pulse * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(26, 115, 232, 0.25)';
        ctx.fill();
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      const pieceDim = Math.min(w * 0.88, h * 0.88, this.layout.cellW * 1.05);
      this.drawPiece(
        ctx,
        { type: slot.pieceType, owner: side, promoted: false },
        x + w * 0.5,
        y + h * 0.5,
        pieceDim,
        pieceDim * 1.06,
        isSelected ? 1.08 : 1.0,
      );

      if (slot.count > 1) {
        const badgeR = Math.max(8, pieceDim * 0.2);
        const bx = x + w - badgeR - 3;
        const by = y + h - badgeR - 3;
        ctx.beginPath();
        ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#8b1e1e';
        ctx.fill();
        ctx.strokeStyle = '#f6e4c1';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.font = `700 ${Math.round(badgeR * 1.25)}px sans-serif`;
        ctx.fillStyle = '#fff8ec';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(slot.count), bx, by + 0.5);
      }
    }
  }
}
