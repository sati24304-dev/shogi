import { SoundManager } from './audio';
import { loadSaveData, persistSaveData } from './platform';
import { MoveAnimation, ShogiRenderer } from './renderer';
import { chooseCpuMove, computeAdviceMoves } from './shogi/ai';
import { DeepSearchSession, formatEvalLabel } from './shogi/deepAi';
import {
  applyMove,
  createInitialState,
  formatMoveNotation,
  getLegalDropsForPiece,
  getLegalMovesForSquare,
  isCheckmate,
  isInCheck,
  opponent,
  PIECE_FULL_NAME,
  PIECE_KANJI,
} from './shogi/rules';
import {
  AdviceMove,
  BoardMove,
  BoardState,
  Difficulty,
  GameHandle,
  GameHandleState,
  GameMode,
  HandPieceType,
  HistoryEntry,
  Move,
  SaveData,
  ScreenMode,
  Side,
} from './types';

const DIFF_LABELS: Record<Difficulty, string> = {
  easy: 'イージー',
  normal: 'ノーマル',
  hard: 'ハード',
};

function sideLabel(side: Side): string {
  return side === 'sente' ? '先手' : '後手';
}

class ShogiGame {
  private renderer: ShogiRenderer;
  private sound = new SoundManager();
  private saveData: SaveData = {
    wins: { easy: 0, normal: 0, hard: 0 },
    losses: { easy: 0, normal: 0, hard: 0 },
    muted: false,
    difficulty: 'normal',
    playerSide: 'sente',
    autoMove: false,
  };

  private screen: ScreenMode = 'title';
  private gameMode: GameMode = 'cpu';
  private difficulty: Difficulty = 'normal';
  private playerSide: Side = 'sente';
  private history: HistoryEntry[] = [];
  private historyIndex = 0;

  private selectedSquare: { r: number; c: number } | null = null;
  private selectedHand: { side: Side; pieceType: HandPieceType } | null = null;
  private legalMovesForSelection: Move[] = [];
  private pendingPromotionMoves: { promote: BoardMove; unpromote: BoardMove } | null = null;

  private adviceActive = false;
  private adviceMoves: AdviceMove[] = [];

  // Strategy Mode (攻略モード) deep-search & auto-move state
  private autoMove = false;
  private deepSearch: DeepSearchSession | null = null;
  private deepSearching = false;
  private searchDepth = 0;
  private searchNodes = 0;
  private evalScore = 0;
  private isMateEval = false;
  private shouldAutoExecute = false;

  private winner: Side | null = null;
  private resultReason = '';
  private cpuThinking = false;
  private cpuDelayRemaining = 0;

  // Replay / Auto-play state
  private replayAutoPlaying = false;
  private replayTimer = 0;
  private replaySpeed = 1; // 1x = 0.85s per move, 2x = 0.42s per move

  // Animation & loop state
  private animation: MoveAnimation | null = null;
  private elapsedTime = 0;
  private paused = false;
  private lastFrameMs = 0;
  private cursor: { r: number; c: number } | null = null;
  private lastGamepadPoll = 0;

  // DOM references
  private canvas: HTMLCanvasElement;
  private titleOverlay: HTMLElement;
  private topHud: HTMLElement;
  private playBar: HTMLElement;
  private replayBar: HTMLElement;
  private advicePanel: HTMLElement;
  private advicePanelTitle: HTMLElement;
  private advicePanelStatus: HTMLElement;
  private adviceContent: HTMLElement;
  private adviceMoveText: HTMLElement;
  private adviceEvalText: HTMLElement;
  private adviceReasonText: HTMLElement;
  private adviceAltText: HTMLElement;
  private adviceEmpty: HTMLElement;
  private adviceEmptyText: HTMLElement;
  private btnAdvicePanelToggle: HTMLButtonElement;
  private turnPill: HTMLElement;
  private moveCountText: HTMLElement;
  private lastKifuText: HTMLElement;
  private checkPill: HTMLElement;
  private diffPill: HTMLElement;
  private recordLine: HTMLElement;
  private btnMute: HTMLButtonElement;
  private btnUndo: HTMLButtonElement;
  private btnRedo: HTMLButtonElement;
  private btnAdvice: HTMLButtonElement;
  private btnAutoMove: HTMLButtonElement;
  private btnModeStrategy: HTMLButtonElement;
  private promoteModal: HTMLElement;
  private promoteDesc: HTMLElement;
  private promoteYesKanji: HTMLElement;
  private promoteNoKanji: HTMLElement;
  private resultModal: HTMLElement;
  private resultTitle: HTMLElement;
  private resultDesc: HTMLElement;
  private replaySlider: HTMLInputElement;
  private replayStatus: HTMLElement;
  private btnReplayAuto: HTMLButtonElement;
  private btnReplaySpeed: HTMLButtonElement;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.titleOverlay = document.getElementById('title-overlay')!;
    this.topHud = document.getElementById('top-hud')!;
    this.playBar = document.getElementById('play-bar')!;
    this.replayBar = document.getElementById('replay-bar')!;
    this.advicePanel = document.getElementById('advice-panel')!;
    this.advicePanelTitle = document.getElementById('advice-panel-title')!;
    this.advicePanelStatus = document.getElementById('advice-panel-status')!;
    this.adviceContent = document.getElementById('advice-content')!;
    this.adviceMoveText = document.getElementById('advice-move-text')!;
    this.adviceEvalText = document.getElementById('advice-eval-text')!;
    this.adviceReasonText = document.getElementById('advice-reason-text')!;
    this.adviceAltText = document.getElementById('advice-alt-text')!;
    this.adviceEmpty = document.getElementById('advice-empty')!;
    this.adviceEmptyText = document.getElementById('advice-empty-text')!;
    this.btnAdvicePanelToggle = document.getElementById('btn-advice-panel-toggle') as HTMLButtonElement;
    this.turnPill = document.getElementById('turn-pill')!;
    this.moveCountText = document.getElementById('move-count-text')!;
    this.lastKifuText = document.getElementById('last-kifu-text')!;
    this.checkPill = document.getElementById('check-pill')!;
    this.diffPill = document.getElementById('diff-pill')!;
    this.recordLine = document.getElementById('record-line')!;
    this.btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
    this.btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
    this.btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
    this.btnAdvice = document.getElementById('btn-advice') as HTMLButtonElement;
    this.btnAutoMove = document.getElementById('btn-auto-move') as HTMLButtonElement;
    this.btnModeStrategy = document.getElementById('btn-mode-strategy') as HTMLButtonElement;
    this.promoteModal = document.getElementById('promote-modal')!;
    this.promoteDesc = document.getElementById('promote-desc')!;
    this.promoteYesKanji = document.getElementById('promote-yes-kanji')!;
    this.promoteNoKanji = document.getElementById('promote-no-kanji')!;
    this.resultModal = document.getElementById('result-modal')!;
    this.resultTitle = document.getElementById('result-title')!;
    this.resultDesc = document.getElementById('result-desc')!;
    this.replaySlider = document.getElementById('replay-slider') as HTMLInputElement;
    this.replayStatus = document.getElementById('replay-status')!;
    this.btnReplayAuto = document.getElementById('btn-replay-auto') as HTMLButtonElement;
    this.btnReplaySpeed = document.getElementById('btn-replay-speed') as HTMLButtonElement;

    this.renderer = new ShogiRenderer(this.canvas);
    this.resetBoardHistory();

    this.bindEvents();
    this.handleResize();
    this.updateSelectionButtons();
    this.syncUI();
    this.registerWindowHandle();

    // Hydrate saved record & preferences asynchronously without blocking startup
    loadSaveData().then((data) => {
      this.saveData = data;
      this.difficulty = data.difficulty;
      this.playerSide = data.playerSide === 'gote' ? 'gote' : 'sente';
      this.autoMove = Boolean(data.autoMove);
      this.sound.setMuted(data.muted);
      this.renderer.setFlipped(this.playerSide === 'gote');
      this.updateSelectionButtons();
      this.syncUI();
    });

    this.lastFrameMs = performance.now();
    requestAnimationFrame(this.loop);
  }

  private get currentState(): BoardState {
    return this.history[this.historyIndex].state;
  }

  private get cpuSide(): Side {
    return opponent(this.playerSide);
  }

  private get minUndoIndex(): number {
    // In CPU mode when playing as Gote, move 0 is CPU's opening turn, so move 1 is player's earliest turn
    return this.gameMode === 'cpu' && this.playerSide === 'gote' ? 1 : 0;
  }

  private cancelDeepSearch(): void {
    if (this.deepSearch) {
      this.deepSearch.cancel();
      this.deepSearch = null;
    }
    this.deepSearching = false;
    this.shouldAutoExecute = false;
  }

  private startDeepSearch(allowAutoExecute: boolean): void {
    this.cancelDeepSearch();
    if (
      this.screen !== 'playing' ||
      this.gameMode !== 'strategy' ||
      this.currentState.turn !== this.playerSide
    ) {
      return;
    }
    this.adviceMoves = [];
    this.searchDepth = 0;
    this.searchNodes = 0;
    this.evalScore = 0;
    this.isMateEval = false;
    this.shouldAutoExecute = allowAutoExecute && this.autoMove;

    this.deepSearch = new DeepSearchSession(this.currentState, this.playerSide, {
      maxDepth: 7,
      maxNodes: 320000,
      maxTimeMs: 3200,
      maxAdviceCount: 3,
    });
    this.deepSearching = !this.deepSearch.isDone();

    if (this.deepSearch.isDone()) {
      const prog = this.deepSearch.stepChunk(1, 1);
      this.applyDeepSearchProgress(prog);
    }
  }

  private applyDeepSearchProgress(prog: {
    done: boolean;
    depth: number;
    nodes: number;
    bestMove: Move | null;
    adviceMoves: AdviceMove[];
    bestScore: number;
    isMate: boolean;
  }): void {
    this.searchDepth = prog.depth;
    this.searchNodes = prog.nodes;
    this.evalScore = prog.bestScore;
    this.isMateEval = prog.isMate;
    if (prog.adviceMoves.length > 0) {
      this.adviceMoves = prog.adviceMoves;
    }

    if (prog.done) {
      this.deepSearching = false;
      const shouldAuto = this.shouldAutoExecute && this.autoMove;
      this.shouldAutoExecute = false;
      this.deepSearch = null;
      this.syncUI();

      if (
        shouldAuto &&
        this.screen === 'playing' &&
        this.currentState.turn === this.playerSide &&
        prog.bestMove
      ) {
        this.commitMove(prog.bestMove, true);
      }
    } else {
      this.syncUI();
    }
  }

  private isHumanControlledTurn(): boolean {
    if (this.gameMode === 'strategy') return true;
    return this.currentState.turn === this.playerSide;
  }

  private resetBoardHistory(): void {
    const initial = createInitialState();
    this.history = [{ state: initial, move: null, notation: '開始局面' }];
    this.historyIndex = 0;
    this.clearSelection();
    this.cancelDeepSearch();
    this.adviceMoves = [];
    this.searchDepth = 0;
    this.searchNodes = 0;
    this.evalScore = 0;
    this.isMateEval = false;
    this.pendingPromotionMoves = null;
    this.winner = null;
    this.resultReason = '';
    this.cpuThinking = false;
    this.cpuDelayRemaining = 0;
    this.replayAutoPlaying = false;
    this.replayTimer = 0;
    this.animation = null;
  }

  private clearSelection(): void {
    this.selectedSquare = null;
    this.selectedHand = null;
    this.legalMovesForSelection = [];
  }

  private syncAdvicePanelRect(): void {
    const rect = this.renderer.getLayout().advicePanel;
    this.advicePanel.style.left = `${rect.x}px`;
    this.advicePanel.style.top = `${rect.y}px`;
    this.advicePanel.style.width = `${rect.w}px`;
    this.advicePanel.style.height = `${rect.h}px`;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);

    // Unlock audio on first user interaction
    const unlockOnce = () => {
      this.sound.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    // Canvas board & komadai pointer interaction
    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.unlock();
      if (this.screen !== 'playing' || this.cpuThinking || this.pendingPromotionMoves) return;
      if (!this.isHumanControlledTurn()) return;

      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const hit = this.renderer.hitTest(px, py);
      if (!hit) {
        this.clearSelection();
        return;
      }

      if (hit.kind === 'hand') {
        this.onSelectHand(hit.side, hit.pieceType);
      } else {
        this.onSelectSquare(hit.r, hit.c);
      }
    });

    // CPU Difficulty buttons
    document.querySelectorAll<HTMLButtonElement>('.diff-btn[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.play('click');
        const diff = btn.dataset.diff as Difficulty;
        if (diff === 'easy' || diff === 'normal' || diff === 'hard') {
          this.gameMode = 'cpu';
          this.difficulty = diff;
          this.saveData.difficulty = diff;
          persistSaveData(this.saveData);
          this.updateSelectionButtons();
        }
      });
    });

    // Strategy Mode (攻略モード) button
    this.btnModeStrategy.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.gameMode = 'strategy';
      this.updateSelectionButtons();
    });

    // Sente / Gote (先攻・後攻) selector buttons
    document.querySelectorAll<HTMLButtonElement>('.side-btn[data-side]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.play('click');
        const side = btn.dataset.side as Side;
        if (side === 'sente' || side === 'gote') {
          this.setPlayerSide(side);
        }
      });
    });

    // Start CTA
    document.getElementById('btn-start')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      if (this.gameMode === 'strategy') {
        this.startStrategyMode(this.playerSide);
      } else {
        this.startMatch(this.difficulty, this.playerSide);
      }
    });

    // Top HUD buttons
    this.btnMute.addEventListener('click', () => {
      this.sound.unlock();
      const muted = this.sound.toggleMute();
      this.saveData.muted = muted;
      persistSaveData(this.saveData);
      this.syncUI();
    });

    document.getElementById('btn-top-title')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.returnToTitle();
    });

    // Play action bar
    this.btnUndo.addEventListener('click', () => {
      this.sound.unlock();
      this.undo();
    });
    this.btnRedo.addEventListener('click', () => {
      this.sound.unlock();
      this.redo();
    });
    this.btnAdvice.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleAdvice();
    });
    this.btnAdvicePanelToggle.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleAdvice();
    });
    this.btnAutoMove.addEventListener('click', () => {
      this.sound.unlock();
      this.toggleAutoMove();
    });
    document.getElementById('btn-resign')!.addEventListener('click', () => {
      this.sound.unlock();
      this.resign();
    });

    // Promotion modal buttons
    document.getElementById('btn-promote-yes')!.addEventListener('click', () => {
      if (!this.pendingPromotionMoves) return;
      const move = this.pendingPromotionMoves.promote;
      this.pendingPromotionMoves = null;
      this.promoteModal.classList.add('hidden');
      this.commitMove(move, true);
    });
    document.getElementById('btn-promote-no')!.addEventListener('click', () => {
      if (!this.pendingPromotionMoves) return;
      const move = this.pendingPromotionMoves.unpromote;
      this.pendingPromotionMoves = null;
      this.promoteModal.classList.add('hidden');
      this.commitMove(move, true);
    });

    // Result modal buttons
    document.getElementById('btn-enter-replay')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.enterReplay();
    });
    document.getElementById('btn-rematch')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      if (this.gameMode === 'strategy') {
        this.startStrategyMode(this.playerSide);
      } else {
        this.startMatch(this.difficulty, this.playerSide);
      }
    });
    document.getElementById('btn-result-title')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.returnToTitle();
    });

    // Replay bar controls
    this.replaySlider.addEventListener('input', () => {
      this.replayAutoPlaying = false;
      this.setReplayIndex(Number(this.replaySlider.value), false);
    });
    document.getElementById('btn-replay-prev')!.addEventListener('click', () => {
      this.sound.unlock();
      this.replayAutoPlaying = false;
      this.setReplayIndex(this.historyIndex - 1, true);
    });
    document.getElementById('btn-replay-next')!.addEventListener('click', () => {
      this.sound.unlock();
      this.replayAutoPlaying = false;
      this.setReplayIndex(this.historyIndex + 1, true);
    });
    this.btnReplayAuto.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.toggleAutoReplay();
    });
    this.btnReplaySpeed.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.replaySpeed = this.replaySpeed === 1 ? 2 : 1;
      this.syncUI();
    });
    document.getElementById('btn-replay-title')!.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.play('click');
      this.returnToTitle();
    });

    // Keyboard controls
    window.addEventListener('keydown', this.handleKeyDown);
  }

  private handleResize = (): void => {
    this.renderer.resize(window.innerWidth, window.innerHeight);
    this.syncAdvicePanelRect();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.screen === 'title') {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (this.gameMode === 'strategy') {
          this.startStrategyMode(this.playerSide);
        } else {
          this.startMatch(this.difficulty, this.playerSide);
        }
      }
      return;
    }

    if (this.screen === 'replay') {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.replayAutoPlaying = false;
        this.setReplayIndex(this.historyIndex - 1, true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.replayAutoPlaying = false;
        this.setReplayIndex(this.historyIndex + 1, true);
      } else if (e.key === ' ') {
        e.preventDefault();
        this.toggleAutoReplay();
      }
      return;
    }

    if (this.screen !== 'playing' || this.cpuThinking || this.pendingPromotionMoves) return;

    if (e.key === 'z' || e.key === 'Z') {
      this.undo();
      return;
    }
    if (e.key === 'y' || e.key === 'Y') {
      this.redo();
      return;
    }
    if (e.key === 'h' || e.key === 'H') {
      this.toggleAdvice();
      return;
    }
    if (e.key === 'Escape') {
      this.clearSelection();
      this.cursor = null;
      return;
    }

    // Board cursor navigation (screen-relative, accounts for flipped Gote board)
    const dirSign = this.playerSide === 'gote' ? -1 : 1;
    const moveCursor = (dr: number, dc: number) => {
      if (!this.cursor) {
        this.cursor = this.playerSide === 'gote' ? { r: 2, c: 4 } : { r: 6, c: 4 };
      } else {
        this.cursor = {
          r: (this.cursor.r + dr * dirSign + 9) % 9,
          c: (this.cursor.c + dc * dirSign + 9) % 9,
        };
      }
    };

    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      moveCursor(-1, 0);
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      moveCursor(1, 0);
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      moveCursor(0, -1);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      moveCursor(0, 1);
    } else if ((e.key === 'Enter' || e.key === ' ') && this.cursor) {
      e.preventDefault();
      this.onSelectSquare(this.cursor.r, this.cursor.c);
    }
  };

  private updateSelectionButtons(): void {
    document.querySelectorAll<HTMLButtonElement>('.diff-btn[data-diff]').forEach((btn) => {
      btn.classList.toggle('selected', this.gameMode === 'cpu' && btn.dataset.diff === this.difficulty);
    });
    this.btnModeStrategy.classList.toggle('selected', this.gameMode === 'strategy');
    document.querySelectorAll<HTMLButtonElement>('.side-btn[data-side]').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.side === this.playerSide);
    });
  }

  public setPlayerSide(side: Side): void {
    this.playerSide = side;
    this.saveData.playerSide = side;
    persistSaveData(this.saveData);
    this.renderer.setFlipped(side === 'gote');
    this.updateSelectionButtons();
    this.syncUI();
  }

  public startMatch(diff?: Difficulty, side?: Side): void {
    this.gameMode = 'cpu';
    if (diff) {
      this.difficulty = diff;
      this.saveData.difficulty = diff;
    }
    if (side) {
      this.playerSide = side;
      this.saveData.playerSide = side;
    }
    if (diff || side) {
      persistSaveData(this.saveData);
    }
    this.renderer.setFlipped(this.playerSide === 'gote');
    this.resetBoardHistory();
    this.screen = 'playing';
    this.adviceActive = false;
    this.adviceMoves = [];
    this.cursor = null;

    // If player chose Gote (後攻), CPU plays Sente and opens first
    if (this.playerSide === 'gote') {
      this.cpuThinking = true;
      this.cpuDelayRemaining = 0.38;
    }

    this.updateSelectionButtons();
    this.syncAdvicePanelRect();
    this.syncUI();
  }

  public startStrategyMode(side?: Side): void {
    this.gameMode = 'strategy';
    if (side) {
      this.playerSide = side;
      this.saveData.playerSide = side;
      persistSaveData(this.saveData);
    }
    this.renderer.setFlipped(this.playerSide === 'gote');
    this.resetBoardHistory();
    this.screen = 'playing';
    this.adviceActive = true;
    this.adviceMoves = [];
    this.cursor = null;
    this.updateSelectionButtons();
    this.syncAdvicePanelRect();

    // Only start deep search immediately if it's the player's assisted side turn (Sente opens)
    if (this.currentState.turn === this.playerSide) {
      this.startDeepSearch(true);
    }
    this.syncUI();
  }

  public returnToTitle(): void {
    this.screen = 'title';
    this.cpuThinking = false;
    this.cpuDelayRemaining = 0;
    this.cancelDeepSearch();
    this.replayAutoPlaying = false;
    this.pendingPromotionMoves = null;
    this.clearSelection();
    this.syncUI();
  }

  private onSelectHand(side: Side, pieceType: HandPieceType): void {
    if (side !== this.currentState.turn) return;
    if (this.gameMode === 'cpu' && side !== this.playerSide) return;
    if (this.currentState.hands[side][pieceType] <= 0) return;

    if (this.selectedHand && this.selectedHand.side === side && this.selectedHand.pieceType === pieceType) {
      this.clearSelection();
      this.sound.play('click', 0.5);
      return;
    }
    this.selectedSquare = null;
    this.selectedHand = { side, pieceType };
    this.legalMovesForSelection = getLegalDropsForPiece(this.currentState, pieceType);
    this.sound.play('click', 0.6);
  }

  private onSelectSquare(r: number, c: number): void {
    // 1. Check if clicking a legal destination for the current selection
    const matching = this.legalMovesForSelection.filter((m) => m.toR === r && m.toC === c);
    if (matching.length > 0) {
      if (matching.length === 2 && matching[0].kind === 'move' && matching[1].kind === 'move') {
        const prom = matching.find((m) => m.kind === 'move' && m.promote) as BoardMove;
        const unprom = matching.find((m) => m.kind === 'move' && !m.promote) as BoardMove;
        this.openPromotionModal(prom, unprom);
        return;
      }
      this.commitMove(matching[0], true);
      return;
    }

    // 2. Otherwise select current turn's piece on the board
    const piece = this.currentState.grid[r][c];
    if (piece && piece.owner === this.currentState.turn) {
      if (this.selectedSquare && this.selectedSquare.r === r && this.selectedSquare.c === c) {
        this.clearSelection();
        this.sound.play('click', 0.5);
      } else {
        this.selectedHand = null;
        this.selectedSquare = { r, c };
        this.legalMovesForSelection = getLegalMovesForSquare(this.currentState, r, c);
        this.sound.play('click', 0.6);
      }
      return;
    }

    this.clearSelection();
  }

  private openPromotionModal(promote: BoardMove, unpromote: BoardMove): void {
    this.pendingPromotionMoves = { promote, unpromote };
    const pType = promote.piece.type;
    this.promoteYesKanji.textContent = PIECE_KANJI[pType].promoted ?? PIECE_KANJI[pType].normal;
    this.promoteNoKanji.textContent = PIECE_KANJI[pType].normal;
    const full = PIECE_FULL_NAME[pType];
    this.promoteDesc.textContent = `${full.normal}を${full.promoted ?? full.normal}に成りますか？`;
    this.promoteModal.classList.remove('hidden');
  }

  private startMoveAnimation(move: Move): void {
    const dest = this.renderer.getSquareCenter(move.toR, move.toC);
    let from = dest;
    const piece =
      move.kind === 'move'
        ? {
            type: move.piece.type,
            owner: move.piece.owner,
            promoted: move.piece.promoted || move.promote,
          }
        : { type: move.pieceType, owner: move.owner, promoted: false };

    if (move.kind === 'move') {
      from = this.renderer.getSquareCenter(move.fromR, move.fromC);
    } else {
      from = this.renderer.getHandSlotCenter(move.owner, move.pieceType);
    }

    this.animation = {
      piece,
      fromX: from.x,
      fromY: from.y,
      toX: dest.x,
      toY: dest.y,
      toR: move.toR,
      toC: move.toC,
      elapsed: 0,
      duration: 0.16,
    };
  }

  private commitMove(move: Move, animate: boolean): void {
    this.cancelDeepSearch();

    const prevState = this.currentState;
    const nextState = applyMove(prevState, move);
    const notation = formatMoveNotation(move, prevState);

    // Truncate redo branch if we were earlier in history
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push({ state: nextState, move, notation });
    this.historyIndex = this.history.length - 1;

    this.clearSelection();
    if (animate) {
      this.startMoveAnimation(move);
    }

    // Play appropriate wooden sound effect
    const givesCheck = isInCheck(nextState.grid, nextState.turn);
    if (givesCheck) {
      this.sound.play('check', 0.92);
    } else if (move.kind === 'move' && move.promote) {
      this.sound.play('promote', 0.88);
    } else if (move.kind === 'move' && move.captured) {
      this.sound.play('capture', 0.9);
    } else {
      this.sound.play('place', 0.85);
    }

    // Check for Checkmate (詰み)
    if (isCheckmate(nextState)) {
      const winSide = prevState.turn;
      const winName = sideLabel(winSide);
      const isPlayerWin = winSide === this.playerSide;
      if (this.gameMode === 'strategy') {
        this.finishMatch(winSide, `詰みにより${winName}の勝利です`);
      } else {
        this.finishMatch(
          winSide,
          isPlayerWin
            ? `見事！詰みにより${winName}（あなた）の勝利です`
            : `詰みにより${winName}（CPU）の勝利です`,
        );
      }
      return;
    }

    if (this.gameMode === 'strategy') {
      this.cpuThinking = false;
      if (nextState.turn !== this.playerSide) {
        this.adviceMoves = [];
      } else {
        this.startDeepSearch(true);
      }
    } else {
      // Schedule CPU move if it's CPU's turn
      if (nextState.turn === this.cpuSide) {
        this.adviceMoves = [];
        this.cpuThinking = true;
        this.cpuDelayRemaining = 0.36;
      } else {
        this.cpuThinking = false;
        if (this.adviceActive) {
          this.refreshCpuModeAdvice();
        }
      }
    }

    this.syncUI();
  }

  private refreshCpuModeAdvice(): void {
    if (this.currentState.turn !== this.playerSide || this.cpuThinking) {
      this.adviceMoves = [];
      return;
    }
    this.adviceMoves = computeAdviceMoves(this.currentState, this.playerSide, 3);
    if (this.adviceMoves.length > 0) {
      this.evalScore = this.adviceMoves[0].score;
      this.isMateEval = Boolean(this.adviceMoves[0].isMate);
    }
  }

  private executeCpuTurn(): void {
    if (
      this.screen !== 'playing' ||
      this.gameMode !== 'cpu' ||
      this.currentState.turn !== this.cpuSide
    ) {
      this.cpuThinking = false;
      return;
    }
    const move = chooseCpuMove(this.currentState, this.difficulty);
    this.cpuThinking = false;
    if (!move) {
      this.finishMatch(
        this.playerSide,
        `${sideLabel(this.cpuSide)}に合法手がなく、${sideLabel(this.playerSide)}の勝利です`,
      );
      return;
    }
    this.commitMove(move, true);
  }

  private finishMatch(winner: Side, reason: string): void {
    this.winner = winner;
    this.resultReason = reason;
    this.cpuThinking = false;
    this.cpuDelayRemaining = 0;
    this.cancelDeepSearch();
    this.adviceMoves = [];
    this.screen = 'gameover';

    if (this.gameMode === 'cpu') {
      if (winner === this.playerSide) {
        this.saveData.wins[this.difficulty] += 1;
      } else {
        this.saveData.losses[this.difficulty] += 1;
      }
      persistSaveData(this.saveData);
    }

    if (winner === this.playerSide) {
      this.sound.play('win', 0.85);
    } else {
      this.sound.play('lose', 0.82);
    }
    this.syncUI();
  }

  public resign(): void {
    if (this.screen !== 'playing') return;
    if (this.gameMode === 'strategy') {
      const winner: Side = opponent(this.currentState.turn);
      const loserLabel = sideLabel(this.currentState.turn);
      this.finishMatch(winner, `${loserLabel}が投了しました。振り返りで対局を確認できます`);
    } else {
      this.finishMatch(this.cpuSide, '投了しました。振り返りで対局を確認できます');
    }
  }

  public undo(): void {
    if (
      this.screen !== 'playing' ||
      this.pendingPromotionMoves ||
      this.historyIndex <= this.minUndoIndex
    ) {
      return;
    }

    // Cancel pending CPU move or deep search
    this.cpuThinking = false;
    this.cpuDelayRemaining = 0;
    this.cancelDeepSearch();

    if (this.gameMode === 'strategy') {
      // In Strategy Mode, step back 1 half-move so both sides can be adjusted precisely
      this.historyIndex = Math.max(0, this.historyIndex - 1);
    } else if (this.currentState.turn === this.playerSide && this.historyIndex - 2 >= this.minUndoIndex) {
      // CPU mode: step back 2 plies to player's previous turn
      this.historyIndex -= 2;
    } else {
      // If CPU was thinking, step back 1 ply to player's turn
      this.historyIndex = Math.max(this.minUndoIndex, this.historyIndex - 1);
    }

    this.clearSelection();
    this.animation = null;
    this.sound.play('click', 0.7);

    if (this.gameMode === 'strategy') {
      if (this.currentState.turn === this.playerSide) {
        this.startDeepSearch(false);
      } else {
        this.adviceMoves = [];
      }
    } else if (this.adviceActive && this.currentState.turn === this.playerSide) {
      this.refreshCpuModeAdvice();
    } else {
      this.adviceMoves = [];
    }
    this.syncUI();
  }

  public redo(): void {
    if (
      this.screen !== 'playing' ||
      this.cpuThinking ||
      this.pendingPromotionMoves ||
      this.historyIndex >= this.history.length - 1
    ) {
      return;
    }

    this.cancelDeepSearch();

    if (this.gameMode === 'strategy') {
      this.historyIndex += 1;
    } else if (this.historyIndex + 2 <= this.history.length - 1) {
      this.historyIndex += 2;
    } else {
      this.historyIndex += 1;
    }

    this.clearSelection();
    this.animation = null;
    this.sound.play('click', 0.7);

    if (this.gameMode === 'strategy') {
      if (this.currentState.turn === this.playerSide) {
        this.startDeepSearch(false);
      } else {
        this.adviceMoves = [];
      }
    } else if (this.currentState.turn === this.cpuSide) {
      this.cpuThinking = true;
      this.cpuDelayRemaining = 0.35;
      this.adviceMoves = [];
    } else if (this.adviceActive) {
      this.refreshCpuModeAdvice();
    }
    this.syncUI();
  }

  public toggleAdvice(): void {
    if (this.screen !== 'playing') return;
    this.adviceActive = !this.adviceActive;
    this.sound.play('click', 0.75);
    if (this.gameMode === 'strategy') {
      if (
        this.adviceActive &&
        this.currentState.turn === this.playerSide &&
        !this.deepSearching &&
        this.adviceMoves.length === 0
      ) {
        this.startDeepSearch(false);
      }
    } else if (this.adviceActive && this.currentState.turn === this.playerSide && !this.cpuThinking) {
      this.refreshCpuModeAdvice();
    } else {
      this.adviceMoves = [];
    }
    this.syncUI();
  }

  public setAutoMove(on: boolean): void {
    this.autoMove = on;
    this.saveData.autoMove = on;
    persistSaveData(this.saveData);

    if (
      this.screen === 'playing' &&
      this.gameMode === 'strategy' &&
      this.currentState.turn === this.playerSide
    ) {
      if (on) {
        if (this.deepSearch && !this.deepSearch.isDone()) {
          this.shouldAutoExecute = true;
        } else if (this.adviceMoves.length > 0) {
          this.commitMove(this.adviceMoves[0].move, true);
          return;
        } else {
          this.startDeepSearch(true);
        }
      } else {
        this.shouldAutoExecute = false;
      }
    }
    this.syncUI();
  }

  public toggleAutoMove(): void {
    this.sound.play('click', 0.75);
    this.setAutoMove(!this.autoMove);
  }

  public enterReplay(): void {
    this.screen = 'replay';
    this.cancelDeepSearch();
    this.replayAutoPlaying = false;
    this.replayTimer = 0;
    this.clearSelection();
    this.adviceMoves = [];
    this.replaySlider.max = String(this.history.length - 1);
    this.replaySlider.value = String(this.historyIndex);
    this.syncUI();
  }

  public setReplayIndex(index: number, withSound = false): void {
    const clamped = Math.max(0, Math.min(this.history.length - 1, index));
    if (clamped === this.historyIndex) return;
    const prevIdx = this.historyIndex;
    this.historyIndex = clamped;
    this.replaySlider.value = String(clamped);

    const entry = this.history[clamped];
    if (clamped === prevIdx + 1 && entry.move) {
      this.startMoveAnimation(entry.move);
      if (withSound) {
        const chk = isInCheck(entry.state.grid, entry.state.turn);
        this.sound.play(
          chk ? 'check' : entry.move.kind === 'move' && entry.move.captured ? 'capture' : 'place',
          0.75,
        );
      }
    } else {
      this.animation = null;
      if (withSound) this.sound.play('click', 0.5);
    }
    this.syncUI();
  }

  public toggleAutoReplay(): void {
    if (this.screen !== 'replay') return;
    if (!this.replayAutoPlaying && this.historyIndex >= this.history.length - 1) {
      // Restart from move 0 when pressing Auto-Play at the end
      this.historyIndex = 0;
      this.replaySlider.value = '0';
      this.animation = null;
    }
    this.replayAutoPlaying = !this.replayAutoPlaying;
    this.replayTimer = 0;
    this.syncUI();
  }

  private syncAdvicePanel(): void {
    const isPlaying = this.screen === 'playing';
    const isStrategy = this.gameMode === 'strategy';
    const isPlayerTurn = this.currentState.turn === this.playerSide;

    this.advicePanel.classList.toggle('hidden', !isPlaying);
    if (!isPlaying) return;

    this.advicePanel.classList.toggle('mode-strategy', isStrategy);
    this.advicePanelTitle.innerHTML = isStrategy
      ? '<span class="blue-dot"></span>攻略アドバイス'
      : '<span class="blue-dot"></span>アドバイス欄';

    const best = this.adviceMoves[0];
    const alt = this.adviceMoves[1];

    // Determine what to display in the right-side advice panel
    if (isStrategy && !isPlayerTurn) {
      const oppName = sideLabel(opponent(this.playerSide));
      this.advicePanelStatus.textContent = '相手手番';
      this.advicePanelStatus.className = 'advice-status';
      this.adviceContent.classList.add('hidden');
      this.adviceEmpty.classList.remove('hidden');
      this.adviceEmptyText.textContent = `${oppName}（相手）を手動で動かしてください。盤面と左側の持ち駒を操作できます。`;
      this.btnAdvicePanelToggle.classList.add('hidden');
      return;
    }

    if (!isStrategy && this.cpuThinking) {
      const oppName = sideLabel(this.cpuSide);
      this.advicePanelStatus.textContent = '待機中';
      this.advicePanelStatus.className = 'advice-status';
      this.adviceContent.classList.add('hidden');
      this.adviceEmpty.classList.remove('hidden');
      this.adviceEmptyText.textContent = `${oppName}（CPU）が思考中です…`;
      this.btnAdvicePanelToggle.classList.add('hidden');
      return;
    }

    if (!isStrategy && !this.adviceActive) {
      this.advicePanelStatus.textContent = 'OFF';
      this.advicePanelStatus.className = 'advice-status';
      this.adviceContent.classList.add('hidden');
      this.adviceEmpty.classList.remove('hidden');
      this.adviceEmptyText.textContent = 'おすすめの手と理由をここに表示します';
      this.btnAdvicePanelToggle.classList.remove('hidden');
      return;
    }

    if (isStrategy && this.deepSearching && !best) {
      this.advicePanelStatus.textContent = `解析中 深度${Math.max(1, this.searchDepth)}`;
      this.advicePanelStatus.className = 'advice-status thinking';
      this.adviceContent.classList.add('hidden');
      this.adviceEmpty.classList.remove('hidden');
      this.adviceEmptyText.textContent = '最善手を深読み解析しています…';
      this.btnAdvicePanelToggle.classList.add('hidden');
      return;
    }

    if (best) {
      if (isStrategy) {
        this.advicePanelStatus.textContent = this.deepSearching
          ? `深度${Math.max(1, this.searchDepth)} 解析中`
          : `深度${Math.max(1, this.searchDepth)} 完了`;
        this.advicePanelStatus.className = this.deepSearching
          ? 'advice-status thinking'
          : 'advice-status active';
      } else {
        this.advicePanelStatus.textContent = '表示中';
        this.advicePanelStatus.className = 'advice-status active';
      }

      this.adviceEmpty.classList.add('hidden');
      this.adviceContent.classList.remove('hidden');

      const notation = best.notation ?? formatMoveNotation(best.move, this.currentState);
      this.adviceMoveText.textContent = `推奨 ${notation}`;
      this.adviceEvalText.textContent = formatEvalLabel(best.score, Boolean(best.isMate));
      this.adviceReasonText.textContent =
        best.reason ?? '局面を有利に進める好手です';

      if (alt) {
        const altNotation = alt.notation ?? formatMoveNotation(alt.move, this.currentState);
        const altReason = alt.reason ? `（${alt.reason}）` : '';
        this.adviceAltText.textContent = `次善 ${altNotation}${altReason}`;
        this.adviceAltText.classList.remove('hidden');
      } else {
        this.adviceAltText.classList.add('hidden');
      }
      return;
    }

    // Fallback when no advice available yet
    this.advicePanelStatus.textContent = '待機中';
    this.advicePanelStatus.className = 'advice-status';
    this.adviceContent.classList.add('hidden');
    this.adviceEmpty.classList.remove('hidden');
    this.adviceEmptyText.textContent = '候補手を解析しています…';
    this.btnAdvicePanelToggle.classList.add('hidden');
  }

  private syncUI(): void {
    const isTitle = this.screen === 'title';
    const isPlaying = this.screen === 'playing';
    const isGameOver = this.screen === 'gameover';
    const isReplay = this.screen === 'replay';
    const isStrategy = this.gameMode === 'strategy';
    const mySideName = sideLabel(this.playerSide);
    const oppSideName = sideLabel(opponent(this.playerSide));

    this.titleOverlay.classList.toggle('hidden', !isTitle);
    this.topHud.classList.toggle('hidden', isTitle);
    this.playBar.classList.toggle('hidden', !isPlaying);
    this.replayBar.classList.toggle('hidden', !isReplay);
    this.resultModal.classList.toggle('hidden', !isGameOver);

    // Record on title screen
    const totalWins = this.saveData.wins.easy + this.saveData.wins.normal + this.saveData.wins.hard;
    const totalLosses =
      this.saveData.losses.easy + this.saveData.losses.normal + this.saveData.losses.hard;
    this.recordLine.textContent = `CPU対戦通算：${totalWins}勝 ${totalLosses}敗`;

    // Top HUD
    const sideBadge = this.playerSide === 'sente' ? '先攻' : '後攻';
    this.diffPill.textContent = isStrategy
      ? `攻略・${sideBadge}`
      : `${DIFF_LABELS[this.difficulty]}・${sideBadge}`;
    this.diffPill.classList.toggle('mode-strategy', isStrategy);
    this.btnMute.textContent = this.sound.isMuted() ? '音 OFF' : '音 ON';

    const entry = this.history[this.historyIndex];
    this.moveCountText.textContent = `${this.historyIndex}手目`;
    this.lastKifuText.textContent = entry.move ? entry.notation : '';

    if (isReplay) {
      this.turnPill.textContent = '振り返りモード';
      this.turnPill.className = 'hud-pill turn-sente';
    } else if (isStrategy) {
      if (this.currentState.turn === this.playerSide) {
        if (this.deepSearching) {
          this.turnPill.textContent = `${mySideName} 思考中… 深度${Math.max(1, this.searchDepth)}`;
          this.turnPill.className = 'hud-pill turn-sente thinking-pulse';
        } else {
          this.turnPill.textContent = `${mySideName}（自分・支援）の番`;
          this.turnPill.className = 'hud-pill turn-sente';
        }
      } else {
        this.turnPill.textContent = `${oppSideName}（相手・手動）の番`;
        this.turnPill.className = 'hud-pill turn-gote';
      }
    } else if (this.cpuThinking) {
      this.turnPill.textContent = `${oppSideName}（CPU）思考中…`;
      this.turnPill.className = 'hud-pill turn-gote';
    } else if (this.currentState.turn === this.playerSide) {
      this.turnPill.textContent = `${mySideName}（あなた）の番`;
      this.turnPill.className = 'hud-pill turn-sente';
    } else {
      this.turnPill.textContent = `${oppSideName}（CPU）の番`;
      this.turnPill.className = 'hud-pill turn-gote';
    }

    const inCheck = isInCheck(this.currentState.grid, this.currentState.turn);
    this.checkPill.classList.toggle('hidden', !inCheck || isTitle);

    // Play action bar states
    this.btnUndo.disabled =
      this.historyIndex <= this.minUndoIndex || Boolean(this.pendingPromotionMoves);
    this.btnRedo.disabled =
      this.historyIndex >= this.history.length - 1 ||
      this.cpuThinking ||
      Boolean(this.pendingPromotionMoves);
    this.btnAdvice.classList.toggle('advice-active', this.adviceActive);

    this.btnAutoMove.classList.toggle('hidden', !isStrategy);
    this.btnAutoMove.classList.toggle('auto-active', this.autoMove);
    this.btnAutoMove.textContent = this.autoMove ? 'オート移動 ON' : 'オート移動 OFF';

    // Right-side Advice Panel
    this.syncAdvicePanel();

    // Result modal
    if (isGameOver) {
      const modeLabel = isStrategy ? '攻略モード' : DIFF_LABELS[this.difficulty];
      this.resultTitle.textContent =
        isStrategy
          ? this.winner === 'sente'
            ? '先手の勝利！'
            : '後手の勝利！'
          : this.winner === this.playerSide
            ? '勝利！'
            : '敗北…';
      this.resultDesc.textContent = `${this.resultReason}（全${this.history.length - 1}手・${modeLabel}）`;
    }

    // Replay bar
    if (isReplay) {
      const maxIdx = this.history.length - 1;
      this.replaySlider.max = String(maxIdx);
      this.replaySlider.value = String(this.historyIndex);
      this.replayStatus.textContent = `${this.historyIndex} / ${maxIdx}手`;
      this.btnReplayAuto.textContent = this.replayAutoPlaying ? '⏸ 一時停止' : '▶ オート再生';
      this.btnReplaySpeed.textContent = `速度 ${this.replaySpeed}x`;
    }
  }

  private pollGamepad(nowMs: number): void {
    if (nowMs - this.lastGamepadPoll < 160) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (!pad) return;

    const axX = pad.axes[0] ?? 0;
    const axY = pad.axes[1] ?? 0;
    const dUp = pad.buttons[12]?.pressed || axY < -0.5;
    const dDown = pad.buttons[13]?.pressed || axY > 0.5;
    const dLeft = pad.buttons[14]?.pressed || axX < -0.5;
    const dRight = pad.buttons[15]?.pressed || axX > 0.5;
    const btnA = pad.buttons[0]?.pressed;
    const btnB = pad.buttons[1]?.pressed;

    if (this.screen === 'title' && btnA) {
      this.lastGamepadPoll = nowMs;
      if (this.gameMode === 'strategy') {
        this.startStrategyMode(this.playerSide);
      } else {
        this.startMatch(this.difficulty, this.playerSide);
      }
      return;
    }

    if (
      this.screen === 'playing' &&
      !this.cpuThinking &&
      !this.pendingPromotionMoves &&
      this.isHumanControlledTurn()
    ) {
      const dirSign = this.playerSide === 'gote' ? -1 : 1;
      if (dUp || dDown || dLeft || dRight) {
        this.lastGamepadPoll = nowMs;
        if (!this.cursor) {
          this.cursor = this.playerSide === 'gote' ? { r: 2, c: 4 } : { r: 6, c: 4 };
        }
        this.cursor = {
          r: (this.cursor.r + (dDown ? 1 : dUp ? -1 : 0) * dirSign + 9) % 9,
          c: (this.cursor.c + (dRight ? 1 : dLeft ? -1 : 0) * dirSign + 9) % 9,
        };
      } else if (btnA && this.cursor) {
        this.lastGamepadPoll = nowMs;
        this.onSelectSquare(this.cursor.r, this.cursor.c);
      } else if (btnB) {
        this.lastGamepadPoll = nowMs;
        this.clearSelection();
      }
    }
  }

  public step(dt: number): void {
    if (this.paused) return;
    this.elapsedTime += dt;

    if (this.animation) {
      this.animation.elapsed += dt;
      if (this.animation.elapsed >= this.animation.duration) {
        this.animation = null;
      }
    }

    if (this.screen === 'playing' && this.gameMode === 'cpu' && this.cpuThinking) {
      this.cpuDelayRemaining -= dt;
      if (this.cpuDelayRemaining <= 0) {
        this.executeCpuTurn();
      }
    }

    // Cooperative time-sliced deep search in Strategy Mode (non-blocking 60fps)
    if (
      this.screen === 'playing' &&
      this.gameMode === 'strategy' &&
      this.deepSearch &&
      !this.deepSearch.isDone() &&
      !this.pendingPromotionMoves
    ) {
      const prog = this.deepSearch.stepChunk(14, 7500);
      this.applyDeepSearchProgress(prog);
    }

    if (this.screen === 'replay' && this.replayAutoPlaying) {
      const interval = this.replaySpeed === 2 ? 0.42 : 0.85;
      this.replayTimer += dt;
      if (this.replayTimer >= interval) {
        this.replayTimer -= interval;
        if (this.historyIndex < this.history.length - 1) {
          this.setReplayIndex(this.historyIndex + 1, true);
        } else {
          this.replayAutoPlaying = false;
          this.syncUI();
        }
      }
    }
  }

  private renderFrame(): void {
    // Deduplicate legal destination squares for the thin red layer
    const seen = new Set<string>();
    const legalTargets: { r: number; c: number }[] = [];
    for (const m of this.legalMovesForSelection) {
      const key = `${m.toR},${m.toC}`;
      if (!seen.has(key)) {
        seen.add(key);
        legalTargets.push({ r: m.toR, c: m.toC });
      }
    }

    this.renderer.render({
      boardState: this.currentState,
      playerSide: this.playerSide,
      selectedSquare: this.selectedSquare,
      selectedHand: this.selectedHand,
      legalTargets,
      adviceMoves: this.adviceMoves,
      adviceActive: this.adviceActive && this.screen === 'playing',
      cursor: this.cursor,
      animation: this.animation,
      time: this.elapsedTime,
      isReplay: this.screen === 'replay',
      gameMode: this.gameMode,
    });
  }

  private loop = (nowMs: number): void => {
    const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    this.pollGamepad(nowMs);
    this.step(dt);
    this.renderFrame();

    requestAnimationFrame(this.loop);
  };

  private getGameHandleState(): GameHandleState {
    const best = this.adviceMoves[0];
    return {
      screen: this.screen,
      mode: this.gameMode,
      difficulty: this.difficulty,
      playerSide: this.playerSide,
      turn: this.currentState.turn,
      moveCount: this.historyIndex,
      winner: this.winner,
      score: this.historyIndex,
      lives: this.winner === this.cpuSide ? 0 : 1,
      player: this.cursor ? { row: this.cursor.r, col: this.cursor.c } : { row: 8, col: 4 },
      isCheck: isInCheck(this.currentState.grid, this.currentState.turn),
      adviceActive: this.adviceActive,
      adviceCount: this.adviceMoves.length,
      adviceNotation: best?.notation ?? '',
      adviceReason: best?.reason ?? '',
      historyLength: this.history.length,
      historyIndex: this.historyIndex,
      replayAutoPlaying: this.replayAutoPlaying,
      cpuThinking: this.cpuThinking,
      autoMove: this.autoMove,
      deepSearching: this.deepSearching,
      searchDepth: this.searchDepth,
      evalScore: this.evalScore,
    };
  }

  private registerWindowHandle(): void {
    const self = this;
    const handle: GameHandle = {
      get state() {
        return self.getGameHandleState();
      },
      sim(seconds: number) {
        const steps = Math.max(1, Math.round(seconds / 0.016));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          self.step(dt);
        }
        self.renderFrame();
      },
      pause() {
        self.paused = true;
      },
      resume() {
        self.paused = false;
      },
      setPlayerSide(side: Side) {
        self.setPlayerSide(side);
      },
      startMatch(diff?: Difficulty, side?: Side) {
        self.startMatch(diff, side);
      },
      startStrategyMode(side?: Side) {
        self.startStrategyMode(side);
      },
      returnToTitle() {
        self.returnToTitle();
      },
      toggleAdvice() {
        self.toggleAdvice();
      },
      toggleAutoMove() {
        self.toggleAutoMove();
      },
      setAutoMove(on: boolean) {
        self.setAutoMove(on);
      },
      undo() {
        self.undo();
      },
      redo() {
        self.redo();
      },
      enterReplay() {
        self.enterReplay();
      },
      setReplayIndex(index: number) {
        self.setReplayIndex(index, false);
      },
      toggleAutoReplay() {
        self.toggleAutoReplay();
      },
      resign() {
        self.resign();
      },
      makePlayerMove(fromR: number, fromC: number, toR: number, toC: number, promote = false): boolean {
        if (self.screen !== 'playing' || !self.isHumanControlledTurn() || self.cpuThinking) {
          return false;
        }
        const legal = getLegalMovesForSquare(self.currentState, fromR, fromC);
        const found =
          legal.find((m) => m.toR === toR && m.toC === toC && m.promote === promote) ??
          legal.find((m) => m.toR === toR && m.toC === toC);
        if (!found) return false;
        self.commitMove(found, true);
        return true;
      },
    };
    window.game = handle;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ShogiGame();
});
