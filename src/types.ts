export type Side = 'sente' | 'gote';

export type BasePieceType = 'K' | 'R' | 'B' | 'G' | 'S' | 'N' | 'L' | 'P';
export type HandPieceType = Exclude<BasePieceType, 'K'>;

export interface Piece {
  type: BasePieceType;
  owner: Side;
  promoted: boolean;
}

export type HandCounts = Record<HandPieceType, number>;

export interface BoardMove {
  kind: 'move';
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  promote: boolean;
  piece: Piece;
  captured?: Piece;
}

export interface DropMove {
  kind: 'drop';
  pieceType: HandPieceType;
  toR: number;
  toC: number;
  owner: Side;
}

export type Move = BoardMove | DropMove;

export interface BoardState {
  grid: (Piece | null)[][];
  hands: {
    sente: HandCounts;
    gote: HandCounts;
  };
  turn: Side;
  moveCount: number;
  lastMove: Move | null;
}

export interface HistoryEntry {
  state: BoardState;
  move: Move | null;
  notation: string;
}

export type Difficulty = 'easy' | 'normal' | 'hard';

export type GameMode = 'cpu' | 'strategy';

export type ScreenMode = 'title' | 'playing' | 'gameover' | 'replay';

export interface AdviceMove {
  move: Move;
  score: number;
  rank: number; // 1 = best, 2 = 2nd best, etc.
  notation?: string;
  isMate?: boolean;
  reason?: string;
}

export interface SaveData {
  wins: Record<Difficulty, number>;
  losses: Record<Difficulty, number>;
  muted: boolean;
  difficulty: Difficulty;
  playerSide?: Side;
  autoMove?: boolean;
}

export interface GameHandleState {
  screen: ScreenMode;
  mode: GameMode;
  difficulty: Difficulty;
  playerSide: Side;
  turn: Side;
  moveCount: number;
  winner: Side | null;
  score: number;
  lives: number;
  player: { row: number; col: number };
  isCheck: boolean;
  adviceActive: boolean;
  adviceCount: number;
  adviceNotation: string;
  adviceReason: string;
  historyLength: number;
  historyIndex: number;
  replayAutoPlaying: boolean;
  cpuThinking: boolean;
  autoMove: boolean;
  deepSearching: boolean;
  searchDepth: number;
  evalScore: number;
}

export interface GameHandle {
  state: GameHandleState;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  setPlayerSide(side: Side): void;
  startMatch(diff?: Difficulty, side?: Side): void;
  startStrategyMode(side?: Side): void;
  returnToTitle(): void;
  toggleAdvice(): void;
  toggleAutoMove(): void;
  setAutoMove(on: boolean): void;
  undo(): void;
  redo(): void;
  enterReplay(): void;
  setReplayIndex(index: number): void;
  toggleAutoReplay(): void;
  resign(): void;
  makePlayerMove(fromR: number, fromC: number, toR: number, toC: number, promote?: boolean): boolean;
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        onAutoSave?: (
          callback: (reason: string) => unknown,
          options?: { intervalMs?: number; key?: string },
        ) => () => void;
      };
      gamepad?: {
        setControls?: (config: unknown) => void;
      };
    };
  }
}
