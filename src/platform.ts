import { SaveData } from './types';

const STORAGE_KEY = 'takumi_shogi_save_v1';

const DEFAULT_SAVE: SaveData = {
  wins: { easy: 0, normal: 0, hard: 0 },
  losses: { easy: 0, normal: 0, hard: 0 },
  muted: false,
  difficulty: 'normal',
  playerSide: 'sente',
  autoMove: false,
};

const memFallback = new Map<string, string>();

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

function mergeSave(raw: unknown): SaveData {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_SAVE);
  }
  const obj = raw as Partial<SaveData>;
  return {
    wins: {
      easy: Number(obj.wins?.easy) || 0,
      normal: Number(obj.wins?.normal) || 0,
      hard: Number(obj.wins?.hard) || 0,
    },
    losses: {
      easy: Number(obj.losses?.easy) || 0,
      normal: Number(obj.losses?.normal) || 0,
      hard: Number(obj.losses?.hard) || 0,
    },
    muted: Boolean(obj.muted),
    difficulty:
      obj.difficulty === 'easy' || obj.difficulty === 'normal' || obj.difficulty === 'hard'
        ? obj.difficulty
        : 'normal',
    playerSide: obj.playerSide === 'gote' ? 'gote' : 'sente',
    autoMove: Boolean(obj.autoMove),
  };
}

export async function loadSaveData(): Promise<SaveData> {
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage) {
    const data = await withTimeout(pfStorage.get<SaveData>(STORAGE_KEY), 600, null);
    return mergeSave(data);
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return mergeSave(JSON.parse(raw));
  } catch {
    const raw = memFallback.get(STORAGE_KEY);
    if (raw) return mergeSave(JSON.parse(raw));
  }
  return structuredClone(DEFAULT_SAVE);
}

export function persistSaveData(data: SaveData): void {
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage) {
    pfStorage.set(STORAGE_KEY, data).catch(() => {});
    return;
  }
  const serialized = JSON.stringify(data);
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } catch {
    memFallback.set(STORAGE_KEY, serialized);
  }
}
