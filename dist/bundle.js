(() => {
  // src/audio.ts
  var SFX_FILES = {
    place: "assets/audio/koma_place.wav",
    capture: "assets/audio/koma_capture.wav",
    promote: "assets/audio/koma_promote.wav",
    check: "assets/audio/koma_check.wav",
    click: "assets/audio/ui_click.wav",
    win: "assets/audio/match_win.wav",
    lose: "assets/audio/match_lose.wav"
  };
  var BGM_FILE = "assets/audio/bgm_shogi.mp3";
  var SoundManager = class {
    ctx = null;
    buffers = /* @__PURE__ */ new Map();
    bgmEl = null;
    muted = false;
    unlocked = false;
    loadingStarted = false;
    isMuted() {
      return this.muted;
    }
    setMuted(mute) {
      this.muted = mute;
      if (this.bgmEl) {
        this.bgmEl.muted = mute;
        if (!mute && this.unlocked && this.bgmEl.paused) {
          this.bgmEl.play().catch(() => {
          });
        }
      }
    }
    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }
    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {
        });
      }
      if (!this.loadingStarted) {
        this.loadingStarted = true;
        this.preloadSfx();
        this.initBgm();
      }
      this.unlocked = true;
      if (this.bgmEl && !this.muted && this.bgmEl.paused) {
        this.bgmEl.play().catch(() => {
        });
      }
    }
    initBgm() {
      const audio = new Audio(BGM_FILE);
      audio.loop = true;
      audio.volume = 0.24;
      audio.muted = this.muted;
      this.bgmEl = audio;
      if (!this.muted) {
        audio.play().catch(() => {
        });
      }
    }
    preloadSfx() {
      if (!this.ctx) return;
      const ctx = this.ctx;
      Object.keys(SFX_FILES).forEach((name) => {
        fetch(SFX_FILES[name]).then((res) => res.ok ? res.arrayBuffer() : Promise.reject()).then((buf) => ctx.decodeAudioData(buf)).then((decoded) => {
          this.buffers.set(name, decoded);
        }).catch(() => {
        });
      });
    }
    play(name, volume = 0.85) {
      if (this.muted || !this.unlocked || !this.ctx) return;
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {
        });
      }
      const buffer = this.buffers.get(name);
      if (!buffer) return;
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        if (name === "place" || name === "capture") {
          src.playbackRate.value = 0.96 + Math.random() * 0.08;
        }
        const gain = this.ctx.createGain();
        gain.gain.value = volume;
        src.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(0);
      } catch {
      }
    }
  };

  // src/platform.ts
  var STORAGE_KEY = "takumi_shogi_save_v1";
  var DEFAULT_SAVE = {
    wins: { easy: 0, normal: 0, hard: 0 },
    losses: { easy: 0, normal: 0, hard: 0 },
    muted: false,
    difficulty: "normal",
    playerSide: "sente",
    autoMove: false
  };
  var memFallback = /* @__PURE__ */ new Map();
  function withTimeout(promise, ms, fallback) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(fallback);
        }
      }, ms);
      promise.then((val) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(val);
        }
      }).catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
    });
  }
  function mergeSave(raw) {
    if (!raw || typeof raw !== "object") {
      return structuredClone(DEFAULT_SAVE);
    }
    const obj = raw;
    return {
      wins: {
        easy: Number(obj.wins?.easy) || 0,
        normal: Number(obj.wins?.normal) || 0,
        hard: Number(obj.wins?.hard) || 0
      },
      losses: {
        easy: Number(obj.losses?.easy) || 0,
        normal: Number(obj.losses?.normal) || 0,
        hard: Number(obj.losses?.hard) || 0
      },
      muted: Boolean(obj.muted),
      difficulty: obj.difficulty === "easy" || obj.difficulty === "normal" || obj.difficulty === "hard" ? obj.difficulty : "normal",
      playerSide: obj.playerSide === "gote" ? "gote" : "sente",
      autoMove: Boolean(obj.autoMove)
    };
  }
  async function loadSaveData() {
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      const data = await withTimeout(pfStorage.get(STORAGE_KEY), 600, null);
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
  function persistSaveData(data) {
    const pfStorage = window.pillowfort?.storage;
    if (pfStorage) {
      pfStorage.set(STORAGE_KEY, data).catch(() => {
      });
      return;
    }
    const serialized = JSON.stringify(data);
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      memFallback.set(STORAGE_KEY, serialized);
    }
  }

  // src/shogi/rules.ts
  var HAND_ORDER = ["R", "B", "G", "S", "N", "L", "P"];
  var PIECE_KANJI = {
    K: { normal: "\u738B", goteNormal: "\u7389" },
    R: { normal: "\u98DB", promoted: "\u9F8D" },
    B: { normal: "\u89D2", promoted: "\u99AC" },
    G: { normal: "\u91D1" },
    S: { normal: "\u9280", promoted: "\u5168" },
    N: { normal: "\u6842", promoted: "\u572D" },
    L: { normal: "\u9999", promoted: "\u674F" },
    P: { normal: "\u6B69", promoted: "\u3068" }
  };
  var PIECE_FULL_NAME = {
    K: { normal: "\u738B\u5C06" },
    R: { normal: "\u98DB\u8ECA", promoted: "\u9F8D\u738B" },
    B: { normal: "\u89D2\u884C", promoted: "\u9F8D\u99AC" },
    G: { normal: "\u91D1\u5C06" },
    S: { normal: "\u9280\u5C06", promoted: "\u6210\u9280" },
    N: { normal: "\u6842\u99AC", promoted: "\u6210\u6842" },
    L: { normal: "\u9999\u8ECA", promoted: "\u6210\u9999" },
    P: { normal: "\u6B69\u5175", promoted: "\u3068\u91D1" }
  };
  var FILE_KANJI = ["\uFF19", "\uFF18", "\uFF17", "\uFF16", "\uFF15", "\uFF14", "\uFF13", "\uFF12", "\uFF11"];
  var RANK_KANJI = ["\u4E00", "\u4E8C", "\u4E09", "\u56DB", "\u4E94", "\u516D", "\u4E03", "\u516B", "\u4E5D"];
  function opponent(side) {
    return side === "sente" ? "gote" : "sente";
  }
  function createEmptyHands() {
    return { R: 0, B: 0, G: 0, S: 0, N: 0, L: 0, P: 0 };
  }
  function cloneState(state) {
    const grid = new Array(9);
    for (let r = 0; r < 9; r++) {
      const row = new Array(9);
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
        gote: { ...state.hands.gote }
      },
      turn: state.turn,
      moveCount: state.moveCount,
      lastMove: state.lastMove ? { ...state.lastMove } : null
    };
  }
  function createInitialState() {
    const grid = Array.from(
      { length: 9 },
      () => Array.from({ length: 9 }, () => null)
    );
    const place = (r, c, type, owner) => {
      grid[r][c] = { type, owner, promoted: false };
    };
    const backRank = ["L", "N", "S", "G", "K", "G", "S", "N", "L"];
    for (let c = 0; c < 9; c++) {
      place(0, c, backRank[c], "gote");
      place(2, c, "P", "gote");
      place(6, c, "P", "sente");
      place(8, c, backRank[c], "sente");
    }
    place(1, 1, "R", "gote");
    place(1, 7, "B", "gote");
    place(7, 1, "B", "sente");
    place(7, 7, "R", "sente");
    return {
      grid,
      hands: {
        sente: createEmptyHands(),
        gote: createEmptyHands()
      },
      turn: "sente",
      moveCount: 0,
      lastMove: null
    };
  }
  function canPromotePiece(type) {
    return type !== "K" && type !== "G";
  }
  function isInPromotionZone(row, side) {
    return side === "sente" ? row <= 2 : row >= 6;
  }
  function mustPromote(type, toR, side) {
    if (type === "P" || type === "L") {
      return side === "sente" ? toR === 0 : toR === 8;
    }
    if (type === "N") {
      return side === "sente" ? toR <= 1 : toR >= 7;
    }
    return false;
  }
  function canDropAt(type, toR, side) {
    if (type === "P" || type === "L") {
      return side === "sente" ? toR > 0 : toR < 8;
    }
    if (type === "N") {
      return side === "sente" ? toR > 1 : toR < 7;
    }
    return true;
  }
  function inBounds(r, c) {
    return r >= 0 && r < 9 && c >= 0 && c < 9;
  }
  function getPieceTargets(grid, r, c, piece) {
    const dir = piece.owner === "sente" ? -1 : 1;
    const targets = [];
    const addStep = (dr, dc) => {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) return;
      const occ = grid[nr][nc];
      if (!occ || occ.owner !== piece.owner) {
        targets.push([nr, nc]);
      }
    };
    const addSlide = (dr, dc) => {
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
      if (piece.type === "R") {
        addSlide(-1, 0);
        addSlide(1, 0);
        addSlide(0, -1);
        addSlide(0, 1);
        addStep(-1, -1);
        addStep(-1, 1);
        addStep(1, -1);
        addStep(1, 1);
      } else if (piece.type === "B") {
        addSlide(-1, -1);
        addSlide(-1, 1);
        addSlide(1, -1);
        addSlide(1, 1);
        addStep(-1, 0);
        addStep(1, 0);
        addStep(0, -1);
        addStep(0, 1);
      } else {
        addGoldSteps();
      }
      return targets;
    }
    switch (piece.type) {
      case "K":
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr !== 0 || dc !== 0) addStep(dr, dc);
          }
        }
        break;
      case "R":
        addSlide(-1, 0);
        addSlide(1, 0);
        addSlide(0, -1);
        addSlide(0, 1);
        break;
      case "B":
        addSlide(-1, -1);
        addSlide(-1, 1);
        addSlide(1, -1);
        addSlide(1, 1);
        break;
      case "G":
        addGoldSteps();
        break;
      case "S":
        addStep(dir, -1);
        addStep(dir, 0);
        addStep(dir, 1);
        addStep(-dir, -1);
        addStep(-dir, 1);
        break;
      case "N":
        addStep(dir * 2, -1);
        addStep(dir * 2, 1);
        break;
      case "L":
        addSlide(dir, 0);
        break;
      case "P":
        addStep(dir, 0);
        break;
    }
    return targets;
  }
  function findKing(grid, side) {
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = grid[r][c];
        if (p && p.owner === side && p.type === "K") {
          return [r, c];
        }
      }
    }
    return null;
  }
  function isSquareAttacked(grid, tr, tc, attacker) {
    const attDir = attacker === "sente" ? -1 : 1;
    const backDir = -attDir;
    const kr = tr + backDir * 2;
    if (kr >= 0 && kr < 9) {
      for (const dc of [-1, 1]) {
        const kc = tc + dc;
        if (kc >= 0 && kc < 9) {
          const p = grid[kr][kc];
          if (p && p.owner === attacker && !p.promoted && p.type === "N") return true;
        }
      }
    }
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = tr + dr;
        const nc = tc + dc;
        if (!inBounds(nr, nc)) continue;
        const p = grid[nr][nc];
        if (!p || p.owner !== attacker) continue;
        const mr = -dr;
        const mc = -dc;
        const isOrtho = dr === 0 || dc === 0;
        const isDiag = !isOrtho;
        if (p.type === "K") return true;
        if (p.promoted) {
          if (p.type === "R" || p.type === "B") return true;
          if (mr === attDir || mr === 0 && Math.abs(mc) === 1 || mr === -attDir && mc === 0) {
            return true;
          }
        } else {
          if (p.type === "G") {
            if (mr === attDir || mr === 0 && Math.abs(mc) === 1 || mr === -attDir && mc === 0) {
              return true;
            }
          } else if (p.type === "S") {
            if (isDiag || mr === attDir && mc === 0) return true;
          } else if (p.type === "P") {
            if (mr === attDir && mc === 0) return true;
          }
        }
      }
    }
    const orthoDirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
    ];
    for (const [dr, dc] of orthoDirs) {
      let nr = tr + dr;
      let nc = tc + dc;
      while (inBounds(nr, nc)) {
        const p = grid[nr][nc];
        if (p) {
          if (p.owner === attacker) {
            if (p.type === "R") return true;
            if (!p.promoted && p.type === "L" && dr === backDir && dc === 0) return true;
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    const diagDirs = [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
    ];
    for (const [dr, dc] of diagDirs) {
      let nr = tr + dr;
      let nc = tc + dc;
      while (inBounds(nr, nc)) {
        const p = grid[nr][nc];
        if (p) {
          if (p.owner === attacker && p.type === "B") return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
    return false;
  }
  function isInCheck(grid, side) {
    const king = findKing(grid, side);
    if (!king) return false;
    return isSquareAttacked(grid, king[0], king[1], opponent(side));
  }
  function applyMove(state, move) {
    const next = cloneState(state);
    if (move.kind === "move") {
      const piece = next.grid[move.fromR][move.fromC];
      if (!piece) return next;
      const target = next.grid[move.toR][move.toC];
      if (target && target.type !== "K") {
        next.hands[piece.owner][target.type] += 1;
      }
      next.grid[move.fromR][move.fromC] = null;
      next.grid[move.toR][move.toC] = {
        type: piece.type,
        owner: piece.owner,
        promoted: piece.promoted || move.promote
      };
    } else {
      next.hands[move.owner][move.pieceType] -= 1;
      next.grid[move.toR][move.toC] = {
        type: move.pieceType,
        owner: move.owner,
        promoted: false
      };
    }
    next.turn = opponent(state.turn);
    next.moveCount = state.moveCount + 1;
    next.lastMove = move;
    return next;
  }
  function hasUnpromotedPawnOnFile(grid, c, side) {
    for (let r = 0; r < 9; r++) {
      const p = grid[r][c];
      if (p && p.owner === side && p.type === "P" && !p.promoted) {
        return true;
      }
    }
    return false;
  }
  function getLegalMovesForSquare(state, r, c) {
    const piece = state.grid[r][c];
    if (!piece || piece.owner !== state.turn) return [];
    const legal = [];
    const targets = getPieceTargets(state.grid, r, c, piece);
    for (const [toR, toC] of targets) {
      const captured = state.grid[toR][toC] ?? void 0;
      const canProm = !piece.promoted && canPromotePiece(piece.type) && (isInPromotionZone(r, piece.owner) || isInPromotionZone(toR, piece.owner));
      const forcedProm = canProm && mustPromote(piece.type, toR, piece.owner);
      const variants = forcedProm ? [true] : canProm ? [false, true] : [false];
      const testMove = {
        kind: "move",
        fromR: r,
        fromC: c,
        toR,
        toC,
        promote: variants[0],
        piece: { ...piece },
        captured: captured ? { ...captured } : void 0
      };
      const nextState = applyMove(state, testMove);
      if (isInCheck(nextState.grid, piece.owner)) continue;
      for (const promote of variants) {
        legal.push({
          kind: "move",
          fromR: r,
          fromC: c,
          toR,
          toC,
          promote,
          piece: { ...piece },
          captured: captured ? { ...captured } : void 0
        });
      }
    }
    return legal;
  }
  function hasAnyLegalMove(state, skipUchifuzumeCheck = false) {
    const side = state.turn;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.grid[r][c];
        if (!p || p.owner !== side) continue;
        const targets = getPieceTargets(state.grid, r, c, p);
        for (const [toR, toC] of targets) {
          const move = {
            kind: "move",
            fromR: r,
            fromC: c,
            toR,
            toC,
            promote: !p.promoted && canPromotePiece(p.type) && mustPromote(p.type, toR, side),
            piece: p
          };
          const next = applyMove(state, move);
          if (!isInCheck(next.grid, side)) return true;
        }
      }
    }
    for (const pt of HAND_ORDER) {
      if (state.hands[side][pt] <= 0) continue;
      for (let r = 0; r < 9; r++) {
        if (!canDropAt(pt, r, side)) continue;
        for (let c = 0; c < 9; c++) {
          if (state.grid[r][c] !== null) continue;
          if (pt === "P" && hasUnpromotedPawnOnFile(state.grid, c, side)) continue;
          const drop = { kind: "drop", pieceType: pt, toR: r, toC: c, owner: side };
          const next = applyMove(state, drop);
          if (isInCheck(next.grid, side)) continue;
          if (!skipUchifuzumeCheck && pt === "P" && isInCheck(next.grid, opponent(side))) {
            if (!hasAnyLegalMove(next, true)) continue;
          }
          return true;
        }
      }
    }
    return false;
  }
  function getLegalDropsForPiece(state, pieceType) {
    const side = state.turn;
    if (state.hands[side][pieceType] <= 0) return [];
    const opp = opponent(side);
    const oppKing = findKing(state.grid, opp);
    const pawnCheckRow = oppKing ? oppKing[0] + (side === "sente" ? 1 : -1) : -1;
    const drops = [];
    for (let r = 0; r < 9; r++) {
      if (!canDropAt(pieceType, r, side)) continue;
      for (let c = 0; c < 9; c++) {
        if (state.grid[r][c] !== null) continue;
        if (pieceType === "P" && hasUnpromotedPawnOnFile(state.grid, c, side)) continue;
        const drop = { kind: "drop", pieceType, toR: r, toC: c, owner: side };
        const next = applyMove(state, drop);
        if (isInCheck(next.grid, side)) continue;
        if (pieceType === "P" && oppKing && r === pawnCheckRow && c === oppKing[1]) {
          if (!hasAnyLegalMove(next, true)) {
            continue;
          }
        }
        drops.push(drop);
      }
    }
    return drops;
  }
  function getAllLegalMoves(state) {
    const moves = [];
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
  function isCheckmate(state) {
    return !hasAnyLegalMove(state);
  }
  function formatMoveNotation(move, prevState) {
    const sideMark = prevState.turn === "sente" ? "\u25B2" : "\u25B3";
    const sameSquare = prevState.lastMove !== null && prevState.lastMove.toR === move.toR && prevState.lastMove.toC === move.toC;
    const destStr = sameSquare ? "\u540C" : `${FILE_KANJI[move.toC]}${RANK_KANJI[move.toR]}`;
    if (move.kind === "drop") {
      const name = PIECE_KANJI[move.pieceType].normal;
      return `${sideMark}${destStr}${name}\u6253`;
    }
    const p = move.piece;
    const label = p.promoted ? PIECE_KANJI[p.type].promoted ?? PIECE_KANJI[p.type].normal : p.type === "K" && p.owner === "gote" ? "\u7389" : PIECE_KANJI[p.type].normal;
    const promStr = move.promote ? "\u6210" : "";
    return `${sideMark}${destStr}${label}${promStr}`;
  }

  // src/renderer.ts
  var FILE_LABELS = ["\uFF19", "\uFF18", "\uFF17", "\uFF16", "\uFF15", "\uFF14", "\uFF13", "\uFF12", "\uFF11"];
  var RANK_LABELS = ["\u4E00", "\u4E8C", "\u4E09", "\u56DB", "\u4E94", "\u516D", "\u4E03", "\u516B", "\u4E5D"];
  var JP_FONT = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "IPAPGothic", "WenQuanYi Zen Hei", serif';
  var ShogiRenderer = class {
    canvas;
    ctx;
    tatamiImg;
    kayaImg;
    komadaiImg;
    layout;
    dpr = 1;
    flipped = false;
    constructor(canvas) {
      this.canvas = canvas;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("2D context unavailable");
      this.ctx = ctx;
      this.tatamiImg = this.loadImage("assets/backgrounds/tatami_room.png");
      this.kayaImg = this.loadImage("assets/backgrounds/kaya_wood.png");
      this.komadaiImg = this.loadImage("assets/backgrounds/komadai_wood.png");
      this.layout = this.computeLayout(window.innerWidth, window.innerHeight);
    }
    loadImage(src) {
      const img = new Image();
      img.src = src;
      return img;
    }
    setFlipped(flipped) {
      this.flipped = flipped;
    }
    isFlipped() {
      return this.flipped;
    }
    toDisplayRC(r, c) {
      return this.flipped ? { dr: 8 - r, dc: 8 - c } : { dr: r, dc: c };
    }
    fromDisplayRC(dr, dc) {
      return this.flipped ? { r: 8 - dr, c: 8 - dc } : { r: dr, c: dc };
    }
    resize(width, height) {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.max(1, Math.floor(width * this.dpr));
      this.canvas.height = Math.max(1, Math.floor(height * this.dpr));
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
      this.layout = this.computeLayout(width, height);
      return this.layout;
    }
    getLayout() {
      return this.layout;
    }
    getSquareCenter(r, c) {
      const { boardInner, cellW, cellH } = this.layout;
      const { dr, dc } = this.toDisplayRC(r, c);
      return {
        x: boardInner.x + (dc + 0.5) * cellW,
        y: boardInner.y + (dr + 0.5) * cellH
      };
    }
    getHandSlotCenter(side, pieceType) {
      const rightSide = this.flipped ? "gote" : "sente";
      const isRight = side === rightSide;
      const slots = isRight ? this.layout.rightSlots : this.layout.leftSlots;
      const found = slots.find((s) => s.pieceType === pieceType);
      if (found) {
        return {
          x: found.rect.x + found.rect.w * 0.5,
          y: found.rect.y + found.rect.h * 0.5
        };
      }
      const stand = isRight ? this.layout.rightStand : this.layout.leftStand;
      return { x: stand.x + stand.w * 0.5, y: stand.y + stand.h * 0.5 };
    }
    computeLayout(width, height) {
      const compact = height < 480 || width < 640;
      const topSafe = compact ? 42 : 56;
      const bottomSafe = compact ? 50 : 68;
      const sideSafe = compact ? 10 : 18;
      const availW = Math.max(240, width - sideSafe * 2);
      const availH = Math.max(200, height - topSafe - bottomSafe);
      const boardAspect = 9 / (9 * 1.07);
      const leftRatio = compact ? 0.27 : 0.28;
      const rightRatio = compact ? 0.48 : 0.45;
      const gap = compact ? 10 : 16;
      const maxBoardH = availH;
      const maxBoardWByH = maxBoardH * boardAspect;
      const maxBoardWByW = (availW - gap * 2) / (1 + leftRatio + rightRatio);
      const frameW = Math.round(Math.max(180, Math.min(maxBoardWByH, maxBoardWByW)));
      const frameH = Math.round(frameW / boardAspect);
      const spareW = Math.max(0, availW - frameW - gap * 2);
      let leftStandW = Math.round(
        Math.max(
          compact ? 66 : 112,
          Math.min(compact ? 124 : 164, Math.max(frameW * leftRatio, spareW * 0.32))
        )
      );
      let rightColW = Math.round(
        Math.max(
          compact ? 132 : 196,
          Math.min(compact ? 228 : 268, Math.max(frameW * rightRatio, spareW * 0.56))
        )
      );
      if (leftStandW + rightColW > spareW && spareW > 0) {
        const scale = spareW / (leftStandW + rightColW);
        leftStandW = Math.max(52, Math.floor(leftStandW * scale));
        rightColW = Math.max(96, Math.floor(rightColW * scale));
      }
      const totalW = leftStandW + gap + frameW + gap + rightColW;
      const startX = Math.round(Math.max(sideSafe, (width - totalW) * 0.5));
      const boardY = Math.round(topSafe + (availH - frameH) * 0.5);
      const boardFrame = {
        x: startX + leftStandW + gap,
        y: boardY,
        w: frameW,
        h: frameH
      };
      const padX = Math.max(11, frameW * 0.044);
      const padTop = Math.max(15, frameH * 0.05);
      const padBot = Math.max(11, frameH * 0.038);
      const boardInner = {
        x: boardFrame.x + padX,
        y: boardFrame.y + padTop,
        w: boardFrame.w - padX * 2,
        h: boardFrame.h - padTop - padBot
      };
      const cellW = boardInner.w / 9;
      const cellH = boardInner.h / 9;
      const rightColX = boardFrame.x + boardFrame.w + gap;
      const rightGap = compact ? 8 : 12;
      const adviceH = Math.round(
        Math.max(compact ? 116 : 176, Math.min(compact ? 164 : 268, frameH * 0.47))
      );
      const rightStandH = Math.max(compact ? 104 : 168, frameH - adviceH - rightGap);
      const finalAdviceH = Math.max(88, frameH - rightStandH - rightGap);
      const advicePanel = {
        x: rightColX,
        y: boardFrame.y,
        w: rightColW,
        h: finalAdviceH
      };
      const rightStand = {
        x: rightColX,
        y: boardFrame.y + frameH - rightStandH,
        w: rightColW,
        h: rightStandH
      };
      const leftStandH = Math.round(
        Math.min(frameH * 0.65, Math.max(compact ? 136 : 220, frameH * 0.56))
      );
      const leftStand = {
        x: startX,
        y: boardFrame.y,
        w: leftStandW,
        h: leftStandH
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
        compact
      };
    }
    computeHandSlots(stand, hands, headerH) {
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
            h: slotH
          }
        };
      });
    }
    /** Hit test pointer coordinates (CSS px). */
    hitTest(px, py) {
      const { boardInner, cellW, cellH, rightSlots, leftSlots } = this.layout;
      if (px >= boardInner.x && px < boardInner.x + boardInner.w && py >= boardInner.y && py < boardInner.y + boardInner.h) {
        const dc = Math.floor((px - boardInner.x) / cellW);
        const dr = Math.floor((py - boardInner.y) / cellH);
        if (dr >= 0 && dr < 9 && dc >= 0 && dc < 9) {
          const { r, c } = this.fromDisplayRC(dr, dc);
          return { kind: "board", r, c };
        }
      }
      const rightSide = this.flipped ? "gote" : "sente";
      const leftSide = this.flipped ? "sente" : "gote";
      for (const slot of rightSlots) {
        const { x, y, w, h } = slot.rect;
        if (px >= x && px <= x + w && py >= y && py <= y + h) {
          return { kind: "hand", side: rightSide, pieceType: slot.pieceType };
        }
      }
      for (const slot of leftSlots) {
        const { x, y, w, h } = slot.rect;
        if (px >= x && px <= x + w && py >= y && py <= y + h) {
          return { kind: "hand", side: leftSide, pieceType: slot.pieceType };
        }
      }
      return null;
    }
    render(rs) {
      this.flipped = rs.playerSide === "gote";
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);
      const { width, height, boardFrame, boardInner, cellW, cellH, rightStand, leftStand, compact } = this.layout;
      const rightSide = this.flipped ? "gote" : "sente";
      const leftSide = this.flipped ? "sente" : "gote";
      const headerH = compact ? 22 : 28;
      this.layout.rightSlots = this.computeHandSlots(rightStand, rs.boardState.hands[rightSide], headerH);
      this.layout.leftSlots = this.computeHandSlots(leftStand, rs.boardState.hands[leftSide], headerH);
      this.drawTatamiBackdrop(ctx, width, height);
      this.drawShogiBoard(ctx, boardFrame, boardInner, cellW, cellH);
      const lastMove = rs.boardState.lastMove;
      if (lastMove) {
        const toDisp = this.toDisplayRC(lastMove.toR, lastMove.toC);
        ctx.fillStyle = "rgba(217, 155, 38, 0.28)";
        ctx.fillRect(
          boardInner.x + toDisp.dc * cellW + 1,
          boardInner.y + toDisp.dr * cellH + 1,
          cellW - 2,
          cellH - 2
        );
        if (lastMove.kind === "move") {
          const fromDisp = this.toDisplayRC(lastMove.fromR, lastMove.fromC);
          ctx.fillStyle = "rgba(217, 155, 38, 0.16)";
          ctx.fillRect(
            boardInner.x + fromDisp.dc * cellW + 1,
            boardInner.y + fromDisp.dr * cellH + 1,
            cellW - 2,
            cellH - 2
          );
        }
      }
      if (rs.selectedSquare) {
        const selDisp = this.toDisplayRC(rs.selectedSquare.r, rs.selectedSquare.c);
        const sx = boardInner.x + selDisp.dc * cellW;
        const sy = boardInner.y + selDisp.dr * cellH;
        ctx.fillStyle = "rgba(245, 180, 45, 0.36)";
        ctx.fillRect(sx + 1, sy + 1, cellW - 2, cellH - 2);
        ctx.strokeStyle = "rgba(180, 95, 10, 0.9)";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(sx + 2, sy + 2, cellW - 4, cellH - 4);
      }
      if (rs.legalTargets.length > 0) {
        for (const t of rs.legalTargets) {
          const tDisp = this.toDisplayRC(t.r, t.c);
          const tx = boardInner.x + tDisp.dc * cellW;
          const ty = boardInner.y + tDisp.dr * cellH;
          ctx.fillStyle = "rgba(220, 38, 38, 0.28)";
          ctx.fillRect(tx + 1.5, ty + 1.5, cellW - 3, cellH - 3);
          ctx.strokeStyle = "rgba(195, 24, 24, 0.58)";
          ctx.lineWidth = 1.6;
          ctx.strokeRect(tx + 2.5, ty + 2.5, cellW - 5, cellH - 5);
        }
      }
      if (isInCheck(rs.boardState.grid, rs.boardState.turn)) {
        this.drawCheckAura(ctx, rs.boardState, boardInner, cellW, cellH, rs.time);
      }
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          const piece = rs.boardState.grid[r][c];
          if (!piece) continue;
          if (rs.animation && rs.animation.toR === r && rs.animation.toC === c) continue;
          const disp = this.toDisplayRC(r, c);
          const cx = boardInner.x + (disp.dc + 0.5) * cellW;
          const cy = boardInner.y + (disp.dr + 0.5) * cellH;
          const isSelected = rs.selectedSquare?.r === r && rs.selectedSquare?.c === c;
          this.drawPiece(ctx, piece, cx, cy, cellW, cellH, isSelected ? 1.07 : 1);
        }
      }
      if (rs.adviceActive && rs.adviceMoves.length > 0) {
        this.drawAdviceOverlay(ctx, rs.adviceMoves, boardInner, cellW, cellH, rs.time);
      }
      if (rs.cursor) {
        const curDisp = this.toDisplayRC(rs.cursor.r, rs.cursor.c);
        const cx = boardInner.x + curDisp.dc * cellW;
        const cy = boardInner.y + curDisp.dr * cellH;
        ctx.strokeStyle = "rgba(255, 248, 220, 0.92)";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(cx + 3, cy + 3, cellW - 6, cellH - 6);
      }
      const isStrategy = rs.gameMode === "strategy";
      const rightSideName = rightSide === "sente" ? "\u5148\u624B" : "\u5F8C\u624B";
      const leftSideName = leftSide === "sente" ? "\u5148\u624B" : "\u5F8C\u624B";
      const rightTitle = isStrategy ? `\u6301\u3061\u99D2\uFF08${rightSideName}\u30FB\u81EA\u5206\uFF09` : `\u6301\u3061\u99D2\uFF08${rightSideName}\u30FB\u3042\u306A\u305F\uFF09`;
      const leftTitle = isStrategy ? `\u6301\u3061\u99D2\uFF08${leftSideName}\u30FB\u624B\u52D5\uFF09` : `\u6301\u3061\u99D2\uFF08${leftSideName}\u30FBCPU\uFF09`;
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
        rs.playerSide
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
        rs.playerSide
      );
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
    drawTatamiBackdrop(ctx, w, h) {
      ctx.fillStyle = "#1f1912";
      ctx.fillRect(0, 0, w, h);
      if (this.tatamiImg.complete && this.tatamiImg.naturalWidth > 0) {
        const iw = this.tatamiImg.naturalWidth;
        const ih = this.tatamiImg.naturalHeight;
        const scale = Math.max(w / iw, h / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.drawImage(this.tatamiImg, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      }
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.04)");
      grad.addColorStop(1, "rgba(12, 8, 4, 0.52)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
    drawShogiBoard(ctx, frame, inner, cellW, cellH) {
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.58)";
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = "#c88e42";
      ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(frame.x, frame.y, frame.w, frame.h);
      ctx.clip();
      if (this.kayaImg.complete && this.kayaImg.naturalWidth > 0) {
        ctx.drawImage(this.kayaImg, frame.x, frame.y, frame.w, frame.h);
      } else {
        const grad = ctx.createLinearGradient(frame.x, frame.y, frame.x + frame.w, frame.y + frame.h);
        grad.addColorStop(0, "#e2b267");
        grad.addColorStop(1, "#c99142");
        ctx.fillStyle = grad;
        ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
      }
      ctx.fillStyle = "rgba(255, 232, 185, 0.14)";
      ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
      ctx.restore();
      ctx.strokeStyle = "#5a3514";
      ctx.lineWidth = 3;
      ctx.strokeRect(frame.x + 1.5, frame.y + 1.5, frame.w - 3, frame.h - 3);
      ctx.strokeStyle = "rgba(255, 235, 190, 0.45)";
      ctx.lineWidth = 1;
      ctx.strokeRect(frame.x + 3.5, frame.y + 3.5, frame.w - 7, frame.h - 7);
      ctx.strokeStyle = "#24180c";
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
      ctx.lineWidth = 2;
      ctx.strokeRect(inner.x, inner.y, inner.w, inner.h);
      ctx.fillStyle = "#24180c";
      const dotR = Math.max(2.4, cellW * 0.055);
      for (const r of [3, 6]) {
        for (const c of [3, 6]) {
          ctx.beginPath();
          ctx.arc(inner.x + c * cellW, inner.y + r * cellH, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      const coordSize = Math.max(9, Math.min(13, cellW * 0.22));
      ctx.font = `700 ${coordSize}px ${JP_FONT}`;
      ctx.fillStyle = "#3b2410";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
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
    drawCheckAura(ctx, state, inner, cellW, cellH, time) {
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 9; c++) {
          const p = state.grid[r][c];
          if (p && p.owner === state.turn && p.type === "K") {
            const disp = this.toDisplayRC(r, c);
            const pulse = 0.5 + 0.5 * Math.sin(time * 7);
            const cx = inner.x + (disp.dc + 0.5) * cellW;
            const cy = inner.y + (disp.dr + 0.5) * cellH;
            const grad = ctx.createRadialGradient(cx, cy, cellW * 0.1, cx, cy, cellW * 0.65);
            grad.addColorStop(0, `rgba(220, 20, 20, ${0.42 + pulse * 0.22})`);
            grad.addColorStop(1, "rgba(220, 20, 20, 0)");
            ctx.fillStyle = grad;
            ctx.fillRect(inner.x + disp.dc * cellW, inner.y + disp.dr * cellH, cellW, cellH);
            return;
          }
        }
      }
    }
    drawAdviceOverlay(ctx, adviceMoves, inner, cellW, cellH, time) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
      for (const adv of adviceMoves) {
        const m = adv.move;
        const toDisp = this.toDisplayRC(m.toR, m.toC);
        const tx = inner.x + (toDisp.dc + 0.5) * cellW;
        const ty = inner.y + (toDisp.dr + 0.5) * cellH;
        const isPrimary = adv.rank === 1;
        const radius = Math.min(cellW, cellH) * (isPrimary ? 0.42 : 0.35) + pulse * 1.6;
        if (m.kind === "move") {
          const fromDisp = this.toDisplayRC(m.fromR, m.fromC);
          const fx = inner.x + (fromDisp.dc + 0.5) * cellW;
          const fy = inner.y + (fromDisp.dr + 0.5) * cellH;
          ctx.save();
          ctx.strokeStyle = isPrimary ? "rgba(26, 115, 232, 0.72)" : "rgba(59, 130, 246, 0.45)";
          ctx.lineWidth = isPrimary ? 2.6 : 1.8;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(fx, fy, Math.min(cellW, cellH) * 0.22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        ctx.save();
        ctx.beginPath();
        ctx.arc(tx, ty, radius, 0, Math.PI * 2);
        ctx.fillStyle = isPrimary ? `rgba(26, 115, 232, ${0.22 + pulse * 0.1})` : "rgba(59, 130, 246, 0.16)";
        ctx.fill();
        ctx.lineWidth = isPrimary ? 3.2 : 2.2;
        ctx.strokeStyle = isPrimary ? "#1565d8" : "#3b82f6";
        ctx.stroke();
        if (isPrimary) {
          ctx.beginPath();
          ctx.arc(tx, ty, radius - 3, 0, Math.PI * 2);
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = "rgba(191, 219, 254, 0.85)";
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    drawPiece(ctx, piece, cx, cy, cellW, cellH, scale = 1) {
      const sizeFactor = piece.type === "K" ? 0.92 : piece.type === "R" || piece.type === "B" ? 0.9 : piece.type === "P" ? 0.8 : 0.85;
      const pw = cellW * sizeFactor * scale;
      const ph = cellH * sizeFactor * scale;
      ctx.save();
      ctx.translate(cx, cy);
      const shouldRotate = this.flipped ? piece.owner === "sente" : piece.owner === "gote";
      if (shouldRotate) {
        ctx.rotate(Math.PI);
      }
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
      ctx.save();
      ctx.shadowColor = "rgba(15, 8, 2, 0.45)";
      ctx.shadowBlur = 5;
      ctx.shadowOffsetX = 1.5;
      ctx.shadowOffsetY = 2.5;
      traceKoma();
      ctx.fillStyle = "#c49656";
      ctx.fill();
      ctx.restore();
      traceKoma(2);
      ctx.fillStyle = "#9a6d36";
      ctx.fill();
      traceKoma();
      const grad = ctx.createLinearGradient(0, topY, 0, botY);
      grad.addColorStop(0, "#fae6bc");
      grad.addColorStop(0.55, "#efd094");
      grad.addColorStop(1, "#d9b06a");
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "#6f481d";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      const entry = PIECE_KANJI[piece.type];
      const kanji = piece.promoted ? entry.promoted ?? entry.normal : piece.owner === "gote" && entry.goteNormal ? entry.goteNormal : entry.normal;
      const fontSize = Math.round(ph * 0.56);
      ctx.font = `700 ${fontSize}px ${JP_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = piece.promoted ? "#b91c1c" : "#1b120b";
      ctx.fillText(kanji, 0, ph * 0.06);
      ctx.restore();
    }
    drawKomadai(ctx, stand, slots, side, title, selectedHand, adviceMoves, headerH, time, isActiveTurn = false, advisedSide = "sente") {
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = "#4a2c16";
      ctx.fillRect(stand.x, stand.y, stand.w, stand.h);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(stand.x, stand.y, stand.w, stand.h);
      ctx.clip();
      if (this.komadaiImg.complete && this.komadaiImg.naturalWidth > 0) {
        ctx.drawImage(this.komadaiImg, stand.x, stand.y, stand.w, stand.h);
      } else {
        ctx.fillStyle = "#5b371c";
        ctx.fillRect(stand.x, stand.y, stand.w, stand.h);
      }
      ctx.restore();
      ctx.strokeStyle = isActiveTurn ? "#f4d28b" : "#2d180a";
      ctx.lineWidth = isActiveTurn ? 2.6 : 2.2;
      ctx.strokeRect(stand.x + 1, stand.y + 1, stand.w - 2, stand.h - 2);
      ctx.strokeStyle = isActiveTurn ? "rgba(244, 210, 139, 0.55)" : "rgba(240, 200, 140, 0.28)";
      ctx.lineWidth = 1;
      ctx.strokeRect(stand.x + 3.5, stand.y + 3.5, stand.w - 7, stand.h - 7);
      ctx.fillStyle = isActiveTurn ? "rgba(42, 26, 10, 0.72)" : "rgba(20, 11, 5, 0.55)";
      ctx.fillRect(stand.x + 2, stand.y + 2, stand.w - 4, headerH);
      const titleSize = Math.max(9.5, Math.min(12.5, stand.w * 0.085));
      ctx.font = `700 ${titleSize}px ${JP_FONT}`;
      ctx.fillStyle = isActiveTurn ? "#ffe6a8" : "#f3dfc0";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(title, stand.x + stand.w * 0.5, stand.y + 2 + headerH * 0.5, stand.w - 8);
      if (slots.length === 0) {
        ctx.font = `400 ${Math.max(10, titleSize - 1)}px ${JP_FONT}`;
        ctx.fillStyle = "rgba(243, 223, 192, 0.42)";
        ctx.fillText("\u306A\u3057", stand.x + stand.w * 0.5, stand.y + headerH + (stand.h - headerH) * 0.5);
        return;
      }
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
      for (const slot of slots) {
        const { x, y, w, h } = slot.rect;
        const isSelected = selectedHand !== null && selectedHand.side === side && selectedHand.pieceType === slot.pieceType;
        const isAdvisedDrop = side === advisedSide && adviceMoves.some(
          (a) => a.move.kind === "drop" && a.move.pieceType === slot.pieceType
        );
        if (isSelected) {
          ctx.fillStyle = "rgba(245, 180, 45, 0.35)";
          ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
          ctx.strokeStyle = "#f5b42d";
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
        }
        if (isAdvisedDrop) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.44 + pulse * 1.5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(26, 115, 232, 0.25)";
          ctx.fill();
          ctx.strokeStyle = "#3b82f6";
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
          isSelected ? 1.08 : 1
        );
        if (slot.count > 1) {
          const badgeR = Math.max(8, pieceDim * 0.2);
          const bx = x + w - badgeR - 3;
          const by = y + h - badgeR - 3;
          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fillStyle = "#8b1e1e";
          ctx.fill();
          ctx.strokeStyle = "#f6e4c1";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.font = `700 ${Math.round(badgeR * 1.25)}px sans-serif`;
          ctx.fillStyle = "#fff8ec";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(slot.count), bx, by + 0.5);
        }
      }
    }
  };

  // src/shogi/adviceReason.ts
  var PIECE_VALUE_SIMPLE = {
    K: 15e3,
    R: 1e3,
    B: 860,
    G: 580,
    S: 510,
    N: 360,
    L: 330,
    P: 100
  };
  function getPieceLabel(type, promoted) {
    const entry = PIECE_FULL_NAME[type];
    return promoted && entry.promoted ? entry.promoted : entry.normal;
  }
  function explainRecommendedMove(state, move, score, isMate = false) {
    const side = state.turn;
    const opp = opponent(side);
    const next = applyMove(state, move);
    const wasInCheck = isInCheck(state.grid, side);
    const givesCheck = isInCheck(next.grid, opp);
    if (givesCheck && isCheckmate(next)) {
      return "\u3053\u306E\u4E00\u624B\u3067\u76F8\u624B\u7389\u3092\u8A70\u307F\u306B\u8FFD\u3044\u8FBC\u3081\u307E\u3059";
    }
    if (isMate || score >= 9e4) {
      return "\u8A70\u307F\u7B4B\u306B\u5165\u308B\u6C7A\u3081\u624B\u3067\u3059\u3002\u78BA\u5B9F\u306B\u4ED5\u7559\u3081\u307E\u3057\u3087\u3046";
    }
    if (wasInCheck) {
      if (move.kind === "move" && move.captured) {
        const capName = getPieceLabel(move.captured.type, move.captured.promoted);
        return `\u738B\u624B\u3057\u3066\u304D\u305F${capName}\u3092\u53D6\u308A\u3001\u30D4\u30F3\u30C1\u3092\u5207\u308A\u629C\u3051\u307E\u3059`;
      }
      if (move.kind === "move" && move.piece.type === "K") {
        return "\u7389\u3092\u5B89\u5168\u306A\u4F4D\u7F6E\u3078\u9003\u304C\u3057\u3066\u738B\u624B\u3092\u56DE\u907F\u3057\u307E\u3059";
      }
      if (move.kind === "drop") {
        const pName = getPieceLabel(move.pieceType, false);
        return `${pName}\u3092\u5408\u99D2\u3057\u3066\u738B\u624B\u3092\u9632\u304E\u307E\u3059`;
      }
      return "\u738B\u624B\u3092\u9632\u304E\u3064\u3064\u53D7\u3051\u306E\u5F62\u3092\u6574\u3048\u307E\u3059";
    }
    if (givesCheck) {
      if (move.kind === "move" && move.captured) {
        const capName = getPieceLabel(move.captured.type, move.captured.promoted);
        return `${capName}\u3092\u53D6\u308A\u306A\u304C\u3089\u738B\u624B\u3092\u304B\u3051\u3001\u4E3B\u5C0E\u6A29\u3092\u63E1\u308A\u307E\u3059`;
      }
      if (move.kind === "move" && move.promote) {
        const promName = getPieceLabel(move.piece.type, true);
        return `${promName}\u306B\u6210\u3063\u3066\u738B\u624B\u3092\u304B\u3051\u3001\u76F8\u624B\u7389\u306B\u8FEB\u308A\u307E\u3059`;
      }
      if (move.kind === "drop") {
        const pName = getPieceLabel(move.pieceType, false);
        return `${pName}\u3092\u6253\u3063\u3066\u738B\u624B\u3092\u304B\u3051\u3001\u76F8\u624B\u306E\u53D7\u3051\u3092\u5F37\u5236\u3057\u307E\u3059`;
      }
      return "\u738B\u624B\u3092\u304B\u3051\u3066\u4E3B\u5C0E\u6A29\u3092\u63E1\u308A\u3001\u76F8\u624B\u7389\u3092\u8FFD\u3044\u8A70\u3081\u307E\u3059";
    }
    const enemyKing = findKing(next.grid, opp);
    const ownKing = findKing(next.grid, side);
    if (move.kind === "move") {
      const pName = getPieceLabel(move.piece.type, move.piece.promoted);
      const promName = getPieceLabel(move.piece.type, true);
      if (move.captured && move.promote) {
        const capName = getPieceLabel(move.captured.type, move.captured.promoted);
        return `${capName}\u3092\u53D6\u308A\u3064\u3064${promName}\u306B\u6210\u308A\u3001\u653B\u3081\u3092\u5F37\u5316\u3057\u307E\u3059`;
      }
      if (move.captured) {
        const capName = getPieceLabel(move.captured.type, move.captured.promoted);
        if (move.captured.type === "R" || move.captured.type === "B" || move.captured.promoted) {
          return `\u76F8\u624B\u306E\u5F37\u529B\u306A${capName}\u3092\u53D6\u3063\u3066\u5927\u304D\u304F\u99D2\u5F97\u3057\u307E\u3059`;
        }
        if (move.captured.type === "G" || move.captured.type === "S") {
          return `\u76F8\u624B\u306E${capName}\u3092\u53D6\u3063\u3066\u6226\u529B\u5DEE\u3092\u5E83\u3052\u307E\u3059`;
        }
        return `\u76F8\u624B\u306E${capName}\u3092\u53D6\u3063\u3066\u99D2\u5F97\u3068\u4E3B\u5C0E\u6A29\u3092\u72D9\u3044\u307E\u3059`;
      }
      if (move.promote) {
        if (move.piece.type === "R" || move.piece.type === "B") {
          return `${pName}\u3092${promName}\u306B\u6210\u3063\u3066\u653B\u3081\u306E\u5A01\u529B\u3092\u9AD8\u3081\u307E\u3059`;
        }
        if (move.piece.type === "P") {
          return "\u6B69\u3092\u300C\u3068\u91D1\u300D\u306B\u6210\u3063\u3066\u6575\u9663\u3078\u306E\u62E0\u70B9\u3092\u4F5C\u308A\u307E\u3059";
        }
        return `${pName}\u3092\u6210\u3063\u3066\u6226\u529B\u3092\u5F37\u5316\u3057\u3001\u6575\u9663\u3092\u5727\u8FEB\u3057\u307E\u3059`;
      }
      const movedVal = PIECE_VALUE_SIMPLE[move.piece.type] ?? 100;
      if (movedVal >= 360 && move.piece.type !== "K" && isSquareAttacked(state.grid, move.fromR, move.fromC, opp) && !isSquareAttacked(next.grid, move.toR, move.toC, opp)) {
        return `\u72D9\u308F\u308C\u3066\u3044\u305F${pName}\u3092\u5B89\u5168\u306A\u4F4D\u7F6E\u3078\u9003\u304C\u3057\u307E\u3059`;
      }
      if (move.piece.type === "P" && !move.piece.promoted) {
        if (side === "sente" && move.fromR === 6 && move.fromC === 2 && move.toR === 5 || side === "gote" && move.fromR === 2 && move.fromC === 6 && move.toR === 3) {
          return "\u89D2\u9053\u3092\u958B\u3051\u3066\u653B\u3081\u3068\u5B88\u308A\u306E\u5E45\u3092\u5E83\u3052\u307E\u3059";
        }
        if (side === "sente" && move.fromC === 7 && (move.toR === 5 || move.toR === 4) || side === "gote" && move.fromC === 1 && (move.toR === 3 || move.toR === 4)) {
          return "\u98DB\u8ECA\u5148\u306E\u6B69\u3092\u4F38\u3070\u3057\u3066\u653B\u3081\u306E\u5F62\u3092\u4F5C\u308A\u307E\u3059";
        }
        if (side === "sente" && move.fromR === 6 && move.fromC === 3 && move.toR === 5 || side === "gote" && move.fromR === 2 && move.fromC === 5 && move.toR === 3) {
          return "\u89D2\u9053\u3092\u6B62\u3081\u3066\u9663\u5F62\u3092\u6574\u3048\u3001\u843D\u3061\u7740\u3044\u305F\u5C55\u958B\u306B\u3057\u307E\u3059";
        }
      }
      if (move.piece.type === "R" && !move.piece.promoted && move.fromR === move.toR && (side === "sente" && move.fromR === 7 || side === "gote" && move.fromR === 1)) {
        return "\u98DB\u8ECA\u3092\u632F\u3063\u3066\u72D9\u3044\u306E\u7B4B\u304B\u3089\u653B\u3081\u308B\u69CB\u3048\u3092\u4F5C\u308A\u307E\u3059";
      }
      if (move.piece.type === "K") {
        const fromDistCenter = Math.abs(move.fromC - 4);
        const toDistCenter = Math.abs(move.toC - 4);
        if (toDistCenter > fromDistCenter) {
          return "\u7389\u3092\u56F2\u3044\u5BC4\u305B\u3066\u5B89\u5168\u306A\u4F4D\u7F6E\u3078\u79FB\u3057\u307E\u3059";
        }
        return "\u7389\u3092\u5B89\u5168\u306A\u4F4D\u7F6E\u3078\u52D5\u304B\u3057\u3066\u5B88\u308A\u3092\u6574\u3048\u307E\u3059";
      }
      if ((move.piece.type === "G" || move.piece.type === "S") && ownKing) {
        const distBefore = Math.max(Math.abs(move.fromR - ownKing[0]), Math.abs(move.fromC - ownKing[1]));
        const distAfter = Math.max(Math.abs(move.toR - ownKing[0]), Math.abs(move.toC - ownKing[1]));
        if (distAfter <= 2 && distAfter <= distBefore) {
          return `\u81EA\u7389\u306E\u8FD1\u304F\u3078${pName}\u3092\u5BC4\u305B\u3066\u5B88\u308A\u3092\u56FA\u3081\u307E\u3059`;
        }
      }
      if (enemyKing) {
        const distBefore = Math.abs(move.fromR - enemyKing[0]) + Math.abs(move.fromC - enemyKing[1]);
        const distAfter = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
        if (distAfter <= 3 && distAfter < distBefore) {
          return `\u76F8\u624B\u7389\u306E\u65B9\u9762\u3078${pName}\u3092\u9032\u3081\u3001\u653B\u3081\u306E\u5727\u529B\u3092\u9AD8\u3081\u307E\u3059`;
        }
      }
      if (score >= 450) {
        return `\u512A\u52E2\u3092\u5E83\u3052\u308B${pName}\u306E\u597D\u624B\u3067\u3059`;
      }
      return `${pName}\u3092\u6D3B\u7528\u3057\u3066\u9663\u5F62\u3092\u6574\u3048\u3001\u6B21\u306E\u653B\u3081\u306B\u5099\u3048\u307E\u3059`;
    }
    const dropName = getPieceLabel(move.pieceType, false);
    if (enemyKing) {
      const dist = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
      if (dist <= 2) {
        return `\u76F8\u624B\u7389\u306E\u8FD1\u304F\u306B${dropName}\u3092\u6253\u3061\u8FBC\u307F\u3001\u53B3\u3057\u304F\u653B\u3081\u7ACB\u3066\u307E\u3059`;
      }
    }
    if (ownKing) {
      const dist = Math.max(Math.abs(move.toR - ownKing[0]), Math.abs(move.toC - ownKing[1]));
      if (dist <= 2) {
        return `\u81EA\u7389\u306E\u8FD1\u304F\u306B${dropName}\u3092\u6253\u3063\u3066\u5B88\u308A\u3092\u56FA\u3081\u307E\u3059`;
      }
    }
    return `\u6301\u3061\u99D2\u306E${dropName}\u3092\u8981\u6240\u306B\u6253\u3061\u8FBC\u307F\u3001\u5C40\u9762\u3092\u512A\u4F4D\u306B\u9032\u3081\u307E\u3059`;
  }

  // src/shogi/ai.ts
  var PIECE_VALUE = {
    K: 15e3,
    R: 1020,
    B: 880,
    G: 580,
    S: 510,
    N: 360,
    L: 330,
    P: 100
  };
  var PROMOTED_VALUE = {
    K: 15e3,
    R: 1320,
    B: 1180,
    G: 580,
    S: 570,
    N: 550,
    L: 540,
    P: 530
  };
  var HAND_VALUE = {
    R: 1100,
    B: 950,
    G: 620,
    S: 550,
    N: 390,
    L: 350,
    P: 115
  };
  function getPieceValue(piece) {
    return piece.promoted ? PROMOTED_VALUE[piece.type] : PIECE_VALUE[piece.type];
  }
  function evaluateState(state) {
    let score = 0;
    const senteKing = findKing(state.grid, "sente");
    const goteKing = findKing(state.grid, "gote");
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        const p = state.grid[r][c];
        if (!p) continue;
        const sign = p.owner === "sente" ? 1 : -1;
        let val = getPieceValue(p);
        const adv = p.owner === "sente" ? 8 - r : r;
        const centerBonus = 4 - Math.abs(c - 4);
        if (p.type === "P" && !p.promoted) {
          val += adv * 8 + centerBonus * 3;
        } else if (p.type === "S" || p.type === "N" || p.type === "L") {
          val += adv * 6 + centerBonus * 4;
        } else if (p.type === "G" || p.promoted) {
          val += adv * 5 + centerBonus * 5;
        } else if (p.type === "R" || p.type === "B") {
          val += adv * 4 + centerBonus * 4;
        } else if (p.type === "K") {
          const backDist = p.owner === "sente" ? 8 - r : r;
          val -= backDist * 18;
          val += Math.abs(c - 4) * 6;
        }
        const ownKing = p.owner === "sente" ? senteKing : goteKing;
        if (ownKing && (p.type === "G" || p.type === "S") && !p.promoted) {
          const dist = Math.max(Math.abs(r - ownKing[0]), Math.abs(c - ownKing[1]));
          if (dist <= 2) {
            val += (3 - dist) * 14;
          }
        }
        const enemyKing = p.owner === "sente" ? goteKing : senteKing;
        if (enemyKing && p.type !== "K") {
          const dist = Math.abs(r - enemyKing[0]) + Math.abs(c - enemyKing[1]);
          if (dist <= 3) {
            val += (4 - dist) * (p.promoted ? 18 : 10);
          }
        }
        score += sign * val;
      }
    }
    for (const pt of HAND_ORDER) {
      const sCnt = state.hands.sente[pt];
      const gCnt = state.hands.gote[pt];
      if (sCnt > 0) score += sCnt * HAND_VALUE[pt];
      if (gCnt > 0) score -= gCnt * HAND_VALUE[pt];
    }
    return score;
  }
  function scoreMoveOrder(move, enemyKing) {
    let s = 0;
    if (move.kind === "move") {
      if (move.captured) {
        s += getPieceValue(move.captured) * 10 - getPieceValue(move.piece);
      }
      if (move.promote) {
        s += 450;
      }
    } else {
      s += HAND_VALUE[move.pieceType] * 0.4;
    }
    if (enemyKing) {
      const dist = Math.abs(move.toR - enemyKing[0]) + Math.abs(move.toC - enemyKing[1]);
      if (dist <= 2) s += (3 - dist) * 120;
    }
    return s;
  }
  function orderMoves(moves, state) {
    const enemyKing = findKing(state.grid, opponent(state.turn));
    return moves.map((m) => ({ m, s: scoreMoveOrder(m, enemyKing) })).sort((a, b) => b.s - a.s).map((x) => x.m);
  }
  var MATE_SCORE = 1e5;
  function alphaBeta(state, depth, alpha, beta, maximizing, ctx) {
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
  function chooseCpuMove(state, difficulty) {
    const moves = getAllLegalMoves(state);
    if (moves.length === 0) return null;
    if (moves.length === 1) return moves[0];
    const isMaximizing = state.turn === "sente";
    const ordered = orderMoves(moves, state);
    if (difficulty === "easy") {
      const scored = ordered.map((move) => {
        const next = applyMove(state, move);
        let sc = evaluateState(next);
        if (!isMaximizing) sc = -sc;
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
    const depth = difficulty === "normal" ? 2 : 3;
    const budgetMs = difficulty === "normal" ? 300 : 650;
    const ctx = {
      deadline: performance.now() + budgetMs,
      nodes: 0,
      aborted: false
    };
    let bestMove = ordered[0];
    let bestScore = isMaximizing ? -Infinity : Infinity;
    const topCandidates = [];
    for (let i = 0; i < ordered.length; i++) {
      const move = ordered[i];
      const next = applyMove(state, move);
      const val = alphaBeta(
        next,
        depth - 1,
        -Infinity,
        Infinity,
        !isMaximizing,
        ctx
      );
      if (ctx.aborted && i > 0) break;
      topCandidates.push({ move, score: val });
      if (isMaximizing ? val > bestScore : val < bestScore) {
        bestScore = val;
        bestMove = move;
      }
    }
    if (difficulty === "normal" && topCandidates.length > 1) {
      const nearBest = topCandidates.filter((c) => Math.abs(c.score - bestScore) <= 28);
      if (nearBest.length > 1) {
        return nearBest[Math.floor(Math.random() * nearBest.length)].move;
      }
    }
    return bestMove;
  }
  function computeAdviceMoves(state, side, maxCount = 3) {
    if (state.turn !== side) return [];
    const moves = getAllLegalMoves(state);
    if (moves.length === 0) return [];
    const isMaximizing = side === "sente";
    const ordered = orderMoves(moves, state);
    const ctx = {
      deadline: performance.now() + 260,
      nodes: 0,
      aborted: false
    };
    const results = [];
    for (let i = 0; i < ordered.length; i++) {
      const move = ordered[i];
      const next = applyMove(state, move);
      const val = alphaBeta(next, 1, -Infinity, Infinity, !isMaximizing, ctx);
      if (ctx.aborted && results.length >= 3) break;
      results.push({ move, score: isMaximizing ? val : -val });
    }
    results.sort((a, b) => b.score - a.score);
    const chosen = [];
    const usedTargets = /* @__PURE__ */ new Set();
    const bestScore = results[0]?.score ?? 0;
    for (const r of results) {
      if (chosen.length >= maxCount) break;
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
        reason: explainRecommendedMove(state, r.move, r.score, isMate)
      });
    }
    return chosen;
  }

  // src/shogi/deepAi.ts
  var EMPTY = 0;
  var P = 1;
  var L = 2;
  var N = 3;
  var S = 4;
  var G = 5;
  var B = 6;
  var R = 7;
  var K = 8;
  var PP = 9;
  var PL = 10;
  var PN = 11;
  var PS = 12;
  var PB = 14;
  var PR = 15;
  var BASE_TYPE_TO_CODE = {
    P,
    L,
    N,
    S,
    G,
    B,
    R,
    K
  };
  var PIECE_VAL = new Int16Array([
    0,
    // 0: empty
    90,
    // 1: P
    320,
    // 2: L
    400,
    // 3: N
    540,
    // 4: S
    600,
    // 5: G
    860,
    // 6: B
    1e3,
    // 7: R
    15e3,
    // 8: K
    540,
    // 9: +P
    540,
    // 10: +L
    540,
    // 11: +N
    540,
    // 12: +S
    0,
    // 13: unused
    1080,
    // 14: +B
    1320
    // 15: +R
  ]);
  var HAND_VAL = new Int16Array([
    0,
    105,
    // P
    350,
    // L
    435,
    // N
    585,
    // S
    645,
    // G
    930,
    // B
    1090
    // R
  ]);
  var PST_PAWN = new Int16Array([
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    48,
    48,
    52,
    54,
    56,
    54,
    52,
    50,
    48,
    38,
    40,
    46,
    48,
    50,
    48,
    46,
    44,
    38,
    26,
    28,
    36,
    38,
    42,
    38,
    36,
    36,
    26,
    14,
    18,
    28,
    28,
    32,
    28,
    26,
    32,
    14,
    6,
    10,
    24,
    18,
    24,
    18,
    16,
    26,
    6,
    0,
    2,
    4,
    4,
    4,
    4,
    4,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0
  ]);
  var PST_KING = new Int16Array([
    -90,
    -90,
    -90,
    -90,
    -90,
    -90,
    -90,
    -90,
    -90,
    -80,
    -80,
    -80,
    -80,
    -80,
    -80,
    -80,
    -80,
    -80,
    -70,
    -70,
    -70,
    -70,
    -70,
    -70,
    -70,
    -70,
    -70,
    -60,
    -60,
    -60,
    -60,
    -60,
    -60,
    -60,
    -60,
    -60,
    -50,
    -50,
    -50,
    -50,
    -50,
    -50,
    -50,
    -50,
    -50,
    -35,
    -35,
    -35,
    -40,
    -45,
    -40,
    -35,
    -35,
    -35,
    -15,
    -10,
    -8,
    -16,
    -22,
    -16,
    -8,
    -10,
    -15,
    5,
    28,
    22,
    8,
    -4,
    8,
    22,
    28,
    5,
    18,
    34,
    26,
    12,
    0,
    12,
    26,
    34,
    18
  ]);
  var PST_GOLD = new Int16Array([
    15,
    22,
    26,
    30,
    32,
    30,
    26,
    22,
    15,
    20,
    28,
    32,
    36,
    38,
    36,
    32,
    28,
    20,
    18,
    24,
    30,
    34,
    36,
    34,
    30,
    24,
    18,
    12,
    18,
    22,
    26,
    28,
    26,
    22,
    18,
    12,
    6,
    12,
    16,
    20,
    22,
    20,
    16,
    12,
    6,
    2,
    6,
    12,
    14,
    16,
    14,
    12,
    6,
    2,
    0,
    8,
    12,
    14,
    14,
    14,
    12,
    8,
    0,
    2,
    12,
    16,
    16,
    14,
    16,
    16,
    12,
    2,
    -4,
    4,
    8,
    10,
    6,
    10,
    8,
    4,
    -4
  ]);
  var PST_SILVER = new Int16Array([
    10,
    14,
    18,
    20,
    22,
    20,
    18,
    14,
    10,
    16,
    22,
    26,
    30,
    32,
    30,
    26,
    22,
    16,
    18,
    24,
    30,
    34,
    36,
    34,
    30,
    24,
    18,
    14,
    20,
    26,
    30,
    32,
    30,
    26,
    20,
    14,
    8,
    14,
    20,
    24,
    26,
    24,
    20,
    14,
    8,
    4,
    10,
    16,
    18,
    20,
    18,
    16,
    10,
    4,
    2,
    8,
    14,
    16,
    14,
    16,
    14,
    8,
    2,
    0,
    8,
    12,
    12,
    10,
    12,
    12,
    8,
    0,
    -6,
    0,
    4,
    4,
    2,
    4,
    4,
    0,
    -6
  ]);
  var PST_MAJOR = new Int16Array([
    24,
    28,
    32,
    34,
    36,
    34,
    32,
    28,
    24,
    26,
    34,
    38,
    40,
    42,
    40,
    38,
    34,
    26,
    22,
    30,
    36,
    38,
    40,
    38,
    36,
    30,
    22,
    16,
    22,
    28,
    32,
    34,
    32,
    28,
    22,
    16,
    10,
    16,
    22,
    26,
    28,
    26,
    22,
    16,
    10,
    6,
    12,
    16,
    20,
    22,
    20,
    16,
    12,
    6,
    4,
    8,
    12,
    14,
    16,
    14,
    12,
    8,
    4,
    2,
    8,
    10,
    10,
    12,
    10,
    10,
    8,
    2,
    0,
    4,
    6,
    6,
    6,
    6,
    6,
    4,
    0
  ]);
  var DROP_BASE = 81;
  function encodeBoardMove(fromSq, toSq, promote, capturedAbs, movedAbs) {
    return toSq | fromSq << 7 | promote << 14 | capturedAbs << 15 | movedAbs << 20;
  }
  function encodeDropMove(pieceCode, toSq) {
    return toSq | DROP_BASE + pieceCode << 7 | pieceCode << 20;
  }
  var Z_BOARD_LO = new Int32Array(81 * 32);
  var Z_BOARD_HI = new Int32Array(81 * 32);
  var Z_HAND_LO = new Int32Array(16 * 19);
  var Z_HAND_HI = new Int32Array(16 * 19);
  var Z_TURN_LO = 0;
  var Z_TURN_HI = 0;
  (function initZobrist() {
    let seed = 2654435769;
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
  var TT_SIZE = 65536;
  var TT_MASK = TT_SIZE - 1;
  var TT_EXACT = 1;
  var TT_ALPHA = 2;
  var TT_BETA = 3;
  var MATE_SCORE2 = 1e5;
  var MATE_THRESHOLD = 9e4;
  var MAX_PLY = 64;
  var FastBoard = class {
    grid = new Int8Array(81);
    hands = new Int8Array(16);
    // 1..7 sente, 9..15 gote
    turn = 1;
    // 1 = sente, -1 = gote
    senteKing = -1;
    goteKing = -1;
    hashLo = 0;
    hashHi = 0;
    loadFrom(state) {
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
          const signed = p.owner === "sente" ? code : -code;
          const sq = r * 9 + c;
          this.grid[sq] = signed;
          if (p.type === "K") {
            if (p.owner === "sente") this.senteKing = sq;
            else this.goteKing = sq;
          }
          const zIdx = sq * 32 + (signed + 16);
          this.hashLo ^= Z_BOARD_LO[zIdx];
          this.hashHi ^= Z_BOARD_HI[zIdx];
        }
      }
      const handMap = [
        ["P", P],
        ["L", L],
        ["N", N],
        ["S", S],
        ["G", G],
        ["B", B],
        ["R", R]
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
      this.turn = state.turn === "sente" ? 1 : -1;
      if (this.turn === -1) {
        this.hashLo ^= Z_TURN_LO;
        this.hashHi ^= Z_TURN_HI;
      }
    }
    xorBoard(sq, signedPiece) {
      const zIdx = sq * 32 + (signedPiece + 16);
      this.hashLo ^= Z_BOARD_LO[zIdx];
      this.hashHi ^= Z_BOARD_HI[zIdx];
    }
    xorHand(slot, count) {
      const hIdx = slot * 19 + Math.min(18, count);
      this.hashLo ^= Z_HAND_LO[hIdx];
      this.hashHi ^= Z_HAND_HI[hIdx];
    }
    makeMove(move) {
      const toSq = move & 127;
      const fromRaw = move >> 7 & 127;
      const side = this.turn;
      if (fromRaw > DROP_BASE) {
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
        const promote = move >> 14 & 1;
        const capAbs = move >> 15 & 31;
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
    unmakeMove(move) {
      this.turn = -this.turn;
      this.hashLo ^= Z_TURN_LO;
      this.hashHi ^= Z_TURN_HI;
      const side = this.turn;
      const toSq = move & 127;
      const fromRaw = move >> 7 & 127;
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
        const capAbs = move >> 15 & 31;
        const movedAbs = move >> 20 & 15;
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
    makeNullMove() {
      this.turn = -this.turn;
      this.hashLo ^= Z_TURN_LO;
      this.hashHi ^= Z_TURN_HI;
    }
    /** Fast reverse-lookup attack check: is `sq` attacked by `attacker` (1 or -1)? */
    isAttacked(sq, attacker) {
      const tr = sq / 9 | 0;
      const tc = sq % 9;
      const attDir = attacker === 1 ? -1 : 1;
      const backDir = -attDir;
      const grid = this.grid;
      const kr = tr + backDir * 2;
      if (kr >= 0 && kr < 9) {
        const knightSigned = attacker * N;
        if (tc > 0 && grid[kr * 9 + tc - 1] === knightSigned) return true;
        if (tc < 8 && grid[kr * 9 + tc + 1] === knightSigned) return true;
      }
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
          if (abs === G || abs >= PP && abs <= PS) {
            if (mr === attDir || mr === 0 && (mc === 1 || mc === -1) || mr === -attDir && mc === 0) {
              return true;
            }
          } else if (abs === S) {
            if (dr !== 0 && dc !== 0 || mr === attDir && mc === 0) return true;
          } else if (abs === P) {
            if (mr === attDir && mc === 0) return true;
          }
        }
      }
      const rook1 = attacker * R;
      const rook2 = attacker * PR;
      const lance = attacker * L;
      for (let nr = tr - 1; nr >= 0; nr--) {
        const p = grid[nr * 9 + tc];
        if (p !== 0) {
          if (p === rook1 || p === rook2 || backDir === -1 && p === lance) return true;
          break;
        }
      }
      for (let nr = tr + 1; nr < 9; nr++) {
        const p = grid[nr * 9 + tc];
        if (p !== 0) {
          if (p === rook1 || p === rook2 || backDir === 1 && p === lance) return true;
          break;
        }
      }
      for (let nc = tc - 1; nc >= 0; nc--) {
        const p = grid[tr * 9 + nc];
        if (p !== 0) {
          if (p === rook1 || p === rook2) return true;
          break;
        }
      }
      for (let nc = tc + 1; nc < 9; nc++) {
        const p = grid[tr * 9 + nc];
        if (p !== 0) {
          if (p === rook1 || p === rook2) return true;
          break;
        }
      }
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
    isInCheck(side) {
      const kSq = side === 1 ? this.senteKing : this.goteKing;
      if (kSq < 0) return false;
      return this.isAttacked(kSq, -side);
    }
    hasPawnOnFile(c, side) {
      const target = side * P;
      const grid = this.grid;
      for (let r = 0; r < 9; r++) {
        if (grid[r * 9 + c] === target) return true;
      }
      return false;
    }
    /** Generate pseudo-legal moves into `out` buffer starting at `offset`. Returns new end index. */
    generatePseudoMoves(out, offset, capturesOnly) {
      let idx = offset;
      const side = this.turn;
      const dir = side === 1 ? -1 : 1;
      const grid = this.grid;
      const pushBoardMove = (fromSq, toSq, movedAbs, capAbs) => {
        if (capturesOnly && capAbs === 0) {
          const fromR2 = fromSq / 9 | 0;
          const toR2 = toSq / 9 | 0;
          const canProm2 = movedAbs < 8 && movedAbs !== G && (side === 1 ? fromR2 <= 2 || toR2 <= 2 : fromR2 >= 6 || toR2 >= 6);
          if (!canProm2) return;
          out[idx++] = encodeBoardMove(fromSq, toSq, 1, capAbs, movedAbs);
          return;
        }
        const fromR = fromSq / 9 | 0;
        const toR = toSq / 9 | 0;
        const canProm = movedAbs < 8 && movedAbs !== G && (side === 1 ? fromR <= 2 || toR <= 2 : fromR >= 6 || toR >= 6);
        if (canProm) {
          const mustProm = (movedAbs === P || movedAbs === L) && (side === 1 ? toR === 0 : toR === 8) || movedAbs === N && (side === 1 ? toR <= 1 : toR >= 7);
          out[idx++] = encodeBoardMove(fromSq, toSq, 1, capAbs, movedAbs);
          if (!mustProm) {
            if (movedAbs !== R && movedAbs !== B && movedAbs !== P) {
              out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
            } else if (capturesOnly) {
            } else {
              out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
            }
          }
        } else {
          out[idx++] = encodeBoardMove(fromSq, toSq, 0, capAbs, movedAbs);
        }
      };
      const tryStep = (fromSq, r, c, dr, dc, movedAbs) => {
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
      const trySlide = (fromSq, r, c, dr, dc, movedAbs) => {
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
      for (let sq = 0; sq < 81; sq++) {
        const p = grid[sq];
        if (p === 0 || (p > 0 ? 1 : -1) !== side) continue;
        const abs = p > 0 ? p : -p;
        const r = sq / 9 | 0;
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
    hasAnyLegalMove(scratchBuf, offset) {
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
    evaluate() {
      let score = 0;
      const grid = this.grid;
      const sk = this.senteKing;
      const gk = this.goteKing;
      const skR = sk >= 0 ? sk / 9 | 0 : 8;
      const skC = sk >= 0 ? sk % 9 : 4;
      const gkR = gk >= 0 ? gk / 9 | 0 : 0;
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
            const adv = isSente ? 8 - (sq / 9 | 0) : sq / 9 | 0;
            val += adv * 6;
            break;
          }
        }
        const r = sq / 9 | 0;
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
      if (goteKingDef < 24 && senteHandPower > 0) score += Math.min(80, senteHandPower);
      if (senteKingDef < 24 && goteHandPower > 0) score -= Math.min(80, goteHandPower);
      score += this.turn * 12;
      return this.turn === 1 ? score : -score;
    }
    hasNonPawnMaterial(side) {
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
  };
  var DeepSearchSession = class {
    fb = new FastBoard();
    rootState;
    rootMoves = [];
    maxDepth;
    maxNodes;
    maxTimeMs;
    maxAdviceCount;
    // Transposition table
    ttKeyHi = new Int32Array(TT_SIZE);
    ttKeyLo = new Int32Array(TT_SIZE);
    ttDepth = new Int8Array(TT_SIZE);
    ttFlag = new Uint8Array(TT_SIZE);
    ttScore = new Int32Array(TT_SIZE);
    ttMove = new Int32Array(TT_SIZE);
    // Move buffers & ordering heuristics
    moveBuf = new Int32Array(MAX_PLY * 512);
    scoreBuf = new Int32Array(MAX_PLY * 512);
    killer1 = new Int32Array(MAX_PLY);
    killer2 = new Int32Array(MAX_PLY);
    history = new Int32Array(16 * 81);
    // Iterative deepening state
    currentDepth = 1;
    rootIdx = 0;
    rootAlpha = -Infinity;
    rootBestScore = -Infinity;
    completedDepth = 0;
    totalNodes = 0;
    startWallMs = 0;
    done = false;
    cancelled = false;
    // Per-slice limits
    sliceDeadline = 0;
    sliceNodeLimit = 0;
    sliceAborted = false;
    // Latest completed/best results
    latestAdvice = [];
    latestBestScore = 0;
    constructor(state, side, options = {}) {
      this.rootState = state;
      this.maxDepth = options.maxDepth ?? 6;
      this.maxNodes = options.maxNodes ?? 24e4;
      this.maxTimeMs = options.maxTimeMs ?? 2800;
      this.maxAdviceCount = options.maxAdviceCount ?? 3;
      this.fb.loadFrom(state);
      this.startWallMs = performance.now();
      if (state.turn !== side) {
        this.done = true;
        return;
      }
      const legalMoves = getAllLegalMoves(state);
      if (legalMoves.length === 0) {
        this.done = true;
        return;
      }
      for (const m of legalMoves) {
        let packed = 0;
        if (m.kind === "drop") {
          packed = encodeDropMove(BASE_TYPE_TO_CODE[m.pieceType], m.toR * 9 + m.toC);
        } else {
          const fromSq = m.fromR * 9 + m.fromC;
          const toSq = m.toR * 9 + m.toC;
          const movedAbs = BASE_TYPE_TO_CODE[m.piece.type] + (m.piece.promoted ? 8 : 0);
          const capAbs = m.captured ? BASE_TYPE_TO_CODE[m.captured.type] + (m.captured.promoted ? 8 : 0) : 0;
          packed = encodeBoardMove(fromSq, toSq, m.promote ? 1 : 0, capAbs, movedAbs);
        }
        this.rootMoves.push({
          packed,
          move: m,
          notation: formatMoveNotation(m, state),
          score: -Infinity
        });
      }
      const enemyKingSq = side === "sente" ? this.fb.goteKing : this.fb.senteKing;
      const ekR = enemyKingSq >= 0 ? enemyKingSq / 9 | 0 : 0;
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
            reason: explainRecommendedMove(state, this.rootMoves[0].move, 0, false)
          }
        ];
        this.completedDepth = 1;
        this.done = true;
      }
    }
    cancel() {
      this.cancelled = true;
      this.done = true;
    }
    isDone() {
      return this.done;
    }
    scoreMoveQuick(packed, ekR, ekC) {
      let s = 0;
      const capAbs = packed >> 15 & 31;
      const movedAbs = packed >> 20 & 15;
      const promote = packed >> 14 & 1;
      const toSq = packed & 127;
      if (capAbs > 0) s += PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs] + 2e4;
      if (promote) s += 8e3;
      const dist = Math.abs((toSq / 9 | 0) - ekR) + Math.abs(toSq % 9 - ekC);
      if (dist <= 2) s += (3 - dist) * 600;
      return s;
    }
    /** Advance search by one cooperative time/node slice. */
    stepChunk(timeBudgetMs = 14, nodeBudget = 7500) {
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
        if (this.rootIdx === 0) {
          this.rootAlpha = -MATE_SCORE2 * 2;
          this.rootBestScore = -MATE_SCORE2 * 2;
        }
        while (this.rootIdx < this.rootMoves.length) {
          const entry = this.rootMoves[this.rootIdx];
          this.fb.makeMove(entry.packed);
          let val;
          const depthLeft = this.currentDepth - 1;
          if (this.rootIdx === 0 || this.currentDepth <= 2) {
            val = -this.negamax(depthLeft, -MATE_SCORE2 * 2, -this.rootAlpha, 1, true);
          } else {
            val = -this.negamax(depthLeft, -(this.rootAlpha + 1), -this.rootAlpha, 1, true);
            if (!this.sliceAborted && val > this.rootAlpha) {
              val = -this.negamax(depthLeft, -MATE_SCORE2 * 2, -this.rootAlpha, 1, true);
            }
          }
          this.fb.unmakeMove(entry.packed);
          if (this.sliceAborted) {
            if (this.completedDepth >= 2 && (this.totalNodes >= this.maxNodes || performance.now() - this.startWallMs >= this.maxTimeMs)) {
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
          if (val >= MATE_THRESHOLD && this.rootIdx >= 1) {
            if (this.currentDepth >= 2) {
              this.completedDepth = this.currentDepth;
              this.finalizeDepthResults(this.rootIdx);
              this.done = true;
              return this.buildProgress();
            }
          }
          if (this.totalNodes >= this.sliceNodeLimit || performance.now() >= this.sliceDeadline) {
            if (this.completedDepth >= 2 && this.totalNodes >= this.maxNodes) {
              this.done = true;
            }
            return this.buildProgress();
          }
        }
        this.completedDepth = this.currentDepth;
        this.finalizeDepthResults(this.rootMoves.length);
        if (Math.abs(this.latestBestScore) >= MATE_THRESHOLD || this.currentDepth >= this.maxDepth || this.totalNodes >= this.maxNodes || performance.now() - this.startWallMs >= this.maxTimeMs) {
          this.done = true;
          break;
        }
        this.currentDepth++;
        this.rootIdx = 0;
        if (this.totalNodes >= this.sliceNodeLimit || performance.now() >= this.sliceDeadline) {
          break;
        }
      }
      return this.buildProgress();
    }
    finalizeDepthResults(evaluatedCount) {
      const slice = this.rootMoves.slice(0, evaluatedCount);
      slice.sort((a, b) => b.score - a.score);
      for (let i = 0; i < slice.length; i++) {
        this.rootMoves[i] = slice[i];
      }
      const best = this.rootMoves[0];
      if (!best) return;
      this.latestBestScore = best.score;
      const chosen = [];
      const usedTargets = /* @__PURE__ */ new Set();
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
          reason: explainRecommendedMove(this.rootState, r.move, r.score, isMate)
        });
      }
      this.latestAdvice = chosen;
    }
    buildProgress() {
      return {
        done: this.done,
        depth: this.completedDepth,
        nodes: this.totalNodes,
        bestMove: this.latestAdvice[0]?.move ?? this.rootMoves[0]?.move ?? null,
        adviceMoves: this.latestAdvice,
        bestScore: this.latestBestScore,
        isMate: this.latestBestScore >= MATE_THRESHOLD
      };
    }
    checkAbort() {
      if ((this.totalNodes & 255) === 0) {
        if (this.cancelled || this.totalNodes >= this.sliceNodeLimit || performance.now() >= this.sliceDeadline) {
          this.sliceAborted = true;
          return true;
        }
      }
      return this.sliceAborted;
    }
    negamax(depth, alpha, beta, ply, allowNull) {
      this.totalNodes++;
      if (this.checkAbort()) return 0;
      if (ply >= MAX_PLY - 1) {
        return this.fb.evaluate();
      }
      const side = this.fb.turn;
      const inCheck = this.fb.isInCheck(side);
      if (inCheck && ply < MAX_PLY - 8) {
        depth++;
      }
      if (depth <= 0) {
        return this.quiescence(alpha, beta, ply, 4);
      }
      const ttIdx = this.fb.hashLo & TT_MASK;
      let ttBestMove = 0;
      if (this.ttFlag[ttIdx] !== 0 && this.ttKeyHi[ttIdx] === this.fb.hashHi && this.ttKeyLo[ttIdx] === this.fb.hashLo) {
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
      if (allowNull && !inCheck && depth >= 3 && beta < MATE_THRESHOLD && this.fb.hasNonPawnMaterial(side)) {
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
      const k1 = this.killer1[ply];
      const k2 = this.killer2[ply];
      const enemyKingSq = side === 1 ? this.fb.goteKing : this.fb.senteKing;
      const ekR = enemyKingSq >= 0 ? enemyKingSq / 9 | 0 : 0;
      const ekC = enemyKingSq >= 0 ? enemyKingSq % 9 : 4;
      for (let i = bufStart; i < bufEnd; i++) {
        const m = this.moveBuf[i];
        let s = 0;
        if (m === ttBestMove) {
          s = 1e6;
        } else {
          const capAbs = m >> 15 & 31;
          const movedAbs = m >> 20 & 15;
          const promote = m >> 14 & 1;
          if (capAbs > 0) {
            s = 1e5 + PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs];
          }
          if (promote) s += 3e4;
          if (s === 0) {
            if (m === k1) s = 25e3;
            else if (m === k2) s = 24e3;
            else {
              const toSq = m & 127;
              s = this.history[movedAbs * 81 + toSq];
              const dist = Math.abs((toSq / 9 | 0) - ekR) + Math.abs(toSq % 9 - ekC);
              if (dist <= 2) s += (3 - dist) * 200;
            }
          }
        }
        this.scoreBuf[i] = s;
      }
      const origAlpha = alpha;
      let bestScore = -MATE_SCORE2 * 2;
      let bestMove = 0;
      let legalCount = 0;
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
        this.fb.makeMove(move);
        if (this.fb.isInCheck(side)) {
          this.fb.unmakeMove(move);
          continue;
        }
        const fromRaw = move >> 7 & 127;
        if (fromRaw === DROP_BASE + P) {
          const toSq = move & 127;
          const expectedSq = enemyKingSq + (side === 1 ? 9 : -9);
          if (toSq === expectedSq && this.fb.isInCheck(-side)) {
            if (!this.fb.hasAnyLegalMove(this.moveBuf, (ply + 1) * 512)) {
              this.fb.unmakeMove(move);
              continue;
            }
          }
        }
        legalCount++;
        const isQuiet = (move >> 15 & 31) === 0 && (move >> 14 & 1) === 0;
        let score;
        if (legalCount === 1) {
          score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
        } else {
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
              const movedAbs = move >> 20 & 15;
              const toSq = move & 127;
              const hIdx = movedAbs * 81 + toSq;
              this.history[hIdx] = Math.min(2e4, this.history[hIdx] + depth * depth);
            }
            break;
          }
        }
      }
      if (legalCount === 0) {
        return -MATE_SCORE2 + ply;
      }
      let storeScore = bestScore;
      if (storeScore > MATE_THRESHOLD) storeScore += ply;
      else if (storeScore < -MATE_THRESHOLD) storeScore -= ply;
      this.ttKeyHi[ttIdx] = this.fb.hashHi;
      this.ttKeyLo[ttIdx] = this.fb.hashLo;
      this.ttDepth[ttIdx] = depth;
      this.ttScore[ttIdx] = storeScore;
      this.ttMove[ttIdx] = bestMove;
      this.ttFlag[ttIdx] = bestScore <= origAlpha ? TT_ALPHA : bestScore >= beta ? TT_BETA : TT_EXACT;
      return bestScore;
    }
    quiescence(alpha, beta, ply, qDepth) {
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
        const capAbs = m >> 15 & 31;
        const movedAbs = m >> 20 & 15;
        const promote = m >> 14 & 1;
        this.scoreBuf[i] = PIECE_VAL[capAbs] * 16 - PIECE_VAL[movedAbs] + (promote ? 5e3 : 0);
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
        const capAbs = move >> 15 & 31;
        const promote = move >> 14 & 1;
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
  };
  function formatEvalLabel(score, isMate) {
    if (isMate || score >= MATE_THRESHOLD) return "\u8A70\u307F\u3042\u308A\uFF01";
    if (score <= -MATE_THRESHOLD) return "\u88AB\u8A70\u307F\u8B66\u6212";
    if (score >= 1200) return `\u52DD\u52E2 (+${score})`;
    if (score >= 550) return `\u512A\u52E2 (+${score})`;
    if (score >= 180) return `\u6709\u5229 (+${score})`;
    if (score > -180) return `\u4E92\u89D2 (${score >= 0 ? "+" : ""}${score})`;
    if (score > -550) return `\u3084\u3084\u4E0D\u5229 (${score})`;
    if (score > -1200) return `\u4E0D\u5229 (${score})`;
    return `\u52A3\u52E2 (${score})`;
  }

  // src/main.ts
  var DIFF_LABELS = {
    easy: "\u30A4\u30FC\u30B8\u30FC",
    normal: "\u30CE\u30FC\u30DE\u30EB",
    hard: "\u30CF\u30FC\u30C9"
  };
  function sideLabel(side) {
    return side === "sente" ? "\u5148\u624B" : "\u5F8C\u624B";
  }
  var ShogiGame = class {
    renderer;
    sound = new SoundManager();
    saveData = {
      wins: { easy: 0, normal: 0, hard: 0 },
      losses: { easy: 0, normal: 0, hard: 0 },
      muted: false,
      difficulty: "normal",
      playerSide: "sente",
      autoMove: false
    };
    screen = "title";
    gameMode = "cpu";
    difficulty = "normal";
    playerSide = "sente";
    history = [];
    historyIndex = 0;
    selectedSquare = null;
    selectedHand = null;
    legalMovesForSelection = [];
    pendingPromotionMoves = null;
    adviceActive = false;
    adviceMoves = [];
    // Strategy Mode (攻略モード) deep-search & auto-move state
    autoMove = false;
    deepSearch = null;
    deepSearching = false;
    searchDepth = 0;
    searchNodes = 0;
    evalScore = 0;
    isMateEval = false;
    shouldAutoExecute = false;
    winner = null;
    resultReason = "";
    cpuThinking = false;
    cpuDelayRemaining = 0;
    // Replay / Auto-play state
    replayAutoPlaying = false;
    replayTimer = 0;
    replaySpeed = 1;
    // 1x = 0.85s per move, 2x = 0.42s per move
    // Animation & loop state
    animation = null;
    elapsedTime = 0;
    paused = false;
    lastFrameMs = 0;
    cursor = null;
    lastGamepadPoll = 0;
    // DOM references
    canvas;
    titleOverlay;
    topHud;
    playBar;
    replayBar;
    advicePanel;
    advicePanelTitle;
    advicePanelStatus;
    adviceContent;
    adviceMoveText;
    adviceEvalText;
    adviceReasonText;
    adviceAltText;
    adviceEmpty;
    adviceEmptyText;
    btnAdvicePanelToggle;
    turnPill;
    moveCountText;
    lastKifuText;
    checkPill;
    diffPill;
    recordLine;
    btnMute;
    btnUndo;
    btnRedo;
    btnAdvice;
    btnAutoMove;
    btnModeStrategy;
    promoteModal;
    promoteDesc;
    promoteYesKanji;
    promoteNoKanji;
    resultModal;
    resultTitle;
    resultDesc;
    replaySlider;
    replayStatus;
    btnReplayAuto;
    btnReplaySpeed;
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.titleOverlay = document.getElementById("title-overlay");
      this.topHud = document.getElementById("top-hud");
      this.playBar = document.getElementById("play-bar");
      this.replayBar = document.getElementById("replay-bar");
      this.advicePanel = document.getElementById("advice-panel");
      this.advicePanelTitle = document.getElementById("advice-panel-title");
      this.advicePanelStatus = document.getElementById("advice-panel-status");
      this.adviceContent = document.getElementById("advice-content");
      this.adviceMoveText = document.getElementById("advice-move-text");
      this.adviceEvalText = document.getElementById("advice-eval-text");
      this.adviceReasonText = document.getElementById("advice-reason-text");
      this.adviceAltText = document.getElementById("advice-alt-text");
      this.adviceEmpty = document.getElementById("advice-empty");
      this.adviceEmptyText = document.getElementById("advice-empty-text");
      this.btnAdvicePanelToggle = document.getElementById("btn-advice-panel-toggle");
      this.turnPill = document.getElementById("turn-pill");
      this.moveCountText = document.getElementById("move-count-text");
      this.lastKifuText = document.getElementById("last-kifu-text");
      this.checkPill = document.getElementById("check-pill");
      this.diffPill = document.getElementById("diff-pill");
      this.recordLine = document.getElementById("record-line");
      this.btnMute = document.getElementById("btn-mute");
      this.btnUndo = document.getElementById("btn-undo");
      this.btnRedo = document.getElementById("btn-redo");
      this.btnAdvice = document.getElementById("btn-advice");
      this.btnAutoMove = document.getElementById("btn-auto-move");
      this.btnModeStrategy = document.getElementById("btn-mode-strategy");
      this.promoteModal = document.getElementById("promote-modal");
      this.promoteDesc = document.getElementById("promote-desc");
      this.promoteYesKanji = document.getElementById("promote-yes-kanji");
      this.promoteNoKanji = document.getElementById("promote-no-kanji");
      this.resultModal = document.getElementById("result-modal");
      this.resultTitle = document.getElementById("result-title");
      this.resultDesc = document.getElementById("result-desc");
      this.replaySlider = document.getElementById("replay-slider");
      this.replayStatus = document.getElementById("replay-status");
      this.btnReplayAuto = document.getElementById("btn-replay-auto");
      this.btnReplaySpeed = document.getElementById("btn-replay-speed");
      this.renderer = new ShogiRenderer(this.canvas);
      this.resetBoardHistory();
      this.bindEvents();
      this.handleResize();
      this.updateSelectionButtons();
      this.syncUI();
      this.registerWindowHandle();
      loadSaveData().then((data) => {
        this.saveData = data;
        this.difficulty = data.difficulty;
        this.playerSide = data.playerSide === "gote" ? "gote" : "sente";
        this.autoMove = Boolean(data.autoMove);
        this.sound.setMuted(data.muted);
        this.renderer.setFlipped(this.playerSide === "gote");
        this.updateSelectionButtons();
        this.syncUI();
      });
      this.lastFrameMs = performance.now();
      requestAnimationFrame(this.loop);
    }
    get currentState() {
      return this.history[this.historyIndex].state;
    }
    get cpuSide() {
      return opponent(this.playerSide);
    }
    get minUndoIndex() {
      return this.gameMode === "cpu" && this.playerSide === "gote" ? 1 : 0;
    }
    cancelDeepSearch() {
      if (this.deepSearch) {
        this.deepSearch.cancel();
        this.deepSearch = null;
      }
      this.deepSearching = false;
      this.shouldAutoExecute = false;
    }
    startDeepSearch(allowAutoExecute) {
      this.cancelDeepSearch();
      if (this.screen !== "playing" || this.gameMode !== "strategy" || this.currentState.turn !== this.playerSide) {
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
        maxNodes: 32e4,
        maxTimeMs: 3200,
        maxAdviceCount: 3
      });
      this.deepSearching = !this.deepSearch.isDone();
      if (this.deepSearch.isDone()) {
        const prog = this.deepSearch.stepChunk(1, 1);
        this.applyDeepSearchProgress(prog);
      }
    }
    applyDeepSearchProgress(prog) {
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
        if (shouldAuto && this.screen === "playing" && this.currentState.turn === this.playerSide && prog.bestMove) {
          this.commitMove(prog.bestMove, true);
        }
      } else {
        this.syncUI();
      }
    }
    isHumanControlledTurn() {
      if (this.gameMode === "strategy") return true;
      return this.currentState.turn === this.playerSide;
    }
    resetBoardHistory() {
      const initial = createInitialState();
      this.history = [{ state: initial, move: null, notation: "\u958B\u59CB\u5C40\u9762" }];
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
      this.resultReason = "";
      this.cpuThinking = false;
      this.cpuDelayRemaining = 0;
      this.replayAutoPlaying = false;
      this.replayTimer = 0;
      this.animation = null;
    }
    clearSelection() {
      this.selectedSquare = null;
      this.selectedHand = null;
      this.legalMovesForSelection = [];
    }
    syncAdvicePanelRect() {
      const rect = this.renderer.getLayout().advicePanel;
      this.advicePanel.style.left = `${rect.x}px`;
      this.advicePanel.style.top = `${rect.y}px`;
      this.advicePanel.style.width = `${rect.w}px`;
      this.advicePanel.style.height = `${rect.h}px`;
    }
    bindEvents() {
      window.addEventListener("resize", this.handleResize);
      const unlockOnce = () => {
        this.sound.unlock();
        window.removeEventListener("pointerdown", unlockOnce);
        window.removeEventListener("keydown", unlockOnce);
      };
      window.addEventListener("pointerdown", unlockOnce, { passive: true });
      window.addEventListener("keydown", unlockOnce, { passive: true });
      this.canvas.addEventListener("pointerdown", (e) => {
        this.sound.unlock();
        if (this.screen !== "playing" || this.cpuThinking || this.pendingPromotionMoves) return;
        if (!this.isHumanControlledTurn()) return;
        const rect = this.canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const hit = this.renderer.hitTest(px, py);
        if (!hit) {
          this.clearSelection();
          return;
        }
        if (hit.kind === "hand") {
          this.onSelectHand(hit.side, hit.pieceType);
        } else {
          this.onSelectSquare(hit.r, hit.c);
        }
      });
      document.querySelectorAll(".diff-btn[data-diff]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sound.unlock();
          this.sound.play("click");
          const diff = btn.dataset.diff;
          if (diff === "easy" || diff === "normal" || diff === "hard") {
            this.gameMode = "cpu";
            this.difficulty = diff;
            this.saveData.difficulty = diff;
            persistSaveData(this.saveData);
            this.updateSelectionButtons();
          }
        });
      });
      this.btnModeStrategy.addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.gameMode = "strategy";
        this.updateSelectionButtons();
      });
      document.querySelectorAll(".side-btn[data-side]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.sound.unlock();
          this.sound.play("click");
          const side = btn.dataset.side;
          if (side === "sente" || side === "gote") {
            this.setPlayerSide(side);
          }
        });
      });
      document.getElementById("btn-start").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        if (this.gameMode === "strategy") {
          this.startStrategyMode(this.playerSide);
        } else {
          this.startMatch(this.difficulty, this.playerSide);
        }
      });
      this.btnMute.addEventListener("click", () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        this.saveData.muted = muted;
        persistSaveData(this.saveData);
        this.syncUI();
      });
      document.getElementById("btn-top-title").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.returnToTitle();
      });
      this.btnUndo.addEventListener("click", () => {
        this.sound.unlock();
        this.undo();
      });
      this.btnRedo.addEventListener("click", () => {
        this.sound.unlock();
        this.redo();
      });
      this.btnAdvice.addEventListener("click", () => {
        this.sound.unlock();
        this.toggleAdvice();
      });
      this.btnAdvicePanelToggle.addEventListener("click", () => {
        this.sound.unlock();
        this.toggleAdvice();
      });
      this.btnAutoMove.addEventListener("click", () => {
        this.sound.unlock();
        this.toggleAutoMove();
      });
      document.getElementById("btn-resign").addEventListener("click", () => {
        this.sound.unlock();
        this.resign();
      });
      document.getElementById("btn-promote-yes").addEventListener("click", () => {
        if (!this.pendingPromotionMoves) return;
        const move = this.pendingPromotionMoves.promote;
        this.pendingPromotionMoves = null;
        this.promoteModal.classList.add("hidden");
        this.commitMove(move, true);
      });
      document.getElementById("btn-promote-no").addEventListener("click", () => {
        if (!this.pendingPromotionMoves) return;
        const move = this.pendingPromotionMoves.unpromote;
        this.pendingPromotionMoves = null;
        this.promoteModal.classList.add("hidden");
        this.commitMove(move, true);
      });
      document.getElementById("btn-enter-replay").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.enterReplay();
      });
      document.getElementById("btn-rematch").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        if (this.gameMode === "strategy") {
          this.startStrategyMode(this.playerSide);
        } else {
          this.startMatch(this.difficulty, this.playerSide);
        }
      });
      document.getElementById("btn-result-title").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.returnToTitle();
      });
      this.replaySlider.addEventListener("input", () => {
        this.replayAutoPlaying = false;
        this.setReplayIndex(Number(this.replaySlider.value), false);
      });
      document.getElementById("btn-replay-prev").addEventListener("click", () => {
        this.sound.unlock();
        this.replayAutoPlaying = false;
        this.setReplayIndex(this.historyIndex - 1, true);
      });
      document.getElementById("btn-replay-next").addEventListener("click", () => {
        this.sound.unlock();
        this.replayAutoPlaying = false;
        this.setReplayIndex(this.historyIndex + 1, true);
      });
      this.btnReplayAuto.addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.toggleAutoReplay();
      });
      this.btnReplaySpeed.addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.replaySpeed = this.replaySpeed === 1 ? 2 : 1;
        this.syncUI();
      });
      document.getElementById("btn-replay-title").addEventListener("click", () => {
        this.sound.unlock();
        this.sound.play("click");
        this.returnToTitle();
      });
      window.addEventListener("keydown", this.handleKeyDown);
    }
    handleResize = () => {
      this.renderer.resize(window.innerWidth, window.innerHeight);
      this.syncAdvicePanelRect();
    };
    handleKeyDown = (e) => {
      if (this.screen === "title") {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (this.gameMode === "strategy") {
            this.startStrategyMode(this.playerSide);
          } else {
            this.startMatch(this.difficulty, this.playerSide);
          }
        }
        return;
      }
      if (this.screen === "replay") {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          this.replayAutoPlaying = false;
          this.setReplayIndex(this.historyIndex - 1, true);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          this.replayAutoPlaying = false;
          this.setReplayIndex(this.historyIndex + 1, true);
        } else if (e.key === " ") {
          e.preventDefault();
          this.toggleAutoReplay();
        }
        return;
      }
      if (this.screen !== "playing" || this.cpuThinking || this.pendingPromotionMoves) return;
      if (e.key === "z" || e.key === "Z") {
        this.undo();
        return;
      }
      if (e.key === "y" || e.key === "Y") {
        this.redo();
        return;
      }
      if (e.key === "h" || e.key === "H") {
        this.toggleAdvice();
        return;
      }
      if (e.key === "Escape") {
        this.clearSelection();
        this.cursor = null;
        return;
      }
      const dirSign = this.playerSide === "gote" ? -1 : 1;
      const moveCursor = (dr, dc) => {
        if (!this.cursor) {
          this.cursor = this.playerSide === "gote" ? { r: 2, c: 4 } : { r: 6, c: 4 };
        } else {
          this.cursor = {
            r: (this.cursor.r + dr * dirSign + 9) % 9,
            c: (this.cursor.c + dc * dirSign + 9) % 9
          };
        }
      };
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        e.preventDefault();
        moveCursor(-1, 0);
      } else if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
        e.preventDefault();
        moveCursor(1, 0);
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        e.preventDefault();
        moveCursor(0, -1);
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        e.preventDefault();
        moveCursor(0, 1);
      } else if ((e.key === "Enter" || e.key === " ") && this.cursor) {
        e.preventDefault();
        this.onSelectSquare(this.cursor.r, this.cursor.c);
      }
    };
    updateSelectionButtons() {
      document.querySelectorAll(".diff-btn[data-diff]").forEach((btn) => {
        btn.classList.toggle("selected", this.gameMode === "cpu" && btn.dataset.diff === this.difficulty);
      });
      this.btnModeStrategy.classList.toggle("selected", this.gameMode === "strategy");
      document.querySelectorAll(".side-btn[data-side]").forEach((btn) => {
        btn.classList.toggle("selected", btn.dataset.side === this.playerSide);
      });
    }
    setPlayerSide(side) {
      this.playerSide = side;
      this.saveData.playerSide = side;
      persistSaveData(this.saveData);
      this.renderer.setFlipped(side === "gote");
      this.updateSelectionButtons();
      this.syncUI();
    }
    startMatch(diff, side) {
      this.gameMode = "cpu";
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
      this.renderer.setFlipped(this.playerSide === "gote");
      this.resetBoardHistory();
      this.screen = "playing";
      this.adviceActive = false;
      this.adviceMoves = [];
      this.cursor = null;
      if (this.playerSide === "gote") {
        this.cpuThinking = true;
        this.cpuDelayRemaining = 0.38;
      }
      this.updateSelectionButtons();
      this.syncAdvicePanelRect();
      this.syncUI();
    }
    startStrategyMode(side) {
      this.gameMode = "strategy";
      if (side) {
        this.playerSide = side;
        this.saveData.playerSide = side;
        persistSaveData(this.saveData);
      }
      this.renderer.setFlipped(this.playerSide === "gote");
      this.resetBoardHistory();
      this.screen = "playing";
      this.adviceActive = true;
      this.adviceMoves = [];
      this.cursor = null;
      this.updateSelectionButtons();
      this.syncAdvicePanelRect();
      if (this.currentState.turn === this.playerSide) {
        this.startDeepSearch(true);
      }
      this.syncUI();
    }
    returnToTitle() {
      this.screen = "title";
      this.cpuThinking = false;
      this.cpuDelayRemaining = 0;
      this.cancelDeepSearch();
      this.replayAutoPlaying = false;
      this.pendingPromotionMoves = null;
      this.clearSelection();
      this.syncUI();
    }
    onSelectHand(side, pieceType) {
      if (side !== this.currentState.turn) return;
      if (this.gameMode === "cpu" && side !== this.playerSide) return;
      if (this.currentState.hands[side][pieceType] <= 0) return;
      if (this.selectedHand && this.selectedHand.side === side && this.selectedHand.pieceType === pieceType) {
        this.clearSelection();
        this.sound.play("click", 0.5);
        return;
      }
      this.selectedSquare = null;
      this.selectedHand = { side, pieceType };
      this.legalMovesForSelection = getLegalDropsForPiece(this.currentState, pieceType);
      this.sound.play("click", 0.6);
    }
    onSelectSquare(r, c) {
      const matching = this.legalMovesForSelection.filter((m) => m.toR === r && m.toC === c);
      if (matching.length > 0) {
        if (matching.length === 2 && matching[0].kind === "move" && matching[1].kind === "move") {
          const prom = matching.find((m) => m.kind === "move" && m.promote);
          const unprom = matching.find((m) => m.kind === "move" && !m.promote);
          this.openPromotionModal(prom, unprom);
          return;
        }
        this.commitMove(matching[0], true);
        return;
      }
      const piece = this.currentState.grid[r][c];
      if (piece && piece.owner === this.currentState.turn) {
        if (this.selectedSquare && this.selectedSquare.r === r && this.selectedSquare.c === c) {
          this.clearSelection();
          this.sound.play("click", 0.5);
        } else {
          this.selectedHand = null;
          this.selectedSquare = { r, c };
          this.legalMovesForSelection = getLegalMovesForSquare(this.currentState, r, c);
          this.sound.play("click", 0.6);
        }
        return;
      }
      this.clearSelection();
    }
    openPromotionModal(promote, unpromote) {
      this.pendingPromotionMoves = { promote, unpromote };
      const pType = promote.piece.type;
      this.promoteYesKanji.textContent = PIECE_KANJI[pType].promoted ?? PIECE_KANJI[pType].normal;
      this.promoteNoKanji.textContent = PIECE_KANJI[pType].normal;
      const full = PIECE_FULL_NAME[pType];
      this.promoteDesc.textContent = `${full.normal}\u3092${full.promoted ?? full.normal}\u306B\u6210\u308A\u307E\u3059\u304B\uFF1F`;
      this.promoteModal.classList.remove("hidden");
    }
    startMoveAnimation(move) {
      const dest = this.renderer.getSquareCenter(move.toR, move.toC);
      let from = dest;
      const piece = move.kind === "move" ? {
        type: move.piece.type,
        owner: move.piece.owner,
        promoted: move.piece.promoted || move.promote
      } : { type: move.pieceType, owner: move.owner, promoted: false };
      if (move.kind === "move") {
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
        duration: 0.16
      };
    }
    commitMove(move, animate) {
      this.cancelDeepSearch();
      const prevState = this.currentState;
      const nextState = applyMove(prevState, move);
      const notation = formatMoveNotation(move, prevState);
      if (this.historyIndex < this.history.length - 1) {
        this.history = this.history.slice(0, this.historyIndex + 1);
      }
      this.history.push({ state: nextState, move, notation });
      this.historyIndex = this.history.length - 1;
      this.clearSelection();
      if (animate) {
        this.startMoveAnimation(move);
      }
      const givesCheck = isInCheck(nextState.grid, nextState.turn);
      if (givesCheck) {
        this.sound.play("check", 0.92);
      } else if (move.kind === "move" && move.promote) {
        this.sound.play("promote", 0.88);
      } else if (move.kind === "move" && move.captured) {
        this.sound.play("capture", 0.9);
      } else {
        this.sound.play("place", 0.85);
      }
      if (isCheckmate(nextState)) {
        const winSide = prevState.turn;
        const winName = sideLabel(winSide);
        const isPlayerWin = winSide === this.playerSide;
        if (this.gameMode === "strategy") {
          this.finishMatch(winSide, `\u8A70\u307F\u306B\u3088\u308A${winName}\u306E\u52DD\u5229\u3067\u3059`);
        } else {
          this.finishMatch(
            winSide,
            isPlayerWin ? `\u898B\u4E8B\uFF01\u8A70\u307F\u306B\u3088\u308A${winName}\uFF08\u3042\u306A\u305F\uFF09\u306E\u52DD\u5229\u3067\u3059` : `\u8A70\u307F\u306B\u3088\u308A${winName}\uFF08CPU\uFF09\u306E\u52DD\u5229\u3067\u3059`
          );
        }
        return;
      }
      if (this.gameMode === "strategy") {
        this.cpuThinking = false;
        if (nextState.turn !== this.playerSide) {
          this.adviceMoves = [];
        } else {
          this.startDeepSearch(true);
        }
      } else {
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
    refreshCpuModeAdvice() {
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
    executeCpuTurn() {
      if (this.screen !== "playing" || this.gameMode !== "cpu" || this.currentState.turn !== this.cpuSide) {
        this.cpuThinking = false;
        return;
      }
      const move = chooseCpuMove(this.currentState, this.difficulty);
      this.cpuThinking = false;
      if (!move) {
        this.finishMatch(
          this.playerSide,
          `${sideLabel(this.cpuSide)}\u306B\u5408\u6CD5\u624B\u304C\u306A\u304F\u3001${sideLabel(this.playerSide)}\u306E\u52DD\u5229\u3067\u3059`
        );
        return;
      }
      this.commitMove(move, true);
    }
    finishMatch(winner, reason) {
      this.winner = winner;
      this.resultReason = reason;
      this.cpuThinking = false;
      this.cpuDelayRemaining = 0;
      this.cancelDeepSearch();
      this.adviceMoves = [];
      this.screen = "gameover";
      if (this.gameMode === "cpu") {
        if (winner === this.playerSide) {
          this.saveData.wins[this.difficulty] += 1;
        } else {
          this.saveData.losses[this.difficulty] += 1;
        }
        persistSaveData(this.saveData);
      }
      if (winner === this.playerSide) {
        this.sound.play("win", 0.85);
      } else {
        this.sound.play("lose", 0.82);
      }
      this.syncUI();
    }
    resign() {
      if (this.screen !== "playing") return;
      if (this.gameMode === "strategy") {
        const winner = opponent(this.currentState.turn);
        const loserLabel = sideLabel(this.currentState.turn);
        this.finishMatch(winner, `${loserLabel}\u304C\u6295\u4E86\u3057\u307E\u3057\u305F\u3002\u632F\u308A\u8FD4\u308A\u3067\u5BFE\u5C40\u3092\u78BA\u8A8D\u3067\u304D\u307E\u3059`);
      } else {
        this.finishMatch(this.cpuSide, "\u6295\u4E86\u3057\u307E\u3057\u305F\u3002\u632F\u308A\u8FD4\u308A\u3067\u5BFE\u5C40\u3092\u78BA\u8A8D\u3067\u304D\u307E\u3059");
      }
    }
    undo() {
      if (this.screen !== "playing" || this.pendingPromotionMoves || this.historyIndex <= this.minUndoIndex) {
        return;
      }
      this.cpuThinking = false;
      this.cpuDelayRemaining = 0;
      this.cancelDeepSearch();
      if (this.gameMode === "strategy") {
        this.historyIndex = Math.max(0, this.historyIndex - 1);
      } else if (this.currentState.turn === this.playerSide && this.historyIndex - 2 >= this.minUndoIndex) {
        this.historyIndex -= 2;
      } else {
        this.historyIndex = Math.max(this.minUndoIndex, this.historyIndex - 1);
      }
      this.clearSelection();
      this.animation = null;
      this.sound.play("click", 0.7);
      if (this.gameMode === "strategy") {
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
    redo() {
      if (this.screen !== "playing" || this.cpuThinking || this.pendingPromotionMoves || this.historyIndex >= this.history.length - 1) {
        return;
      }
      this.cancelDeepSearch();
      if (this.gameMode === "strategy") {
        this.historyIndex += 1;
      } else if (this.historyIndex + 2 <= this.history.length - 1) {
        this.historyIndex += 2;
      } else {
        this.historyIndex += 1;
      }
      this.clearSelection();
      this.animation = null;
      this.sound.play("click", 0.7);
      if (this.gameMode === "strategy") {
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
    toggleAdvice() {
      if (this.screen !== "playing") return;
      this.adviceActive = !this.adviceActive;
      this.sound.play("click", 0.75);
      if (this.gameMode === "strategy") {
        if (this.adviceActive && this.currentState.turn === this.playerSide && !this.deepSearching && this.adviceMoves.length === 0) {
          this.startDeepSearch(false);
        }
      } else if (this.adviceActive && this.currentState.turn === this.playerSide && !this.cpuThinking) {
        this.refreshCpuModeAdvice();
      } else {
        this.adviceMoves = [];
      }
      this.syncUI();
    }
    setAutoMove(on) {
      this.autoMove = on;
      this.saveData.autoMove = on;
      persistSaveData(this.saveData);
      if (this.screen === "playing" && this.gameMode === "strategy" && this.currentState.turn === this.playerSide) {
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
    toggleAutoMove() {
      this.sound.play("click", 0.75);
      this.setAutoMove(!this.autoMove);
    }
    enterReplay() {
      this.screen = "replay";
      this.cancelDeepSearch();
      this.replayAutoPlaying = false;
      this.replayTimer = 0;
      this.clearSelection();
      this.adviceMoves = [];
      this.replaySlider.max = String(this.history.length - 1);
      this.replaySlider.value = String(this.historyIndex);
      this.syncUI();
    }
    setReplayIndex(index, withSound = false) {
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
            chk ? "check" : entry.move.kind === "move" && entry.move.captured ? "capture" : "place",
            0.75
          );
        }
      } else {
        this.animation = null;
        if (withSound) this.sound.play("click", 0.5);
      }
      this.syncUI();
    }
    toggleAutoReplay() {
      if (this.screen !== "replay") return;
      if (!this.replayAutoPlaying && this.historyIndex >= this.history.length - 1) {
        this.historyIndex = 0;
        this.replaySlider.value = "0";
        this.animation = null;
      }
      this.replayAutoPlaying = !this.replayAutoPlaying;
      this.replayTimer = 0;
      this.syncUI();
    }
    syncAdvicePanel() {
      const isPlaying = this.screen === "playing";
      const isStrategy = this.gameMode === "strategy";
      const isPlayerTurn = this.currentState.turn === this.playerSide;
      this.advicePanel.classList.toggle("hidden", !isPlaying);
      if (!isPlaying) return;
      this.advicePanel.classList.toggle("mode-strategy", isStrategy);
      this.advicePanelTitle.innerHTML = isStrategy ? '<span class="blue-dot"></span>\u653B\u7565\u30A2\u30C9\u30D0\u30A4\u30B9' : '<span class="blue-dot"></span>\u30A2\u30C9\u30D0\u30A4\u30B9\u6B04';
      const best = this.adviceMoves[0];
      const alt = this.adviceMoves[1];
      if (isStrategy && !isPlayerTurn) {
        const oppName = sideLabel(opponent(this.playerSide));
        this.advicePanelStatus.textContent = "\u76F8\u624B\u624B\u756A";
        this.advicePanelStatus.className = "advice-status";
        this.adviceContent.classList.add("hidden");
        this.adviceEmpty.classList.remove("hidden");
        this.adviceEmptyText.textContent = `${oppName}\uFF08\u76F8\u624B\uFF09\u3092\u624B\u52D5\u3067\u52D5\u304B\u3057\u3066\u304F\u3060\u3055\u3044\u3002\u76E4\u9762\u3068\u5DE6\u5074\u306E\u6301\u3061\u99D2\u3092\u64CD\u4F5C\u3067\u304D\u307E\u3059\u3002`;
        this.btnAdvicePanelToggle.classList.add("hidden");
        return;
      }
      if (!isStrategy && this.cpuThinking) {
        const oppName = sideLabel(this.cpuSide);
        this.advicePanelStatus.textContent = "\u5F85\u6A5F\u4E2D";
        this.advicePanelStatus.className = "advice-status";
        this.adviceContent.classList.add("hidden");
        this.adviceEmpty.classList.remove("hidden");
        this.adviceEmptyText.textContent = `${oppName}\uFF08CPU\uFF09\u304C\u601D\u8003\u4E2D\u3067\u3059\u2026`;
        this.btnAdvicePanelToggle.classList.add("hidden");
        return;
      }
      if (!isStrategy && !this.adviceActive) {
        this.advicePanelStatus.textContent = "OFF";
        this.advicePanelStatus.className = "advice-status";
        this.adviceContent.classList.add("hidden");
        this.adviceEmpty.classList.remove("hidden");
        this.adviceEmptyText.textContent = "\u304A\u3059\u3059\u3081\u306E\u624B\u3068\u7406\u7531\u3092\u3053\u3053\u306B\u8868\u793A\u3057\u307E\u3059";
        this.btnAdvicePanelToggle.classList.remove("hidden");
        return;
      }
      if (isStrategy && this.deepSearching && !best) {
        this.advicePanelStatus.textContent = `\u89E3\u6790\u4E2D \u6DF1\u5EA6${Math.max(1, this.searchDepth)}`;
        this.advicePanelStatus.className = "advice-status thinking";
        this.adviceContent.classList.add("hidden");
        this.adviceEmpty.classList.remove("hidden");
        this.adviceEmptyText.textContent = "\u6700\u5584\u624B\u3092\u6DF1\u8AAD\u307F\u89E3\u6790\u3057\u3066\u3044\u307E\u3059\u2026";
        this.btnAdvicePanelToggle.classList.add("hidden");
        return;
      }
      if (best) {
        if (isStrategy) {
          this.advicePanelStatus.textContent = this.deepSearching ? `\u6DF1\u5EA6${Math.max(1, this.searchDepth)} \u89E3\u6790\u4E2D` : `\u6DF1\u5EA6${Math.max(1, this.searchDepth)} \u5B8C\u4E86`;
          this.advicePanelStatus.className = this.deepSearching ? "advice-status thinking" : "advice-status active";
        } else {
          this.advicePanelStatus.textContent = "\u8868\u793A\u4E2D";
          this.advicePanelStatus.className = "advice-status active";
        }
        this.adviceEmpty.classList.add("hidden");
        this.adviceContent.classList.remove("hidden");
        const notation = best.notation ?? formatMoveNotation(best.move, this.currentState);
        this.adviceMoveText.textContent = `\u63A8\u5968 ${notation}`;
        this.adviceEvalText.textContent = formatEvalLabel(best.score, Boolean(best.isMate));
        this.adviceReasonText.textContent = best.reason ?? "\u5C40\u9762\u3092\u6709\u5229\u306B\u9032\u3081\u308B\u597D\u624B\u3067\u3059";
        if (alt) {
          const altNotation = alt.notation ?? formatMoveNotation(alt.move, this.currentState);
          const altReason = alt.reason ? `\uFF08${alt.reason}\uFF09` : "";
          this.adviceAltText.textContent = `\u6B21\u5584 ${altNotation}${altReason}`;
          this.adviceAltText.classList.remove("hidden");
        } else {
          this.adviceAltText.classList.add("hidden");
        }
        return;
      }
      this.advicePanelStatus.textContent = "\u5F85\u6A5F\u4E2D";
      this.advicePanelStatus.className = "advice-status";
      this.adviceContent.classList.add("hidden");
      this.adviceEmpty.classList.remove("hidden");
      this.adviceEmptyText.textContent = "\u5019\u88DC\u624B\u3092\u89E3\u6790\u3057\u3066\u3044\u307E\u3059\u2026";
      this.btnAdvicePanelToggle.classList.add("hidden");
    }
    syncUI() {
      const isTitle = this.screen === "title";
      const isPlaying = this.screen === "playing";
      const isGameOver = this.screen === "gameover";
      const isReplay = this.screen === "replay";
      const isStrategy = this.gameMode === "strategy";
      const mySideName = sideLabel(this.playerSide);
      const oppSideName = sideLabel(opponent(this.playerSide));
      this.titleOverlay.classList.toggle("hidden", !isTitle);
      this.topHud.classList.toggle("hidden", isTitle);
      this.playBar.classList.toggle("hidden", !isPlaying);
      this.replayBar.classList.toggle("hidden", !isReplay);
      this.resultModal.classList.toggle("hidden", !isGameOver);
      const totalWins = this.saveData.wins.easy + this.saveData.wins.normal + this.saveData.wins.hard;
      const totalLosses = this.saveData.losses.easy + this.saveData.losses.normal + this.saveData.losses.hard;
      this.recordLine.textContent = `CPU\u5BFE\u6226\u901A\u7B97\uFF1A${totalWins}\u52DD ${totalLosses}\u6557`;
      const sideBadge = this.playerSide === "sente" ? "\u5148\u653B" : "\u5F8C\u653B";
      this.diffPill.textContent = isStrategy ? `\u653B\u7565\u30FB${sideBadge}` : `${DIFF_LABELS[this.difficulty]}\u30FB${sideBadge}`;
      this.diffPill.classList.toggle("mode-strategy", isStrategy);
      this.btnMute.textContent = this.sound.isMuted() ? "\u97F3 OFF" : "\u97F3 ON";
      const entry = this.history[this.historyIndex];
      this.moveCountText.textContent = `${this.historyIndex}\u624B\u76EE`;
      this.lastKifuText.textContent = entry.move ? entry.notation : "";
      if (isReplay) {
        this.turnPill.textContent = "\u632F\u308A\u8FD4\u308A\u30E2\u30FC\u30C9";
        this.turnPill.className = "hud-pill turn-sente";
      } else if (isStrategy) {
        if (this.currentState.turn === this.playerSide) {
          if (this.deepSearching) {
            this.turnPill.textContent = `${mySideName} \u601D\u8003\u4E2D\u2026 \u6DF1\u5EA6${Math.max(1, this.searchDepth)}`;
            this.turnPill.className = "hud-pill turn-sente thinking-pulse";
          } else {
            this.turnPill.textContent = `${mySideName}\uFF08\u81EA\u5206\u30FB\u652F\u63F4\uFF09\u306E\u756A`;
            this.turnPill.className = "hud-pill turn-sente";
          }
        } else {
          this.turnPill.textContent = `${oppSideName}\uFF08\u76F8\u624B\u30FB\u624B\u52D5\uFF09\u306E\u756A`;
          this.turnPill.className = "hud-pill turn-gote";
        }
      } else if (this.cpuThinking) {
        this.turnPill.textContent = `${oppSideName}\uFF08CPU\uFF09\u601D\u8003\u4E2D\u2026`;
        this.turnPill.className = "hud-pill turn-gote";
      } else if (this.currentState.turn === this.playerSide) {
        this.turnPill.textContent = `${mySideName}\uFF08\u3042\u306A\u305F\uFF09\u306E\u756A`;
        this.turnPill.className = "hud-pill turn-sente";
      } else {
        this.turnPill.textContent = `${oppSideName}\uFF08CPU\uFF09\u306E\u756A`;
        this.turnPill.className = "hud-pill turn-gote";
      }
      const inCheck = isInCheck(this.currentState.grid, this.currentState.turn);
      this.checkPill.classList.toggle("hidden", !inCheck || isTitle);
      this.btnUndo.disabled = this.historyIndex <= this.minUndoIndex || Boolean(this.pendingPromotionMoves);
      this.btnRedo.disabled = this.historyIndex >= this.history.length - 1 || this.cpuThinking || Boolean(this.pendingPromotionMoves);
      this.btnAdvice.classList.toggle("advice-active", this.adviceActive);
      this.btnAutoMove.classList.toggle("hidden", !isStrategy);
      this.btnAutoMove.classList.toggle("auto-active", this.autoMove);
      this.btnAutoMove.textContent = this.autoMove ? "\u30AA\u30FC\u30C8\u79FB\u52D5 ON" : "\u30AA\u30FC\u30C8\u79FB\u52D5 OFF";
      this.syncAdvicePanel();
      if (isGameOver) {
        const modeLabel = isStrategy ? "\u653B\u7565\u30E2\u30FC\u30C9" : DIFF_LABELS[this.difficulty];
        this.resultTitle.textContent = isStrategy ? this.winner === "sente" ? "\u5148\u624B\u306E\u52DD\u5229\uFF01" : "\u5F8C\u624B\u306E\u52DD\u5229\uFF01" : this.winner === this.playerSide ? "\u52DD\u5229\uFF01" : "\u6557\u5317\u2026";
        this.resultDesc.textContent = `${this.resultReason}\uFF08\u5168${this.history.length - 1}\u624B\u30FB${modeLabel}\uFF09`;
      }
      if (isReplay) {
        const maxIdx = this.history.length - 1;
        this.replaySlider.max = String(maxIdx);
        this.replaySlider.value = String(this.historyIndex);
        this.replayStatus.textContent = `${this.historyIndex} / ${maxIdx}\u624B`;
        this.btnReplayAuto.textContent = this.replayAutoPlaying ? "\u23F8 \u4E00\u6642\u505C\u6B62" : "\u25B6 \u30AA\u30FC\u30C8\u518D\u751F";
        this.btnReplaySpeed.textContent = `\u901F\u5EA6 ${this.replaySpeed}x`;
      }
    }
    pollGamepad(nowMs) {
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
      if (this.screen === "title" && btnA) {
        this.lastGamepadPoll = nowMs;
        if (this.gameMode === "strategy") {
          this.startStrategyMode(this.playerSide);
        } else {
          this.startMatch(this.difficulty, this.playerSide);
        }
        return;
      }
      if (this.screen === "playing" && !this.cpuThinking && !this.pendingPromotionMoves && this.isHumanControlledTurn()) {
        const dirSign = this.playerSide === "gote" ? -1 : 1;
        if (dUp || dDown || dLeft || dRight) {
          this.lastGamepadPoll = nowMs;
          if (!this.cursor) {
            this.cursor = this.playerSide === "gote" ? { r: 2, c: 4 } : { r: 6, c: 4 };
          }
          this.cursor = {
            r: (this.cursor.r + (dDown ? 1 : dUp ? -1 : 0) * dirSign + 9) % 9,
            c: (this.cursor.c + (dRight ? 1 : dLeft ? -1 : 0) * dirSign + 9) % 9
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
    step(dt) {
      if (this.paused) return;
      this.elapsedTime += dt;
      if (this.animation) {
        this.animation.elapsed += dt;
        if (this.animation.elapsed >= this.animation.duration) {
          this.animation = null;
        }
      }
      if (this.screen === "playing" && this.gameMode === "cpu" && this.cpuThinking) {
        this.cpuDelayRemaining -= dt;
        if (this.cpuDelayRemaining <= 0) {
          this.executeCpuTurn();
        }
      }
      if (this.screen === "playing" && this.gameMode === "strategy" && this.deepSearch && !this.deepSearch.isDone() && !this.pendingPromotionMoves) {
        const prog = this.deepSearch.stepChunk(14, 7500);
        this.applyDeepSearchProgress(prog);
      }
      if (this.screen === "replay" && this.replayAutoPlaying) {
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
    renderFrame() {
      const seen = /* @__PURE__ */ new Set();
      const legalTargets = [];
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
        adviceActive: this.adviceActive && this.screen === "playing",
        cursor: this.cursor,
        animation: this.animation,
        time: this.elapsedTime,
        isReplay: this.screen === "replay",
        gameMode: this.gameMode
      });
    }
    loop = (nowMs) => {
      const dt = Math.min(0.1, Math.max(0, (nowMs - this.lastFrameMs) / 1e3));
      this.lastFrameMs = nowMs;
      this.pollGamepad(nowMs);
      this.step(dt);
      this.renderFrame();
      requestAnimationFrame(this.loop);
    };
    getGameHandleState() {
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
        adviceNotation: best?.notation ?? "",
        adviceReason: best?.reason ?? "",
        historyLength: this.history.length,
        historyIndex: this.historyIndex,
        replayAutoPlaying: this.replayAutoPlaying,
        cpuThinking: this.cpuThinking,
        autoMove: this.autoMove,
        deepSearching: this.deepSearching,
        searchDepth: this.searchDepth,
        evalScore: this.evalScore
      };
    }
    registerWindowHandle() {
      const self = this;
      const handle = {
        get state() {
          return self.getGameHandleState();
        },
        sim(seconds) {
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
        setPlayerSide(side) {
          self.setPlayerSide(side);
        },
        startMatch(diff, side) {
          self.startMatch(diff, side);
        },
        startStrategyMode(side) {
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
        setAutoMove(on) {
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
        setReplayIndex(index) {
          self.setReplayIndex(index, false);
        },
        toggleAutoReplay() {
          self.toggleAutoReplay();
        },
        resign() {
          self.resign();
        },
        makePlayerMove(fromR, fromC, toR, toC, promote = false) {
          if (self.screen !== "playing" || !self.isHumanControlledTurn() || self.cpuThinking) {
            return false;
          }
          const legal = getLegalMovesForSquare(self.currentState, fromR, fromC);
          const found = legal.find((m) => m.toR === toR && m.toC === toC && m.promote === promote) ?? legal.find((m) => m.toR === toR && m.toC === toC);
          if (!found) return false;
          self.commitMove(found, true);
          return true;
        }
      };
      window.game = handle;
    }
  };
  window.addEventListener("DOMContentLoaded", () => {
    new ShogiGame();
  });
})();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL2F1ZGlvLnRzIiwgIi4uL3NyYy9wbGF0Zm9ybS50cyIsICIuLi9zcmMvc2hvZ2kvcnVsZXMudHMiLCAiLi4vc3JjL3JlbmRlcmVyLnRzIiwgIi4uL3NyYy9zaG9naS9hZHZpY2VSZWFzb24udHMiLCAiLi4vc3JjL3Nob2dpL2FpLnRzIiwgIi4uL3NyYy9zaG9naS9kZWVwQWkudHMiLCAiLi4vc3JjL21haW4udHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImV4cG9ydCB0eXBlIFNmeE5hbWUgPVxuICB8ICdwbGFjZSdcbiAgfCAnY2FwdHVyZSdcbiAgfCAncHJvbW90ZSdcbiAgfCAnY2hlY2snXG4gIHwgJ2NsaWNrJ1xuICB8ICd3aW4nXG4gIHwgJ2xvc2UnO1xuXG5jb25zdCBTRlhfRklMRVM6IFJlY29yZDxTZnhOYW1lLCBzdHJpbmc+ID0ge1xuICBwbGFjZTogJ2Fzc2V0cy9hdWRpby9rb21hX3BsYWNlLndhdicsXG4gIGNhcHR1cmU6ICdhc3NldHMvYXVkaW8va29tYV9jYXB0dXJlLndhdicsXG4gIHByb21vdGU6ICdhc3NldHMvYXVkaW8va29tYV9wcm9tb3RlLndhdicsXG4gIGNoZWNrOiAnYXNzZXRzL2F1ZGlvL2tvbWFfY2hlY2sud2F2JyxcbiAgY2xpY2s6ICdhc3NldHMvYXVkaW8vdWlfY2xpY2sud2F2JyxcbiAgd2luOiAnYXNzZXRzL2F1ZGlvL21hdGNoX3dpbi53YXYnLFxuICBsb3NlOiAnYXNzZXRzL2F1ZGlvL21hdGNoX2xvc2Uud2F2Jyxcbn07XG5cbmNvbnN0IEJHTV9GSUxFID0gJ2Fzc2V0cy9hdWRpby9iZ21fc2hvZ2kubXAzJztcblxuZXhwb3J0IGNsYXNzIFNvdW5kTWFuYWdlciB7XG4gIHByaXZhdGUgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBidWZmZXJzID0gbmV3IE1hcDxTZnhOYW1lLCBBdWRpb0J1ZmZlcj4oKTtcbiAgcHJpdmF0ZSBiZ21FbDogSFRNTEF1ZGlvRWxlbWVudCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIG11dGVkID0gZmFsc2U7XG4gIHByaXZhdGUgdW5sb2NrZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBsb2FkaW5nU3RhcnRlZCA9IGZhbHNlO1xuXG4gIHB1YmxpYyBpc011dGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLm11dGVkO1xuICB9XG5cbiAgcHVibGljIHNldE11dGVkKG11dGU6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLm11dGVkID0gbXV0ZTtcbiAgICBpZiAodGhpcy5iZ21FbCkge1xuICAgICAgdGhpcy5iZ21FbC5tdXRlZCA9IG11dGU7XG4gICAgICBpZiAoIW11dGUgJiYgdGhpcy51bmxvY2tlZCAmJiB0aGlzLmJnbUVsLnBhdXNlZCkge1xuICAgICAgICB0aGlzLmJnbUVsLnBsYXkoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHRvZ2dsZU11dGUoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5zZXRNdXRlZCghdGhpcy5tdXRlZCk7XG4gICAgcmV0dXJuIHRoaXMubXV0ZWQ7XG4gIH1cblxuICBwdWJsaWMgdW5sb2NrKCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5jdHgpIHtcbiAgICAgIGNvbnN0IEF1ZGlvQ3R4ID1cbiAgICAgICAgd2luZG93LkF1ZGlvQ29udGV4dCB8fFxuICAgICAgICAod2luZG93IGFzIHVua25vd24gYXMgeyB3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0IH0pLndlYmtpdEF1ZGlvQ29udGV4dDtcbiAgICAgIGlmIChBdWRpb0N0eCkge1xuICAgICAgICB0aGlzLmN0eCA9IG5ldyBBdWRpb0N0eCgpO1xuICAgICAgfVxuICAgIH1cbiAgICBpZiAodGhpcy5jdHggJiYgdGhpcy5jdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB0aGlzLmN0eC5yZXN1bWUoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIGlmICghdGhpcy5sb2FkaW5nU3RhcnRlZCkge1xuICAgICAgdGhpcy5sb2FkaW5nU3RhcnRlZCA9IHRydWU7XG4gICAgICB0aGlzLnByZWxvYWRTZngoKTtcbiAgICAgIHRoaXMuaW5pdEJnbSgpO1xuICAgIH1cbiAgICB0aGlzLnVubG9ja2VkID0gdHJ1ZTtcbiAgICBpZiAodGhpcy5iZ21FbCAmJiAhdGhpcy5tdXRlZCAmJiB0aGlzLmJnbUVsLnBhdXNlZCkge1xuICAgICAgdGhpcy5iZ21FbC5wbGF5KCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgaW5pdEJnbSgpOiB2b2lkIHtcbiAgICBjb25zdCBhdWRpbyA9IG5ldyBBdWRpbyhCR01fRklMRSk7XG4gICAgYXVkaW8ubG9vcCA9IHRydWU7XG4gICAgYXVkaW8udm9sdW1lID0gMC4yNDtcbiAgICBhdWRpby5tdXRlZCA9IHRoaXMubXV0ZWQ7XG4gICAgdGhpcy5iZ21FbCA9IGF1ZGlvO1xuICAgIGlmICghdGhpcy5tdXRlZCkge1xuICAgICAgYXVkaW8ucGxheSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHByZWxvYWRTZngoKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmN0eCkgcmV0dXJuO1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuY3R4O1xuICAgIChPYmplY3Qua2V5cyhTRlhfRklMRVMpIGFzIFNmeE5hbWVbXSkuZm9yRWFjaCgobmFtZSkgPT4ge1xuICAgICAgZmV0Y2goU0ZYX0ZJTEVTW25hbWVdKVxuICAgICAgICAudGhlbigocmVzKSA9PiAocmVzLm9rID8gcmVzLmFycmF5QnVmZmVyKCkgOiBQcm9taXNlLnJlamVjdCgpKSlcbiAgICAgICAgLnRoZW4oKGJ1ZikgPT4gY3R4LmRlY29kZUF1ZGlvRGF0YShidWYpKVxuICAgICAgICAudGhlbigoZGVjb2RlZCkgPT4ge1xuICAgICAgICAgIHRoaXMuYnVmZmVycy5zZXQobmFtZSwgZGVjb2RlZCk7XG4gICAgICAgIH0pXG4gICAgICAgIC5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfSk7XG4gIH1cblxuICBwdWJsaWMgcGxheShuYW1lOiBTZnhOYW1lLCB2b2x1bWUgPSAwLjg1KTogdm9pZCB7XG4gICAgaWYgKHRoaXMubXV0ZWQgfHwgIXRoaXMudW5sb2NrZWQgfHwgIXRoaXMuY3R4KSByZXR1cm47XG4gICAgaWYgKHRoaXMuY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdGhpcy5jdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgICBjb25zdCBidWZmZXIgPSB0aGlzLmJ1ZmZlcnMuZ2V0KG5hbWUpO1xuICAgIGlmICghYnVmZmVyKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHNyYyA9IHRoaXMuY3R4LmNyZWF0ZUJ1ZmZlclNvdXJjZSgpO1xuICAgICAgc3JjLmJ1ZmZlciA9IGJ1ZmZlcjtcbiAgICAgIC8vIFN1YnRsZSBuYXR1cmFsIHBpdGNoIHZhcmlhbmNlIGZvciB3b29kZW4gcGllY2UgY2xhY2tzXG4gICAgICBpZiAobmFtZSA9PT0gJ3BsYWNlJyB8fCBuYW1lID09PSAnY2FwdHVyZScpIHtcbiAgICAgICAgc3JjLnBsYXliYWNrUmF0ZS52YWx1ZSA9IDAuOTYgKyBNYXRoLnJhbmRvbSgpICogMC4wODtcbiAgICAgIH1cbiAgICAgIGNvbnN0IGdhaW4gPSB0aGlzLmN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBnYWluLmdhaW4udmFsdWUgPSB2b2x1bWU7XG4gICAgICBzcmMuY29ubmVjdChnYWluKTtcbiAgICAgIGdhaW4uY29ubmVjdCh0aGlzLmN0eC5kZXN0aW5hdGlvbik7XG4gICAgICBzcmMuc3RhcnQoMCk7XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBJZ25vcmUgdHJhbnNpZW50IHBsYXliYWNrIGVycm9yc1xuICAgIH1cbiAgfVxufVxuIiwgImltcG9ydCB7IFNhdmVEYXRhIH0gZnJvbSAnLi90eXBlcyc7XG5cbmNvbnN0IFNUT1JBR0VfS0VZID0gJ3Rha3VtaV9zaG9naV9zYXZlX3YxJztcblxuY29uc3QgREVGQVVMVF9TQVZFOiBTYXZlRGF0YSA9IHtcbiAgd2luczogeyBlYXN5OiAwLCBub3JtYWw6IDAsIGhhcmQ6IDAgfSxcbiAgbG9zc2VzOiB7IGVhc3k6IDAsIG5vcm1hbDogMCwgaGFyZDogMCB9LFxuICBtdXRlZDogZmFsc2UsXG4gIGRpZmZpY3VsdHk6ICdub3JtYWwnLFxuICBwbGF5ZXJTaWRlOiAnc2VudGUnLFxuICBhdXRvTW92ZTogZmFsc2UsXG59O1xuXG5jb25zdCBtZW1GYWxsYmFjayA9IG5ldyBNYXA8c3RyaW5nLCBzdHJpbmc+KCk7XG5cbmZ1bmN0aW9uIHdpdGhUaW1lb3V0PFQ+KHByb21pc2U6IFByb21pc2U8VD4sIG1zOiBudW1iZXIsIGZhbGxiYWNrOiBUKTogUHJvbWlzZTxUPiB7XG4gIHJldHVybiBuZXcgUHJvbWlzZSgocmVzb2x2ZSkgPT4ge1xuICAgIGxldCBzZXR0bGVkID0gZmFsc2U7XG4gICAgY29uc3QgdGltZXIgPSB3aW5kb3cuc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICBpZiAoIXNldHRsZWQpIHtcbiAgICAgICAgc2V0dGxlZCA9IHRydWU7XG4gICAgICAgIHJlc29sdmUoZmFsbGJhY2spO1xuICAgICAgfVxuICAgIH0sIG1zKTtcbiAgICBwcm9taXNlXG4gICAgICAudGhlbigodmFsKSA9PiB7XG4gICAgICAgIGlmICghc2V0dGxlZCkge1xuICAgICAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICAgIHJlc29sdmUodmFsKTtcbiAgICAgICAgfVxuICAgICAgfSlcbiAgICAgIC5jYXRjaCgoKSA9PiB7XG4gICAgICAgIGlmICghc2V0dGxlZCkge1xuICAgICAgICAgIHNldHRsZWQgPSB0cnVlO1xuICAgICAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGltZXIpO1xuICAgICAgICAgIHJlc29sdmUoZmFsbGJhY2spO1xuICAgICAgICB9XG4gICAgICB9KTtcbiAgfSk7XG59XG5cbmZ1bmN0aW9uIG1lcmdlU2F2ZShyYXc6IHVua25vd24pOiBTYXZlRGF0YSB7XG4gIGlmICghcmF3IHx8IHR5cGVvZiByYXcgIT09ICdvYmplY3QnKSB7XG4gICAgcmV0dXJuIHN0cnVjdHVyZWRDbG9uZShERUZBVUxUX1NBVkUpO1xuICB9XG4gIGNvbnN0IG9iaiA9IHJhdyBhcyBQYXJ0aWFsPFNhdmVEYXRhPjtcbiAgcmV0dXJuIHtcbiAgICB3aW5zOiB7XG4gICAgICBlYXN5OiBOdW1iZXIob2JqLndpbnM/LmVhc3kpIHx8IDAsXG4gICAgICBub3JtYWw6IE51bWJlcihvYmoud2lucz8ubm9ybWFsKSB8fCAwLFxuICAgICAgaGFyZDogTnVtYmVyKG9iai53aW5zPy5oYXJkKSB8fCAwLFxuICAgIH0sXG4gICAgbG9zc2VzOiB7XG4gICAgICBlYXN5OiBOdW1iZXIob2JqLmxvc3Nlcz8uZWFzeSkgfHwgMCxcbiAgICAgIG5vcm1hbDogTnVtYmVyKG9iai5sb3NzZXM/Lm5vcm1hbCkgfHwgMCxcbiAgICAgIGhhcmQ6IE51bWJlcihvYmoubG9zc2VzPy5oYXJkKSB8fCAwLFxuICAgIH0sXG4gICAgbXV0ZWQ6IEJvb2xlYW4ob2JqLm11dGVkKSxcbiAgICBkaWZmaWN1bHR5OlxuICAgICAgb2JqLmRpZmZpY3VsdHkgPT09ICdlYXN5JyB8fCBvYmouZGlmZmljdWx0eSA9PT0gJ25vcm1hbCcgfHwgb2JqLmRpZmZpY3VsdHkgPT09ICdoYXJkJ1xuICAgICAgICA/IG9iai5kaWZmaWN1bHR5XG4gICAgICAgIDogJ25vcm1hbCcsXG4gICAgcGxheWVyU2lkZTogb2JqLnBsYXllclNpZGUgPT09ICdnb3RlJyA/ICdnb3RlJyA6ICdzZW50ZScsXG4gICAgYXV0b01vdmU6IEJvb2xlYW4ob2JqLmF1dG9Nb3ZlKSxcbiAgfTtcbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRTYXZlRGF0YSgpOiBQcm9taXNlPFNhdmVEYXRhPiB7XG4gIGNvbnN0IHBmU3RvcmFnZSA9IHdpbmRvdy5waWxsb3dmb3J0Py5zdG9yYWdlO1xuICBpZiAocGZTdG9yYWdlKSB7XG4gICAgY29uc3QgZGF0YSA9IGF3YWl0IHdpdGhUaW1lb3V0KHBmU3RvcmFnZS5nZXQ8U2F2ZURhdGE+KFNUT1JBR0VfS0VZKSwgNjAwLCBudWxsKTtcbiAgICByZXR1cm4gbWVyZ2VTYXZlKGRhdGEpO1xuICB9XG4gIHRyeSB7XG4gICAgY29uc3QgcmF3ID0gd2luZG93LmxvY2FsU3RvcmFnZS5nZXRJdGVtKFNUT1JBR0VfS0VZKTtcbiAgICBpZiAocmF3KSByZXR1cm4gbWVyZ2VTYXZlKEpTT04ucGFyc2UocmF3KSk7XG4gIH0gY2F0Y2gge1xuICAgIGNvbnN0IHJhdyA9IG1lbUZhbGxiYWNrLmdldChTVE9SQUdFX0tFWSk7XG4gICAgaWYgKHJhdykgcmV0dXJuIG1lcmdlU2F2ZShKU09OLnBhcnNlKHJhdykpO1xuICB9XG4gIHJldHVybiBzdHJ1Y3R1cmVkQ2xvbmUoREVGQVVMVF9TQVZFKTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIHBlcnNpc3RTYXZlRGF0YShkYXRhOiBTYXZlRGF0YSk6IHZvaWQge1xuICBjb25zdCBwZlN0b3JhZ2UgPSB3aW5kb3cucGlsbG93Zm9ydD8uc3RvcmFnZTtcbiAgaWYgKHBmU3RvcmFnZSkge1xuICAgIHBmU3RvcmFnZS5zZXQoU1RPUkFHRV9LRVksIGRhdGEpLmNhdGNoKCgpID0+IHt9KTtcbiAgICByZXR1cm47XG4gIH1cbiAgY29uc3Qgc2VyaWFsaXplZCA9IEpTT04uc3RyaW5naWZ5KGRhdGEpO1xuICB0cnkge1xuICAgIHdpbmRvdy5sb2NhbFN0b3JhZ2Uuc2V0SXRlbShTVE9SQUdFX0tFWSwgc2VyaWFsaXplZCk7XG4gIH0gY2F0Y2gge1xuICAgIG1lbUZhbGxiYWNrLnNldChTVE9SQUdFX0tFWSwgc2VyaWFsaXplZCk7XG4gIH1cbn1cbiIsICJpbXBvcnQge1xuICBCYXNlUGllY2VUeXBlLFxuICBCb2FyZE1vdmUsXG4gIEJvYXJkU3RhdGUsXG4gIERyb3BNb3ZlLFxuICBIYW5kQ291bnRzLFxuICBIYW5kUGllY2VUeXBlLFxuICBNb3ZlLFxuICBQaWVjZSxcbiAgU2lkZSxcbn0gZnJvbSAnLi4vdHlwZXMnO1xuXG5leHBvcnQgY29uc3QgSEFORF9PUkRFUjogSGFuZFBpZWNlVHlwZVtdID0gWydSJywgJ0InLCAnRycsICdTJywgJ04nLCAnTCcsICdQJ107XG5cbmV4cG9ydCBjb25zdCBQSUVDRV9LQU5KSTogUmVjb3JkPEJhc2VQaWVjZVR5cGUsIHsgbm9ybWFsOiBzdHJpbmc7IHByb21vdGVkPzogc3RyaW5nOyBnb3RlTm9ybWFsPzogc3RyaW5nIH0+ID0ge1xuICBLOiB7IG5vcm1hbDogJ1x1NzM4QicsIGdvdGVOb3JtYWw6ICdcdTczODknIH0sXG4gIFI6IHsgbm9ybWFsOiAnXHU5OERCJywgcHJvbW90ZWQ6ICdcdTlGOEQnIH0sXG4gIEI6IHsgbm9ybWFsOiAnXHU4OUQyJywgcHJvbW90ZWQ6ICdcdTk5QUMnIH0sXG4gIEc6IHsgbm9ybWFsOiAnXHU5MUQxJyB9LFxuICBTOiB7IG5vcm1hbDogJ1x1OTI4MCcsIHByb21vdGVkOiAnXHU1MTY4JyB9LFxuICBOOiB7IG5vcm1hbDogJ1x1Njg0MicsIHByb21vdGVkOiAnXHU1NzJEJyB9LFxuICBMOiB7IG5vcm1hbDogJ1x1OTk5OScsIHByb21vdGVkOiAnXHU2NzRGJyB9LFxuICBQOiB7IG5vcm1hbDogJ1x1NkI2OScsIHByb21vdGVkOiAnXHUzMDY4JyB9LFxufTtcblxuZXhwb3J0IGNvbnN0IFBJRUNFX0ZVTExfTkFNRTogUmVjb3JkPEJhc2VQaWVjZVR5cGUsIHsgbm9ybWFsOiBzdHJpbmc7IHByb21vdGVkPzogc3RyaW5nIH0+ID0ge1xuICBLOiB7IG5vcm1hbDogJ1x1NzM4Qlx1NUMwNicgfSxcbiAgUjogeyBub3JtYWw6ICdcdTk4REJcdThFQ0EnLCBwcm9tb3RlZDogJ1x1OUY4RFx1NzM4QicgfSxcbiAgQjogeyBub3JtYWw6ICdcdTg5RDJcdTg4NEMnLCBwcm9tb3RlZDogJ1x1OUY4RFx1OTlBQycgfSxcbiAgRzogeyBub3JtYWw6ICdcdTkxRDFcdTVDMDYnIH0sXG4gIFM6IHsgbm9ybWFsOiAnXHU5MjgwXHU1QzA2JywgcHJvbW90ZWQ6ICdcdTYyMTBcdTkyODAnIH0sXG4gIE46IHsgbm9ybWFsOiAnXHU2ODQyXHU5OUFDJywgcHJvbW90ZWQ6ICdcdTYyMTBcdTY4NDInIH0sXG4gIEw6IHsgbm9ybWFsOiAnXHU5OTk5XHU4RUNBJywgcHJvbW90ZWQ6ICdcdTYyMTBcdTk5OTknIH0sXG4gIFA6IHsgbm9ybWFsOiAnXHU2QjY5XHU1MTc1JywgcHJvbW90ZWQ6ICdcdTMwNjhcdTkxRDEnIH0sXG59O1xuXG5jb25zdCBGSUxFX0tBTkpJID0gWydcdUZGMTknLCAnXHVGRjE4JywgJ1x1RkYxNycsICdcdUZGMTYnLCAnXHVGRjE1JywgJ1x1RkYxNCcsICdcdUZGMTMnLCAnXHVGRjEyJywgJ1x1RkYxMSddO1xuY29uc3QgUkFOS19LQU5KSSA9IFsnXHU0RTAwJywgJ1x1NEU4QycsICdcdTRFMDknLCAnXHU1NkRCJywgJ1x1NEU5NCcsICdcdTUxNkQnLCAnXHU0RTAzJywgJ1x1NTE2QicsICdcdTRFNUQnXTtcblxuZXhwb3J0IGZ1bmN0aW9uIG9wcG9uZW50KHNpZGU6IFNpZGUpOiBTaWRlIHtcbiAgcmV0dXJuIHNpZGUgPT09ICdzZW50ZScgPyAnZ290ZScgOiAnc2VudGUnO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlRW1wdHlIYW5kcygpOiBIYW5kQ291bnRzIHtcbiAgcmV0dXJuIHsgUjogMCwgQjogMCwgRzogMCwgUzogMCwgTjogMCwgTDogMCwgUDogMCB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY2xvbmVTdGF0ZShzdGF0ZTogQm9hcmRTdGF0ZSk6IEJvYXJkU3RhdGUge1xuICBjb25zdCBncmlkOiAoUGllY2UgfCBudWxsKVtdW10gPSBuZXcgQXJyYXkoOSk7XG4gIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgY29uc3Qgcm93OiAoUGllY2UgfCBudWxsKVtdID0gbmV3IEFycmF5KDkpO1xuICAgIGZvciAobGV0IGMgPSAwOyBjIDwgOTsgYysrKSB7XG4gICAgICBjb25zdCBwID0gc3RhdGUuZ3JpZFtyXVtjXTtcbiAgICAgIHJvd1tjXSA9IHAgPyB7IHR5cGU6IHAudHlwZSwgb3duZXI6IHAub3duZXIsIHByb21vdGVkOiBwLnByb21vdGVkIH0gOiBudWxsO1xuICAgIH1cbiAgICBncmlkW3JdID0gcm93O1xuICB9XG4gIHJldHVybiB7XG4gICAgZ3JpZCxcbiAgICBoYW5kczoge1xuICAgICAgc2VudGU6IHsgLi4uc3RhdGUuaGFuZHMuc2VudGUgfSxcbiAgICAgIGdvdGU6IHsgLi4uc3RhdGUuaGFuZHMuZ290ZSB9LFxuICAgIH0sXG4gICAgdHVybjogc3RhdGUudHVybixcbiAgICBtb3ZlQ291bnQ6IHN0YXRlLm1vdmVDb3VudCxcbiAgICBsYXN0TW92ZTogc3RhdGUubGFzdE1vdmUgPyB7IC4uLnN0YXRlLmxhc3RNb3ZlIH0gOiBudWxsLFxuICB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlSW5pdGlhbFN0YXRlKCk6IEJvYXJkU3RhdGUge1xuICBjb25zdCBncmlkOiAoUGllY2UgfCBudWxsKVtdW10gPSBBcnJheS5mcm9tKHsgbGVuZ3RoOiA5IH0sICgpID0+XG4gICAgQXJyYXkuZnJvbSh7IGxlbmd0aDogOSB9LCAoKSA9PiBudWxsKSxcbiAgKTtcblxuICBjb25zdCBwbGFjZSA9IChyOiBudW1iZXIsIGM6IG51bWJlciwgdHlwZTogQmFzZVBpZWNlVHlwZSwgb3duZXI6IFNpZGUpID0+IHtcbiAgICBncmlkW3JdW2NdID0geyB0eXBlLCBvd25lciwgcHJvbW90ZWQ6IGZhbHNlIH07XG4gIH07XG5cbiAgY29uc3QgYmFja1Jhbms6IEJhc2VQaWVjZVR5cGVbXSA9IFsnTCcsICdOJywgJ1MnLCAnRycsICdLJywgJ0cnLCAnUycsICdOJywgJ0wnXTtcbiAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICBwbGFjZSgwLCBjLCBiYWNrUmFua1tjXSwgJ2dvdGUnKTtcbiAgICBwbGFjZSgyLCBjLCAnUCcsICdnb3RlJyk7XG4gICAgcGxhY2UoNiwgYywgJ1AnLCAnc2VudGUnKTtcbiAgICBwbGFjZSg4LCBjLCBiYWNrUmFua1tjXSwgJ3NlbnRlJyk7XG4gIH1cbiAgLy8gR290ZTogUm9vayBhdCA4XHU0RThDIChyb3cgMSwgY29sIDEpLCBCaXNob3AgYXQgMlx1NEU4QyAocm93IDEsIGNvbCA3KVxuICBwbGFjZSgxLCAxLCAnUicsICdnb3RlJyk7XG4gIHBsYWNlKDEsIDcsICdCJywgJ2dvdGUnKTtcbiAgLy8gU2VudGU6IEJpc2hvcCBhdCA4XHU1MTZCIChyb3cgNywgY29sIDEpLCBSb29rIGF0IDJcdTUxNkIgKHJvdyA3LCBjb2wgNylcbiAgcGxhY2UoNywgMSwgJ0InLCAnc2VudGUnKTtcbiAgcGxhY2UoNywgNywgJ1InLCAnc2VudGUnKTtcblxuICByZXR1cm4ge1xuICAgIGdyaWQsXG4gICAgaGFuZHM6IHtcbiAgICAgIHNlbnRlOiBjcmVhdGVFbXB0eUhhbmRzKCksXG4gICAgICBnb3RlOiBjcmVhdGVFbXB0eUhhbmRzKCksXG4gICAgfSxcbiAgICB0dXJuOiAnc2VudGUnLFxuICAgIG1vdmVDb3VudDogMCxcbiAgICBsYXN0TW92ZTogbnVsbCxcbiAgfTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNhblByb21vdGVQaWVjZSh0eXBlOiBCYXNlUGllY2VUeXBlKTogYm9vbGVhbiB7XG4gIHJldHVybiB0eXBlICE9PSAnSycgJiYgdHlwZSAhPT0gJ0cnO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gaXNJblByb21vdGlvblpvbmUocm93OiBudW1iZXIsIHNpZGU6IFNpZGUpOiBib29sZWFuIHtcbiAgcmV0dXJuIHNpZGUgPT09ICdzZW50ZScgPyByb3cgPD0gMiA6IHJvdyA+PSA2O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gbXVzdFByb21vdGUodHlwZTogQmFzZVBpZWNlVHlwZSwgdG9SOiBudW1iZXIsIHNpZGU6IFNpZGUpOiBib29sZWFuIHtcbiAgaWYgKHR5cGUgPT09ICdQJyB8fCB0eXBlID09PSAnTCcpIHtcbiAgICByZXR1cm4gc2lkZSA9PT0gJ3NlbnRlJyA/IHRvUiA9PT0gMCA6IHRvUiA9PT0gODtcbiAgfVxuICBpZiAodHlwZSA9PT0gJ04nKSB7XG4gICAgcmV0dXJuIHNpZGUgPT09ICdzZW50ZScgPyB0b1IgPD0gMSA6IHRvUiA+PSA3O1xuICB9XG4gIHJldHVybiBmYWxzZTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNhbkRyb3BBdCh0eXBlOiBIYW5kUGllY2VUeXBlLCB0b1I6IG51bWJlciwgc2lkZTogU2lkZSk6IGJvb2xlYW4ge1xuICBpZiAodHlwZSA9PT0gJ1AnIHx8IHR5cGUgPT09ICdMJykge1xuICAgIHJldHVybiBzaWRlID09PSAnc2VudGUnID8gdG9SID4gMCA6IHRvUiA8IDg7XG4gIH1cbiAgaWYgKHR5cGUgPT09ICdOJykge1xuICAgIHJldHVybiBzaWRlID09PSAnc2VudGUnID8gdG9SID4gMSA6IHRvUiA8IDc7XG4gIH1cbiAgcmV0dXJuIHRydWU7XG59XG5cbmZ1bmN0aW9uIGluQm91bmRzKHI6IG51bWJlciwgYzogbnVtYmVyKTogYm9vbGVhbiB7XG4gIHJldHVybiByID49IDAgJiYgciA8IDkgJiYgYyA+PSAwICYmIGMgPCA5O1xufVxuXG4vKiogR2VuZXJhdGUgYWxsIHBzZXVkby1sZWdhbCB0YXJnZXQgc3F1YXJlcyBmb3IgYSBwaWVjZSBhdCAociwgYykuICovXG5mdW5jdGlvbiBnZXRQaWVjZVRhcmdldHMoZ3JpZDogKFBpZWNlIHwgbnVsbClbXVtdLCByOiBudW1iZXIsIGM6IG51bWJlciwgcGllY2U6IFBpZWNlKTogW251bWJlciwgbnVtYmVyXVtdIHtcbiAgY29uc3QgZGlyID0gcGllY2Uub3duZXIgPT09ICdzZW50ZScgPyAtMSA6IDE7XG4gIGNvbnN0IHRhcmdldHM6IFtudW1iZXIsIG51bWJlcl1bXSA9IFtdO1xuXG4gIGNvbnN0IGFkZFN0ZXAgPSAoZHI6IG51bWJlciwgZGM6IG51bWJlcikgPT4ge1xuICAgIGNvbnN0IG5yID0gciArIGRyO1xuICAgIGNvbnN0IG5jID0gYyArIGRjO1xuICAgIGlmICghaW5Cb3VuZHMobnIsIG5jKSkgcmV0dXJuO1xuICAgIGNvbnN0IG9jYyA9IGdyaWRbbnJdW25jXTtcbiAgICBpZiAoIW9jYyB8fCBvY2Mub3duZXIgIT09IHBpZWNlLm93bmVyKSB7XG4gICAgICB0YXJnZXRzLnB1c2goW25yLCBuY10pO1xuICAgIH1cbiAgfTtcblxuICBjb25zdCBhZGRTbGlkZSA9IChkcjogbnVtYmVyLCBkYzogbnVtYmVyKSA9PiB7XG4gICAgbGV0IG5yID0gciArIGRyO1xuICAgIGxldCBuYyA9IGMgKyBkYztcbiAgICB3aGlsZSAoaW5Cb3VuZHMobnIsIG5jKSkge1xuICAgICAgY29uc3Qgb2NjID0gZ3JpZFtucl1bbmNdO1xuICAgICAgaWYgKCFvY2MpIHtcbiAgICAgICAgdGFyZ2V0cy5wdXNoKFtuciwgbmNdKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGlmIChvY2Mub3duZXIgIT09IHBpZWNlLm93bmVyKSB7XG4gICAgICAgICAgdGFyZ2V0cy5wdXNoKFtuciwgbmNdKTtcbiAgICAgICAgfVxuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICAgIG5yICs9IGRyO1xuICAgICAgbmMgKz0gZGM7XG4gICAgfVxuICB9O1xuXG4gIGNvbnN0IGFkZEdvbGRTdGVwcyA9ICgpID0+IHtcbiAgICBhZGRTdGVwKGRpciwgLTEpO1xuICAgIGFkZFN0ZXAoZGlyLCAwKTtcbiAgICBhZGRTdGVwKGRpciwgMSk7XG4gICAgYWRkU3RlcCgwLCAtMSk7XG4gICAgYWRkU3RlcCgwLCAxKTtcbiAgICBhZGRTdGVwKC1kaXIsIDApO1xuICB9O1xuXG4gIGlmIChwaWVjZS5wcm9tb3RlZCkge1xuICAgIGlmIChwaWVjZS50eXBlID09PSAnUicpIHtcbiAgICAgIC8vIERyYWdvbiBLaW5nIChcdTlGOERcdTczOEIpXG4gICAgICBhZGRTbGlkZSgtMSwgMCk7XG4gICAgICBhZGRTbGlkZSgxLCAwKTtcbiAgICAgIGFkZFNsaWRlKDAsIC0xKTtcbiAgICAgIGFkZFNsaWRlKDAsIDEpO1xuICAgICAgYWRkU3RlcCgtMSwgLTEpO1xuICAgICAgYWRkU3RlcCgtMSwgMSk7XG4gICAgICBhZGRTdGVwKDEsIC0xKTtcbiAgICAgIGFkZFN0ZXAoMSwgMSk7XG4gICAgfSBlbHNlIGlmIChwaWVjZS50eXBlID09PSAnQicpIHtcbiAgICAgIC8vIERyYWdvbiBIb3JzZSAoXHU5RjhEXHU5OUFDKVxuICAgICAgYWRkU2xpZGUoLTEsIC0xKTtcbiAgICAgIGFkZFNsaWRlKC0xLCAxKTtcbiAgICAgIGFkZFNsaWRlKDEsIC0xKTtcbiAgICAgIGFkZFNsaWRlKDEsIDEpO1xuICAgICAgYWRkU3RlcCgtMSwgMCk7XG4gICAgICBhZGRTdGVwKDEsIDApO1xuICAgICAgYWRkU3RlcCgwLCAtMSk7XG4gICAgICBhZGRTdGVwKDAsIDEpO1xuICAgIH0gZWxzZSB7XG4gICAgICAvLyBQcm9tb3RlZCBTLCBOLCBMLCBQIGFsbCBtb3ZlIGxpa2UgR29sZFxuICAgICAgYWRkR29sZFN0ZXBzKCk7XG4gICAgfVxuICAgIHJldHVybiB0YXJnZXRzO1xuICB9XG5cbiAgc3dpdGNoIChwaWVjZS50eXBlKSB7XG4gICAgY2FzZSAnSyc6XG4gICAgICBmb3IgKGxldCBkciA9IC0xOyBkciA8PSAxOyBkcisrKSB7XG4gICAgICAgIGZvciAobGV0IGRjID0gLTE7IGRjIDw9IDE7IGRjKyspIHtcbiAgICAgICAgICBpZiAoZHIgIT09IDAgfHwgZGMgIT09IDApIGFkZFN0ZXAoZHIsIGRjKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgYnJlYWs7XG4gICAgY2FzZSAnUic6XG4gICAgICBhZGRTbGlkZSgtMSwgMCk7XG4gICAgICBhZGRTbGlkZSgxLCAwKTtcbiAgICAgIGFkZFNsaWRlKDAsIC0xKTtcbiAgICAgIGFkZFNsaWRlKDAsIDEpO1xuICAgICAgYnJlYWs7XG4gICAgY2FzZSAnQic6XG4gICAgICBhZGRTbGlkZSgtMSwgLTEpO1xuICAgICAgYWRkU2xpZGUoLTEsIDEpO1xuICAgICAgYWRkU2xpZGUoMSwgLTEpO1xuICAgICAgYWRkU2xpZGUoMSwgMSk7XG4gICAgICBicmVhaztcbiAgICBjYXNlICdHJzpcbiAgICAgIGFkZEdvbGRTdGVwcygpO1xuICAgICAgYnJlYWs7XG4gICAgY2FzZSAnUyc6XG4gICAgICBhZGRTdGVwKGRpciwgLTEpO1xuICAgICAgYWRkU3RlcChkaXIsIDApO1xuICAgICAgYWRkU3RlcChkaXIsIDEpO1xuICAgICAgYWRkU3RlcCgtZGlyLCAtMSk7XG4gICAgICBhZGRTdGVwKC1kaXIsIDEpO1xuICAgICAgYnJlYWs7XG4gICAgY2FzZSAnTic6XG4gICAgICBhZGRTdGVwKGRpciAqIDIsIC0xKTtcbiAgICAgIGFkZFN0ZXAoZGlyICogMiwgMSk7XG4gICAgICBicmVhaztcbiAgICBjYXNlICdMJzpcbiAgICAgIGFkZFNsaWRlKGRpciwgMCk7XG4gICAgICBicmVhaztcbiAgICBjYXNlICdQJzpcbiAgICAgIGFkZFN0ZXAoZGlyLCAwKTtcbiAgICAgIGJyZWFrO1xuICB9XG5cbiAgcmV0dXJuIHRhcmdldHM7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBmaW5kS2luZyhncmlkOiAoUGllY2UgfCBudWxsKVtdW10sIHNpZGU6IFNpZGUpOiBbbnVtYmVyLCBudW1iZXJdIHwgbnVsbCB7XG4gIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW3JdW2NdO1xuICAgICAgaWYgKHAgJiYgcC5vd25lciA9PT0gc2lkZSAmJiBwLnR5cGUgPT09ICdLJykge1xuICAgICAgICByZXR1cm4gW3IsIGNdO1xuICAgICAgfVxuICAgIH1cbiAgfVxuICByZXR1cm4gbnVsbDtcbn1cblxuLyoqIENoZWNrIGlmIHNxdWFyZSAodHIsIHRjKSBpcyBhdHRhY2tlZCBieSBhbnkgcGllY2UgYmVsb25naW5nIHRvIGBhdHRhY2tlcmAuICovXG5leHBvcnQgZnVuY3Rpb24gaXNTcXVhcmVBdHRhY2tlZChncmlkOiAoUGllY2UgfCBudWxsKVtdW10sIHRyOiBudW1iZXIsIHRjOiBudW1iZXIsIGF0dGFja2VyOiBTaWRlKTogYm9vbGVhbiB7XG4gIC8vIFJldmVyc2UgbG9va3VwIGZyb20gdGFyZ2V0IHNxdWFyZSBpcyBtdWNoIGZhc3RlciB0aGFuIHNjYW5uaW5nIGFsbCA4MSBzcXVhcmVzIVxuICAvLyBEaXJlY3Rpb24gRlJPTSBhdHRhY2tlciBUTyB0YXJnZXQgaXMgYGF0dERpcmAsIHNvIEZST00gdGFyZ2V0IFRPIGF0dGFja2VyIGlzIGAtYXR0RGlyYC5cbiAgY29uc3QgYXR0RGlyID0gYXR0YWNrZXIgPT09ICdzZW50ZScgPyAtMSA6IDE7XG4gIGNvbnN0IGJhY2tEaXIgPSAtYXR0RGlyOyAvLyBzdGVwIGZyb20gdGFyZ2V0IHRvd2FyZHMgd2hlcmUgYXR0YWNrZXIgd291bGQgYmVcblxuICAvLyAxLiBDaGVjayBLbmlnaHQgYXR0YWNrc1xuICBjb25zdCBrciA9IHRyICsgYmFja0RpciAqIDI7XG4gIGlmIChrciA+PSAwICYmIGtyIDwgOSkge1xuICAgIGZvciAoY29uc3QgZGMgb2YgWy0xLCAxXSkge1xuICAgICAgY29uc3Qga2MgPSB0YyArIGRjO1xuICAgICAgaWYgKGtjID49IDAgJiYga2MgPCA5KSB7XG4gICAgICAgIGNvbnN0IHAgPSBncmlkW2tyXVtrY107XG4gICAgICAgIGlmIChwICYmIHAub3duZXIgPT09IGF0dGFja2VyICYmICFwLnByb21vdGVkICYmIHAudHlwZSA9PT0gJ04nKSByZXR1cm4gdHJ1ZTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyAyLiBBZGphY2VudCA4IHNxdWFyZXMgKEtpbmcsIEdvbGQsIFNpbHZlciwgUGF3biwgcHJvbW90ZWQgcGllY2VzKVxuICBmb3IgKGxldCBkciA9IC0xOyBkciA8PSAxOyBkcisrKSB7XG4gICAgZm9yIChsZXQgZGMgPSAtMTsgZGMgPD0gMTsgZGMrKykge1xuICAgICAgaWYgKGRyID09PSAwICYmIGRjID09PSAwKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IG5yID0gdHIgKyBkcjtcbiAgICAgIGNvbnN0IG5jID0gdGMgKyBkYztcbiAgICAgIGlmICghaW5Cb3VuZHMobnIsIG5jKSkgY29udGludWU7XG4gICAgICBjb25zdCBwID0gZ3JpZFtucl1bbmNdO1xuICAgICAgaWYgKCFwIHx8IHAub3duZXIgIT09IGF0dGFja2VyKSBjb250aW51ZTtcblxuICAgICAgLy8gTW92ZW1lbnQgdmVjdG9yIGZyb20gKG5yLCBuYykgdG8gKHRyLCB0YykgaXMgKC1kciwgLWRjKVxuICAgICAgY29uc3QgbXIgPSAtZHI7XG4gICAgICBjb25zdCBtYyA9IC1kYztcbiAgICAgIGNvbnN0IGlzT3J0aG8gPSBkciA9PT0gMCB8fCBkYyA9PT0gMDtcbiAgICAgIGNvbnN0IGlzRGlhZyA9ICFpc09ydGhvO1xuXG4gICAgICBpZiAocC50eXBlID09PSAnSycpIHJldHVybiB0cnVlO1xuICAgICAgaWYgKHAucHJvbW90ZWQpIHtcbiAgICAgICAgaWYgKHAudHlwZSA9PT0gJ1InIHx8IHAudHlwZSA9PT0gJ0InKSByZXR1cm4gdHJ1ZTsgLy8gRHJhZ29uIEtpbmcvSG9yc2UgYXR0YWNrIGFsbCA4IGFkamFjZW50XG4gICAgICAgIC8vIEdvbGQtbGlrZSBwcm9tb3RlZCBwaWVjZXNcbiAgICAgICAgaWYgKG1yID09PSBhdHREaXIgfHwgKG1yID09PSAwICYmIE1hdGguYWJzKG1jKSA9PT0gMSkgfHwgKG1yID09PSAtYXR0RGlyICYmIG1jID09PSAwKSkge1xuICAgICAgICAgIHJldHVybiB0cnVlO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBpZiAocC50eXBlID09PSAnRycpIHtcbiAgICAgICAgICBpZiAobXIgPT09IGF0dERpciB8fCAobXIgPT09IDAgJiYgTWF0aC5hYnMobWMpID09PSAxKSB8fCAobXIgPT09IC1hdHREaXIgJiYgbWMgPT09IDApKSB7XG4gICAgICAgICAgICByZXR1cm4gdHJ1ZTtcbiAgICAgICAgICB9XG4gICAgICAgIH0gZWxzZSBpZiAocC50eXBlID09PSAnUycpIHtcbiAgICAgICAgICBpZiAoaXNEaWFnIHx8IChtciA9PT0gYXR0RGlyICYmIG1jID09PSAwKSkgcmV0dXJuIHRydWU7XG4gICAgICAgIH0gZWxzZSBpZiAocC50eXBlID09PSAnUCcpIHtcbiAgICAgICAgICBpZiAobXIgPT09IGF0dERpciAmJiBtYyA9PT0gMCkgcmV0dXJuIHRydWU7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyAzLiBPcnRob2dvbmFsIHJheXMgKFJvb2ssIERyYWdvbiBLaW5nLCBhbmQgTGFuY2UgZnJvbSBiYWNrRGlyKVxuICBjb25zdCBvcnRob0RpcnM6IFtudW1iZXIsIG51bWJlcl1bXSA9IFtcbiAgICBbLTEsIDBdLFxuICAgIFsxLCAwXSxcbiAgICBbMCwgLTFdLFxuICAgIFswLCAxXSxcbiAgXTtcbiAgZm9yIChjb25zdCBbZHIsIGRjXSBvZiBvcnRob0RpcnMpIHtcbiAgICBsZXQgbnIgPSB0ciArIGRyO1xuICAgIGxldCBuYyA9IHRjICsgZGM7XG4gICAgd2hpbGUgKGluQm91bmRzKG5yLCBuYykpIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW25yXVtuY107XG4gICAgICBpZiAocCkge1xuICAgICAgICBpZiAocC5vd25lciA9PT0gYXR0YWNrZXIpIHtcbiAgICAgICAgICBpZiAocC50eXBlID09PSAnUicpIHJldHVybiB0cnVlO1xuICAgICAgICAgIGlmICghcC5wcm9tb3RlZCAmJiBwLnR5cGUgPT09ICdMJyAmJiBkciA9PT0gYmFja0RpciAmJiBkYyA9PT0gMCkgcmV0dXJuIHRydWU7XG4gICAgICAgIH1cbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG4gICAgICBuciArPSBkcjtcbiAgICAgIG5jICs9IGRjO1xuICAgIH1cbiAgfVxuXG4gIC8vIDQuIERpYWdvbmFsIHJheXMgKEJpc2hvcCwgRHJhZ29uIEhvcnNlKVxuICBjb25zdCBkaWFnRGlyczogW251bWJlciwgbnVtYmVyXVtdID0gW1xuICAgIFstMSwgLTFdLFxuICAgIFstMSwgMV0sXG4gICAgWzEsIC0xXSxcbiAgICBbMSwgMV0sXG4gIF07XG4gIGZvciAoY29uc3QgW2RyLCBkY10gb2YgZGlhZ0RpcnMpIHtcbiAgICBsZXQgbnIgPSB0ciArIGRyO1xuICAgIGxldCBuYyA9IHRjICsgZGM7XG4gICAgd2hpbGUgKGluQm91bmRzKG5yLCBuYykpIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW25yXVtuY107XG4gICAgICBpZiAocCkge1xuICAgICAgICBpZiAocC5vd25lciA9PT0gYXR0YWNrZXIgJiYgcC50eXBlID09PSAnQicpIHJldHVybiB0cnVlO1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICAgIG5yICs9IGRyO1xuICAgICAgbmMgKz0gZGM7XG4gICAgfVxuICB9XG5cbiAgcmV0dXJuIGZhbHNlO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gaXNJbkNoZWNrKGdyaWQ6IChQaWVjZSB8IG51bGwpW11bXSwgc2lkZTogU2lkZSk6IGJvb2xlYW4ge1xuICBjb25zdCBraW5nID0gZmluZEtpbmcoZ3JpZCwgc2lkZSk7XG4gIGlmICgha2luZykgcmV0dXJuIGZhbHNlO1xuICByZXR1cm4gaXNTcXVhcmVBdHRhY2tlZChncmlkLCBraW5nWzBdLCBraW5nWzFdLCBvcHBvbmVudChzaWRlKSk7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBhcHBseU1vdmUoc3RhdGU6IEJvYXJkU3RhdGUsIG1vdmU6IE1vdmUpOiBCb2FyZFN0YXRlIHtcbiAgY29uc3QgbmV4dCA9IGNsb25lU3RhdGUoc3RhdGUpO1xuICBpZiAobW92ZS5raW5kID09PSAnbW92ZScpIHtcbiAgICBjb25zdCBwaWVjZSA9IG5leHQuZ3JpZFttb3ZlLmZyb21SXVttb3ZlLmZyb21DXTtcbiAgICBpZiAoIXBpZWNlKSByZXR1cm4gbmV4dDtcbiAgICBjb25zdCB0YXJnZXQgPSBuZXh0LmdyaWRbbW92ZS50b1JdW21vdmUudG9DXTtcbiAgICBpZiAodGFyZ2V0ICYmIHRhcmdldC50eXBlICE9PSAnSycpIHtcbiAgICAgIG5leHQuaGFuZHNbcGllY2Uub3duZXJdW3RhcmdldC50eXBlIGFzIEhhbmRQaWVjZVR5cGVdICs9IDE7XG4gICAgfVxuICAgIG5leHQuZ3JpZFttb3ZlLmZyb21SXVttb3ZlLmZyb21DXSA9IG51bGw7XG4gICAgbmV4dC5ncmlkW21vdmUudG9SXVttb3ZlLnRvQ10gPSB7XG4gICAgICB0eXBlOiBwaWVjZS50eXBlLFxuICAgICAgb3duZXI6IHBpZWNlLm93bmVyLFxuICAgICAgcHJvbW90ZWQ6IHBpZWNlLnByb21vdGVkIHx8IG1vdmUucHJvbW90ZSxcbiAgICB9O1xuICB9IGVsc2Uge1xuICAgIG5leHQuaGFuZHNbbW92ZS5vd25lcl1bbW92ZS5waWVjZVR5cGVdIC09IDE7XG4gICAgbmV4dC5ncmlkW21vdmUudG9SXVttb3ZlLnRvQ10gPSB7XG4gICAgICB0eXBlOiBtb3ZlLnBpZWNlVHlwZSxcbiAgICAgIG93bmVyOiBtb3ZlLm93bmVyLFxuICAgICAgcHJvbW90ZWQ6IGZhbHNlLFxuICAgIH07XG4gIH1cbiAgbmV4dC50dXJuID0gb3Bwb25lbnQoc3RhdGUudHVybik7XG4gIG5leHQubW92ZUNvdW50ID0gc3RhdGUubW92ZUNvdW50ICsgMTtcbiAgbmV4dC5sYXN0TW92ZSA9IG1vdmU7XG4gIHJldHVybiBuZXh0O1xufVxuXG4vKiogQ2hlY2sgaWYgY29sdW1uIGBjYCBhbHJlYWR5IGNvbnRhaW5zIGFuIHVucHJvbW90ZWQgZnJpZW5kbHkgUGF3biAoXHU0RThDXHU2QjY5IGNoZWNrKS4gKi9cbmV4cG9ydCBmdW5jdGlvbiBoYXNVbnByb21vdGVkUGF3bk9uRmlsZShncmlkOiAoUGllY2UgfCBudWxsKVtdW10sIGM6IG51bWJlciwgc2lkZTogU2lkZSk6IGJvb2xlYW4ge1xuICBmb3IgKGxldCByID0gMDsgciA8IDk7IHIrKykge1xuICAgIGNvbnN0IHAgPSBncmlkW3JdW2NdO1xuICAgIGlmIChwICYmIHAub3duZXIgPT09IHNpZGUgJiYgcC50eXBlID09PSAnUCcgJiYgIXAucHJvbW90ZWQpIHtcbiAgICAgIHJldHVybiB0cnVlO1xuICAgIH1cbiAgfVxuICByZXR1cm4gZmFsc2U7XG59XG5cbi8qKiBHZW5lcmF0ZSBhbGwgbGVnYWwgYm9hcmQgbW92ZXMgZm9yIGEgc3BlY2lmaWMgcGllY2UgYXQgKHIsIGMpLiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGdldExlZ2FsTW92ZXNGb3JTcXVhcmUoc3RhdGU6IEJvYXJkU3RhdGUsIHI6IG51bWJlciwgYzogbnVtYmVyKTogQm9hcmRNb3ZlW10ge1xuICBjb25zdCBwaWVjZSA9IHN0YXRlLmdyaWRbcl1bY107XG4gIGlmICghcGllY2UgfHwgcGllY2Uub3duZXIgIT09IHN0YXRlLnR1cm4pIHJldHVybiBbXTtcblxuICBjb25zdCBsZWdhbDogQm9hcmRNb3ZlW10gPSBbXTtcbiAgY29uc3QgdGFyZ2V0cyA9IGdldFBpZWNlVGFyZ2V0cyhzdGF0ZS5ncmlkLCByLCBjLCBwaWVjZSk7XG5cbiAgZm9yIChjb25zdCBbdG9SLCB0b0NdIG9mIHRhcmdldHMpIHtcbiAgICBjb25zdCBjYXB0dXJlZCA9IHN0YXRlLmdyaWRbdG9SXVt0b0NdID8/IHVuZGVmaW5lZDtcbiAgICBjb25zdCBjYW5Qcm9tID1cbiAgICAgICFwaWVjZS5wcm9tb3RlZCAmJlxuICAgICAgY2FuUHJvbW90ZVBpZWNlKHBpZWNlLnR5cGUpICYmXG4gICAgICAoaXNJblByb21vdGlvblpvbmUociwgcGllY2Uub3duZXIpIHx8IGlzSW5Qcm9tb3Rpb25ab25lKHRvUiwgcGllY2Uub3duZXIpKTtcbiAgICBjb25zdCBmb3JjZWRQcm9tID0gY2FuUHJvbSAmJiBtdXN0UHJvbW90ZShwaWVjZS50eXBlLCB0b1IsIHBpZWNlLm93bmVyKTtcblxuICAgIGNvbnN0IHZhcmlhbnRzOiBib29sZWFuW10gPSBmb3JjZWRQcm9tID8gW3RydWVdIDogY2FuUHJvbSA/IFtmYWxzZSwgdHJ1ZV0gOiBbZmFsc2VdO1xuXG4gICAgLy8gQ2hlY2sga2luZyBzYWZldHkgb25jZSAocHJvbW90aW9uIGRvZXNuJ3QgYWZmZWN0IHdoZXRoZXIgb3duIGtpbmcgaXMgbGVmdCBpbiBjaGVjaylcbiAgICBjb25zdCB0ZXN0TW92ZTogQm9hcmRNb3ZlID0ge1xuICAgICAga2luZDogJ21vdmUnLFxuICAgICAgZnJvbVI6IHIsXG4gICAgICBmcm9tQzogYyxcbiAgICAgIHRvUixcbiAgICAgIHRvQyxcbiAgICAgIHByb21vdGU6IHZhcmlhbnRzWzBdLFxuICAgICAgcGllY2U6IHsgLi4ucGllY2UgfSxcbiAgICAgIGNhcHR1cmVkOiBjYXB0dXJlZCA/IHsgLi4uY2FwdHVyZWQgfSA6IHVuZGVmaW5lZCxcbiAgICB9O1xuICAgIGNvbnN0IG5leHRTdGF0ZSA9IGFwcGx5TW92ZShzdGF0ZSwgdGVzdE1vdmUpO1xuICAgIGlmIChpc0luQ2hlY2sobmV4dFN0YXRlLmdyaWQsIHBpZWNlLm93bmVyKSkgY29udGludWU7XG5cbiAgICBmb3IgKGNvbnN0IHByb21vdGUgb2YgdmFyaWFudHMpIHtcbiAgICAgIGxlZ2FsLnB1c2goe1xuICAgICAgICBraW5kOiAnbW92ZScsXG4gICAgICAgIGZyb21SOiByLFxuICAgICAgICBmcm9tQzogYyxcbiAgICAgICAgdG9SLFxuICAgICAgICB0b0MsXG4gICAgICAgIHByb21vdGUsXG4gICAgICAgIHBpZWNlOiB7IC4uLnBpZWNlIH0sXG4gICAgICAgIGNhcHR1cmVkOiBjYXB0dXJlZCA/IHsgLi4uY2FwdHVyZWQgfSA6IHVuZGVmaW5lZCxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIHJldHVybiBsZWdhbDtcbn1cblxuLyoqIENoZWNrIGlmIHNpZGUgaGFzIEFOWSBsZWdhbCByZXNwb25zZSAodXNlZCBmb3IgY2hlY2ttYXRlICYgdWNoaWZ1enVtZSkuICovXG5leHBvcnQgZnVuY3Rpb24gaGFzQW55TGVnYWxNb3ZlKHN0YXRlOiBCb2FyZFN0YXRlLCBza2lwVWNoaWZ1enVtZUNoZWNrID0gZmFsc2UpOiBib29sZWFuIHtcbiAgY29uc3Qgc2lkZSA9IHN0YXRlLnR1cm47XG4gIC8vIDEuIEJvYXJkIG1vdmVzXG4gIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICAgIGNvbnN0IHAgPSBzdGF0ZS5ncmlkW3JdW2NdO1xuICAgICAgaWYgKCFwIHx8IHAub3duZXIgIT09IHNpZGUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgdGFyZ2V0cyA9IGdldFBpZWNlVGFyZ2V0cyhzdGF0ZS5ncmlkLCByLCBjLCBwKTtcbiAgICAgIGZvciAoY29uc3QgW3RvUiwgdG9DXSBvZiB0YXJnZXRzKSB7XG4gICAgICAgIGNvbnN0IG1vdmU6IEJvYXJkTW92ZSA9IHtcbiAgICAgICAgICBraW5kOiAnbW92ZScsXG4gICAgICAgICAgZnJvbVI6IHIsXG4gICAgICAgICAgZnJvbUM6IGMsXG4gICAgICAgICAgdG9SLFxuICAgICAgICAgIHRvQyxcbiAgICAgICAgICBwcm9tb3RlOiAhcC5wcm9tb3RlZCAmJiBjYW5Qcm9tb3RlUGllY2UocC50eXBlKSAmJiBtdXN0UHJvbW90ZShwLnR5cGUsIHRvUiwgc2lkZSksXG4gICAgICAgICAgcGllY2U6IHAsXG4gICAgICAgIH07XG4gICAgICAgIGNvbnN0IG5leHQgPSBhcHBseU1vdmUoc3RhdGUsIG1vdmUpO1xuICAgICAgICBpZiAoIWlzSW5DaGVjayhuZXh0LmdyaWQsIHNpZGUpKSByZXR1cm4gdHJ1ZTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyAyLiBEcm9wc1xuICBmb3IgKGNvbnN0IHB0IG9mIEhBTkRfT1JERVIpIHtcbiAgICBpZiAoc3RhdGUuaGFuZHNbc2lkZV1bcHRdIDw9IDApIGNvbnRpbnVlO1xuICAgIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgICBpZiAoIWNhbkRyb3BBdChwdCwgciwgc2lkZSkpIGNvbnRpbnVlO1xuICAgICAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICAgICAgaWYgKHN0YXRlLmdyaWRbcl1bY10gIT09IG51bGwpIGNvbnRpbnVlO1xuICAgICAgICBpZiAocHQgPT09ICdQJyAmJiBoYXNVbnByb21vdGVkUGF3bk9uRmlsZShzdGF0ZS5ncmlkLCBjLCBzaWRlKSkgY29udGludWU7XG4gICAgICAgIGNvbnN0IGRyb3A6IERyb3BNb3ZlID0geyBraW5kOiAnZHJvcCcsIHBpZWNlVHlwZTogcHQsIHRvUjogciwgdG9DOiBjLCBvd25lcjogc2lkZSB9O1xuICAgICAgICBjb25zdCBuZXh0ID0gYXBwbHlNb3ZlKHN0YXRlLCBkcm9wKTtcbiAgICAgICAgaWYgKGlzSW5DaGVjayhuZXh0LmdyaWQsIHNpZGUpKSBjb250aW51ZTtcbiAgICAgICAgaWYgKCFza2lwVWNoaWZ1enVtZUNoZWNrICYmIHB0ID09PSAnUCcgJiYgaXNJbkNoZWNrKG5leHQuZ3JpZCwgb3Bwb25lbnQoc2lkZSkpKSB7XG4gICAgICAgICAgaWYgKCFoYXNBbnlMZWdhbE1vdmUobmV4dCwgdHJ1ZSkpIGNvbnRpbnVlOyAvLyBVY2hpZnV6dW1lXG4gICAgICAgIH1cbiAgICAgICAgcmV0dXJuIHRydWU7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcmV0dXJuIGZhbHNlO1xufVxuXG4vKiogR2VuZXJhdGUgYWxsIGxlZ2FsIGRyb3AgbW92ZXMgZm9yIGEgc3BlY2lmaWMgaGFuZCBwaWVjZSB0eXBlLiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGdldExlZ2FsRHJvcHNGb3JQaWVjZShzdGF0ZTogQm9hcmRTdGF0ZSwgcGllY2VUeXBlOiBIYW5kUGllY2VUeXBlKTogRHJvcE1vdmVbXSB7XG4gIGNvbnN0IHNpZGUgPSBzdGF0ZS50dXJuO1xuICBpZiAoc3RhdGUuaGFuZHNbc2lkZV1bcGllY2VUeXBlXSA8PSAwKSByZXR1cm4gW107XG5cbiAgY29uc3Qgb3BwID0gb3Bwb25lbnQoc2lkZSk7XG4gIGNvbnN0IG9wcEtpbmcgPSBmaW5kS2luZyhzdGF0ZS5ncmlkLCBvcHApO1xuICBjb25zdCBwYXduQ2hlY2tSb3cgPSBvcHBLaW5nID8gb3BwS2luZ1swXSArIChzaWRlID09PSAnc2VudGUnID8gMSA6IC0xKSA6IC0xO1xuXG4gIGNvbnN0IGRyb3BzOiBEcm9wTW92ZVtdID0gW107XG4gIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgaWYgKCFjYW5Ecm9wQXQocGllY2VUeXBlLCByLCBzaWRlKSkgY29udGludWU7XG4gICAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICAgIGlmIChzdGF0ZS5ncmlkW3JdW2NdICE9PSBudWxsKSBjb250aW51ZTtcbiAgICAgIGlmIChwaWVjZVR5cGUgPT09ICdQJyAmJiBoYXNVbnByb21vdGVkUGF3bk9uRmlsZShzdGF0ZS5ncmlkLCBjLCBzaWRlKSkgY29udGludWU7XG5cbiAgICAgIGNvbnN0IGRyb3A6IERyb3BNb3ZlID0geyBraW5kOiAnZHJvcCcsIHBpZWNlVHlwZSwgdG9SOiByLCB0b0M6IGMsIG93bmVyOiBzaWRlIH07XG4gICAgICBjb25zdCBuZXh0ID0gYXBwbHlNb3ZlKHN0YXRlLCBkcm9wKTtcbiAgICAgIGlmIChpc0luQ2hlY2sobmV4dC5ncmlkLCBzaWRlKSkgY29udGludWU7XG5cbiAgICAgIC8vIE9mZmljaWFsIFVjaGlmdXp1bWUgKFx1NjI1M1x1MzA2MVx1NkI2OVx1OEE3MFx1MzA4MSkgcHJvaGliaXRpb246XG4gICAgICAvLyBPbmx5IHBvc3NpYmxlIHdoZW4gZHJvcHBpbmcgYSBQYXduIGRpcmVjdGx5IGluIGZyb250IG9mIHRoZSBvcHBvbmVudCdzIEtpbmcuXG4gICAgICBpZiAocGllY2VUeXBlID09PSAnUCcgJiYgb3BwS2luZyAmJiByID09PSBwYXduQ2hlY2tSb3cgJiYgYyA9PT0gb3BwS2luZ1sxXSkge1xuICAgICAgICBpZiAoIWhhc0FueUxlZ2FsTW92ZShuZXh0LCB0cnVlKSkge1xuICAgICAgICAgIGNvbnRpbnVlO1xuICAgICAgICB9XG4gICAgICB9XG5cbiAgICAgIGRyb3BzLnB1c2goZHJvcCk7XG4gICAgfVxuICB9XG4gIHJldHVybiBkcm9wcztcbn1cblxuLyoqIEdlbmVyYXRlIEFMTCBsZWdhbCBtb3ZlcyAoYm9hcmQgbW92ZXMgKyBkcm9wcykgZm9yIHN0YXRlLnR1cm4uICovXG5leHBvcnQgZnVuY3Rpb24gZ2V0QWxsTGVnYWxNb3ZlcyhzdGF0ZTogQm9hcmRTdGF0ZSk6IE1vdmVbXSB7XG4gIGNvbnN0IG1vdmVzOiBNb3ZlW10gPSBbXTtcbiAgY29uc3Qgc2lkZSA9IHN0YXRlLnR1cm47XG5cbiAgZm9yIChsZXQgciA9IDA7IHIgPCA5OyByKyspIHtcbiAgICBmb3IgKGxldCBjID0gMDsgYyA8IDk7IGMrKykge1xuICAgICAgY29uc3QgcCA9IHN0YXRlLmdyaWRbcl1bY107XG4gICAgICBpZiAocCAmJiBwLm93bmVyID09PSBzaWRlKSB7XG4gICAgICAgIGNvbnN0IHBpZWNlTW92ZXMgPSBnZXRMZWdhbE1vdmVzRm9yU3F1YXJlKHN0YXRlLCByLCBjKTtcbiAgICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwaWVjZU1vdmVzLmxlbmd0aDsgaSsrKSB7XG4gICAgICAgICAgbW92ZXMucHVzaChwaWVjZU1vdmVzW2ldKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIGZvciAoY29uc3QgcHQgb2YgSEFORF9PUkRFUikge1xuICAgIGlmIChzdGF0ZS5oYW5kc1tzaWRlXVtwdF0gPiAwKSB7XG4gICAgICBjb25zdCBkcm9wcyA9IGdldExlZ2FsRHJvcHNGb3JQaWVjZShzdGF0ZSwgcHQpO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBkcm9wcy5sZW5ndGg7IGkrKykge1xuICAgICAgICBtb3Zlcy5wdXNoKGRyb3BzW2ldKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICByZXR1cm4gbW92ZXM7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBpc0NoZWNrbWF0ZShzdGF0ZTogQm9hcmRTdGF0ZSk6IGJvb2xlYW4ge1xuICByZXR1cm4gIWhhc0FueUxlZ2FsTW92ZShzdGF0ZSk7XG59XG5cbi8qKiBGb3JtYXQgYSBtb3ZlIGluIHRyYWRpdGlvbmFsIEphcGFuZXNlIFNob2dpIEtpZnUgbm90YXRpb24gKGUuZy4sIFx1MjVCMlx1RkYxN1x1NTE2RFx1NkI2OSwgXHUyNUIzXHVGRjEyXHU0RThDXHU4OUQyXHU2MjEwLCBcdTI1QjJcdUZGMTVcdTRFOTRcdTg5RDJcdTYyNTMpLiAqL1xuZXhwb3J0IGZ1bmN0aW9uIGZvcm1hdE1vdmVOb3RhdGlvbihtb3ZlOiBNb3ZlLCBwcmV2U3RhdGU6IEJvYXJkU3RhdGUpOiBzdHJpbmcge1xuICBjb25zdCBzaWRlTWFyayA9IHByZXZTdGF0ZS50dXJuID09PSAnc2VudGUnID8gJ1x1MjVCMicgOiAnXHUyNUIzJztcbiAgY29uc3Qgc2FtZVNxdWFyZSA9XG4gICAgcHJldlN0YXRlLmxhc3RNb3ZlICE9PSBudWxsICYmXG4gICAgcHJldlN0YXRlLmxhc3RNb3ZlLnRvUiA9PT0gbW92ZS50b1IgJiZcbiAgICBwcmV2U3RhdGUubGFzdE1vdmUudG9DID09PSBtb3ZlLnRvQztcbiAgY29uc3QgZGVzdFN0ciA9IHNhbWVTcXVhcmUgPyAnXHU1NDBDJyA6IGAke0ZJTEVfS0FOSklbbW92ZS50b0NdfSR7UkFOS19LQU5KSVttb3ZlLnRvUl19YDtcblxuICBpZiAobW92ZS5raW5kID09PSAnZHJvcCcpIHtcbiAgICBjb25zdCBuYW1lID0gUElFQ0VfS0FOSklbbW92ZS5waWVjZVR5cGVdLm5vcm1hbDtcbiAgICByZXR1cm4gYCR7c2lkZU1hcmt9JHtkZXN0U3RyfSR7bmFtZX1cdTYyNTNgO1xuICB9XG5cbiAgY29uc3QgcCA9IG1vdmUucGllY2U7XG4gIGNvbnN0IGxhYmVsID0gcC5wcm9tb3RlZFxuICAgID8gUElFQ0VfS0FOSklbcC50eXBlXS5wcm9tb3RlZCA/PyBQSUVDRV9LQU5KSVtwLnR5cGVdLm5vcm1hbFxuICAgIDogcC50eXBlID09PSAnSycgJiYgcC5vd25lciA9PT0gJ2dvdGUnXG4gICAgICA/ICdcdTczODknXG4gICAgICA6IFBJRUNFX0tBTkpJW3AudHlwZV0ubm9ybWFsO1xuICBjb25zdCBwcm9tU3RyID0gbW92ZS5wcm9tb3RlID8gJ1x1NjIxMCcgOiAnJztcbiAgcmV0dXJuIGAke3NpZGVNYXJrfSR7ZGVzdFN0cn0ke2xhYmVsfSR7cHJvbVN0cn1gO1xufVxuIiwgImltcG9ydCB7XG4gIEFkdmljZU1vdmUsXG4gIEJvYXJkU3RhdGUsXG4gIEdhbWVNb2RlLFxuICBIYW5kUGllY2VUeXBlLFxuICBQaWVjZSxcbiAgU2lkZSxcbn0gZnJvbSAnLi90eXBlcyc7XG5pbXBvcnQgeyBIQU5EX09SREVSLCBpc0luQ2hlY2ssIFBJRUNFX0tBTkpJIH0gZnJvbSAnLi9zaG9naS9ydWxlcyc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgUmVjdCB7XG4gIHg6IG51bWJlcjtcbiAgeTogbnVtYmVyO1xuICB3OiBudW1iZXI7XG4gIGg6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBIYW5kU2xvdExheW91dCB7XG4gIHBpZWNlVHlwZTogSGFuZFBpZWNlVHlwZTtcbiAgcmVjdDogUmVjdDtcbiAgY291bnQ6IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBCb2FyZExheW91dCB7XG4gIHdpZHRoOiBudW1iZXI7XG4gIGhlaWdodDogbnVtYmVyO1xuICBib2FyZEZyYW1lOiBSZWN0O1xuICBib2FyZElubmVyOiBSZWN0O1xuICBjZWxsVzogbnVtYmVyO1xuICBjZWxsSDogbnVtYmVyO1xuICByaWdodFN0YW5kOiBSZWN0O1xuICBsZWZ0U3RhbmQ6IFJlY3Q7XG4gIGFkdmljZVBhbmVsOiBSZWN0O1xuICByaWdodFNsb3RzOiBIYW5kU2xvdExheW91dFtdO1xuICBsZWZ0U2xvdHM6IEhhbmRTbG90TGF5b3V0W107XG4gIGNvbXBhY3Q6IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgTW92ZUFuaW1hdGlvbiB7XG4gIHBpZWNlOiBQaWVjZTtcbiAgZnJvbVg6IG51bWJlcjtcbiAgZnJvbVk6IG51bWJlcjtcbiAgdG9YOiBudW1iZXI7XG4gIHRvWTogbnVtYmVyO1xuICB0b1I6IG51bWJlcjtcbiAgdG9DOiBudW1iZXI7XG4gIGVsYXBzZWQ6IG51bWJlcjtcbiAgZHVyYXRpb246IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBSZW5kZXJTdGF0ZSB7XG4gIGJvYXJkU3RhdGU6IEJvYXJkU3RhdGU7XG4gIHBsYXllclNpZGU6IFNpZGU7XG4gIHNlbGVjdGVkU3F1YXJlOiB7IHI6IG51bWJlcjsgYzogbnVtYmVyIH0gfCBudWxsO1xuICBzZWxlY3RlZEhhbmQ6IHsgc2lkZTogU2lkZTsgcGllY2VUeXBlOiBIYW5kUGllY2VUeXBlIH0gfCBudWxsO1xuICBsZWdhbFRhcmdldHM6IHsgcjogbnVtYmVyOyBjOiBudW1iZXIgfVtdO1xuICBhZHZpY2VNb3ZlczogQWR2aWNlTW92ZVtdO1xuICBhZHZpY2VBY3RpdmU6IGJvb2xlYW47XG4gIGN1cnNvcjogeyByOiBudW1iZXI7IGM6IG51bWJlciB9IHwgbnVsbDtcbiAgYW5pbWF0aW9uOiBNb3ZlQW5pbWF0aW9uIHwgbnVsbDtcbiAgdGltZTogbnVtYmVyO1xuICBpc1JlcGxheTogYm9vbGVhbjtcbiAgZ2FtZU1vZGU6IEdhbWVNb2RlO1xufVxuXG5jb25zdCBGSUxFX0xBQkVMUyA9IFsnXHVGRjE5JywgJ1x1RkYxOCcsICdcdUZGMTcnLCAnXHVGRjE2JywgJ1x1RkYxNScsICdcdUZGMTQnLCAnXHVGRjEzJywgJ1x1RkYxMicsICdcdUZGMTEnXTtcbmNvbnN0IFJBTktfTEFCRUxTID0gWydcdTRFMDAnLCAnXHU0RThDJywgJ1x1NEUwOScsICdcdTU2REInLCAnXHU0RTk0JywgJ1x1NTE2RCcsICdcdTRFMDMnLCAnXHU1MTZCJywgJ1x1NEU1RCddO1xuY29uc3QgSlBfRk9OVCA9XG4gICdcIkhpcmFnaW5vIE1pbmNobyBQcm9OXCIsIFwiWXUgTWluY2hvXCIsIFwiTm90byBTZXJpZiBDSksgSlBcIiwgXCJJUEFQR290aGljXCIsIFwiV2VuUXVhbllpIFplbiBIZWlcIiwgc2VyaWYnO1xuXG5leHBvcnQgY2xhc3MgU2hvZ2lSZW5kZXJlciB7XG4gIHByaXZhdGUgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudDtcbiAgcHJpdmF0ZSBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRDtcbiAgcHJpdmF0ZSB0YXRhbWlJbWc6IEhUTUxJbWFnZUVsZW1lbnQ7XG4gIHByaXZhdGUga2F5YUltZzogSFRNTEltYWdlRWxlbWVudDtcbiAgcHJpdmF0ZSBrb21hZGFpSW1nOiBIVE1MSW1hZ2VFbGVtZW50O1xuICBwcml2YXRlIGxheW91dDogQm9hcmRMYXlvdXQ7XG4gIHByaXZhdGUgZHByID0gMTtcbiAgcHJpdmF0ZSBmbGlwcGVkID0gZmFsc2U7XG5cbiAgY29uc3RydWN0b3IoY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudCkge1xuICAgIHRoaXMuY2FudmFzID0gY2FudmFzO1xuICAgIGNvbnN0IGN0eCA9IGNhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSB0aHJvdyBuZXcgRXJyb3IoJzJEIGNvbnRleHQgdW5hdmFpbGFibGUnKTtcbiAgICB0aGlzLmN0eCA9IGN0eDtcblxuICAgIHRoaXMudGF0YW1pSW1nID0gdGhpcy5sb2FkSW1hZ2UoJ2Fzc2V0cy9iYWNrZ3JvdW5kcy90YXRhbWlfcm9vbS5wbmcnKTtcbiAgICB0aGlzLmtheWFJbWcgPSB0aGlzLmxvYWRJbWFnZSgnYXNzZXRzL2JhY2tncm91bmRzL2theWFfd29vZC5wbmcnKTtcbiAgICB0aGlzLmtvbWFkYWlJbWcgPSB0aGlzLmxvYWRJbWFnZSgnYXNzZXRzL2JhY2tncm91bmRzL2tvbWFkYWlfd29vZC5wbmcnKTtcblxuICAgIHRoaXMubGF5b3V0ID0gdGhpcy5jb21wdXRlTGF5b3V0KHdpbmRvdy5pbm5lcldpZHRoLCB3aW5kb3cuaW5uZXJIZWlnaHQpO1xuICB9XG5cbiAgcHJpdmF0ZSBsb2FkSW1hZ2Uoc3JjOiBzdHJpbmcpOiBIVE1MSW1hZ2VFbGVtZW50IHtcbiAgICBjb25zdCBpbWcgPSBuZXcgSW1hZ2UoKTtcbiAgICBpbWcuc3JjID0gc3JjO1xuICAgIHJldHVybiBpbWc7XG4gIH1cblxuICBwdWJsaWMgc2V0RmxpcHBlZChmbGlwcGVkOiBib29sZWFuKTogdm9pZCB7XG4gICAgdGhpcy5mbGlwcGVkID0gZmxpcHBlZDtcbiAgfVxuXG4gIHB1YmxpYyBpc0ZsaXBwZWQoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuZmxpcHBlZDtcbiAgfVxuXG4gIHByaXZhdGUgdG9EaXNwbGF5UkMocjogbnVtYmVyLCBjOiBudW1iZXIpOiB7IGRyOiBudW1iZXI7IGRjOiBudW1iZXIgfSB7XG4gICAgcmV0dXJuIHRoaXMuZmxpcHBlZCA/IHsgZHI6IDggLSByLCBkYzogOCAtIGMgfSA6IHsgZHI6IHIsIGRjOiBjIH07XG4gIH1cblxuICBwcml2YXRlIGZyb21EaXNwbGF5UkMoZHI6IG51bWJlciwgZGM6IG51bWJlcik6IHsgcjogbnVtYmVyOyBjOiBudW1iZXIgfSB7XG4gICAgcmV0dXJuIHRoaXMuZmxpcHBlZCA/IHsgcjogOCAtIGRyLCBjOiA4IC0gZGMgfSA6IHsgcjogZHIsIGM6IGRjIH07XG4gIH1cblxuICBwdWJsaWMgcmVzaXplKHdpZHRoOiBudW1iZXIsIGhlaWdodDogbnVtYmVyKTogQm9hcmRMYXlvdXQge1xuICAgIHRoaXMuZHByID0gTWF0aC5taW4od2luZG93LmRldmljZVBpeGVsUmF0aW8gfHwgMSwgMik7XG4gICAgdGhpcy5jYW52YXMud2lkdGggPSBNYXRoLm1heCgxLCBNYXRoLmZsb29yKHdpZHRoICogdGhpcy5kcHIpKTtcbiAgICB0aGlzLmNhbnZhcy5oZWlnaHQgPSBNYXRoLm1heCgxLCBNYXRoLmZsb29yKGhlaWdodCAqIHRoaXMuZHByKSk7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUud2lkdGggPSBgJHt3aWR0aH1weGA7XG4gICAgdGhpcy5jYW52YXMuc3R5bGUuaGVpZ2h0ID0gYCR7aGVpZ2h0fXB4YDtcbiAgICB0aGlzLmxheW91dCA9IHRoaXMuY29tcHV0ZUxheW91dCh3aWR0aCwgaGVpZ2h0KTtcbiAgICByZXR1cm4gdGhpcy5sYXlvdXQ7XG4gIH1cblxuICBwdWJsaWMgZ2V0TGF5b3V0KCk6IEJvYXJkTGF5b3V0IHtcbiAgICByZXR1cm4gdGhpcy5sYXlvdXQ7XG4gIH1cblxuICBwdWJsaWMgZ2V0U3F1YXJlQ2VudGVyKHI6IG51bWJlciwgYzogbnVtYmVyKTogeyB4OiBudW1iZXI7IHk6IG51bWJlciB9IHtcbiAgICBjb25zdCB7IGJvYXJkSW5uZXIsIGNlbGxXLCBjZWxsSCB9ID0gdGhpcy5sYXlvdXQ7XG4gICAgY29uc3QgeyBkciwgZGMgfSA9IHRoaXMudG9EaXNwbGF5UkMociwgYyk7XG4gICAgcmV0dXJuIHtcbiAgICAgIHg6IGJvYXJkSW5uZXIueCArIChkYyArIDAuNSkgKiBjZWxsVyxcbiAgICAgIHk6IGJvYXJkSW5uZXIueSArIChkciArIDAuNSkgKiBjZWxsSCxcbiAgICB9O1xuICB9XG5cbiAgcHVibGljIGdldEhhbmRTbG90Q2VudGVyKHNpZGU6IFNpZGUsIHBpZWNlVHlwZTogSGFuZFBpZWNlVHlwZSk6IHsgeDogbnVtYmVyOyB5OiBudW1iZXIgfSB7XG4gICAgY29uc3QgcmlnaHRTaWRlOiBTaWRlID0gdGhpcy5mbGlwcGVkID8gJ2dvdGUnIDogJ3NlbnRlJztcbiAgICBjb25zdCBpc1JpZ2h0ID0gc2lkZSA9PT0gcmlnaHRTaWRlO1xuICAgIGNvbnN0IHNsb3RzID0gaXNSaWdodCA/IHRoaXMubGF5b3V0LnJpZ2h0U2xvdHMgOiB0aGlzLmxheW91dC5sZWZ0U2xvdHM7XG4gICAgY29uc3QgZm91bmQgPSBzbG90cy5maW5kKChzKSA9PiBzLnBpZWNlVHlwZSA9PT0gcGllY2VUeXBlKTtcbiAgICBpZiAoZm91bmQpIHtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIHg6IGZvdW5kLnJlY3QueCArIGZvdW5kLnJlY3QudyAqIDAuNSxcbiAgICAgICAgeTogZm91bmQucmVjdC55ICsgZm91bmQucmVjdC5oICogMC41LFxuICAgICAgfTtcbiAgICB9XG4gICAgY29uc3Qgc3RhbmQgPSBpc1JpZ2h0ID8gdGhpcy5sYXlvdXQucmlnaHRTdGFuZCA6IHRoaXMubGF5b3V0LmxlZnRTdGFuZDtcbiAgICByZXR1cm4geyB4OiBzdGFuZC54ICsgc3RhbmQudyAqIDAuNSwgeTogc3RhbmQueSArIHN0YW5kLmggKiAwLjUgfTtcbiAgfVxuXG4gIHByaXZhdGUgY29tcHV0ZUxheW91dCh3aWR0aDogbnVtYmVyLCBoZWlnaHQ6IG51bWJlcik6IEJvYXJkTGF5b3V0IHtcbiAgICBjb25zdCBjb21wYWN0ID0gaGVpZ2h0IDwgNDgwIHx8IHdpZHRoIDwgNjQwO1xuICAgIGNvbnN0IHRvcFNhZmUgPSBjb21wYWN0ID8gNDIgOiA1NjtcbiAgICBjb25zdCBib3R0b21TYWZlID0gY29tcGFjdCA/IDUwIDogNjg7XG4gICAgY29uc3Qgc2lkZVNhZmUgPSBjb21wYWN0ID8gMTAgOiAxODtcblxuICAgIGNvbnN0IGF2YWlsVyA9IE1hdGgubWF4KDI0MCwgd2lkdGggLSBzaWRlU2FmZSAqIDIpO1xuICAgIGNvbnN0IGF2YWlsSCA9IE1hdGgubWF4KDIwMCwgaGVpZ2h0IC0gdG9wU2FmZSAtIGJvdHRvbVNhZmUpO1xuXG4gICAgLy8gU2hvZ2kgY2VsbHMgYXJlIHNsaWdodGx5IHRhbGxlciB0aGFuIHdpZGUgKH4xIDogMS4wNylcbiAgICBjb25zdCBib2FyZEFzcGVjdCA9IDkgLyAoOSAqIDEuMDcpO1xuICAgIGNvbnN0IGxlZnRSYXRpbyA9IGNvbXBhY3QgPyAwLjI3IDogMC4yODtcbiAgICBjb25zdCByaWdodFJhdGlvID0gY29tcGFjdCA/IDAuNDggOiAwLjQ1O1xuICAgIGNvbnN0IGdhcCA9IGNvbXBhY3QgPyAxMCA6IDE2O1xuXG4gICAgY29uc3QgbWF4Qm9hcmRIID0gYXZhaWxIO1xuICAgIGNvbnN0IG1heEJvYXJkV0J5SCA9IG1heEJvYXJkSCAqIGJvYXJkQXNwZWN0O1xuICAgIGNvbnN0IG1heEJvYXJkV0J5VyA9IChhdmFpbFcgLSBnYXAgKiAyKSAvICgxICsgbGVmdFJhdGlvICsgcmlnaHRSYXRpbyk7XG5cbiAgICBjb25zdCBmcmFtZVcgPSBNYXRoLnJvdW5kKE1hdGgubWF4KDE4MCwgTWF0aC5taW4obWF4Qm9hcmRXQnlILCBtYXhCb2FyZFdCeVcpKSk7XG4gICAgY29uc3QgZnJhbWVIID0gTWF0aC5yb3VuZChmcmFtZVcgLyBib2FyZEFzcGVjdCk7XG5cbiAgICAvLyBVc2Ugc3BhcmUgaG9yaXpvbnRhbCByb29tIG9uIHdpZGUvc2hvcnQgc2NyZWVucyAobGlrZSA4NDR4MzkwIGxhbmRzY2FwZSkgZm9yIGEgcmVhZGFibGUgcmlnaHQgYWR2aWNlIGNvbHVtblxuICAgIGNvbnN0IHNwYXJlVyA9IE1hdGgubWF4KDAsIGF2YWlsVyAtIGZyYW1lVyAtIGdhcCAqIDIpO1xuICAgIGxldCBsZWZ0U3RhbmRXID0gTWF0aC5yb3VuZChcbiAgICAgIE1hdGgubWF4KFxuICAgICAgICBjb21wYWN0ID8gNjYgOiAxMTIsXG4gICAgICAgIE1hdGgubWluKGNvbXBhY3QgPyAxMjQgOiAxNjQsIE1hdGgubWF4KGZyYW1lVyAqIGxlZnRSYXRpbywgc3BhcmVXICogMC4zMikpLFxuICAgICAgKSxcbiAgICApO1xuICAgIGxldCByaWdodENvbFcgPSBNYXRoLnJvdW5kKFxuICAgICAgTWF0aC5tYXgoXG4gICAgICAgIGNvbXBhY3QgPyAxMzIgOiAxOTYsXG4gICAgICAgIE1hdGgubWluKGNvbXBhY3QgPyAyMjggOiAyNjgsIE1hdGgubWF4KGZyYW1lVyAqIHJpZ2h0UmF0aW8sIHNwYXJlVyAqIDAuNTYpKSxcbiAgICAgICksXG4gICAgKTtcblxuICAgIGlmIChsZWZ0U3RhbmRXICsgcmlnaHRDb2xXID4gc3BhcmVXICYmIHNwYXJlVyA+IDApIHtcbiAgICAgIGNvbnN0IHNjYWxlID0gc3BhcmVXIC8gKGxlZnRTdGFuZFcgKyByaWdodENvbFcpO1xuICAgICAgbGVmdFN0YW5kVyA9IE1hdGgubWF4KDUyLCBNYXRoLmZsb29yKGxlZnRTdGFuZFcgKiBzY2FsZSkpO1xuICAgICAgcmlnaHRDb2xXID0gTWF0aC5tYXgoOTYsIE1hdGguZmxvb3IocmlnaHRDb2xXICogc2NhbGUpKTtcbiAgICB9XG5cbiAgICBjb25zdCB0b3RhbFcgPSBsZWZ0U3RhbmRXICsgZ2FwICsgZnJhbWVXICsgZ2FwICsgcmlnaHRDb2xXO1xuICAgIGNvbnN0IHN0YXJ0WCA9IE1hdGgucm91bmQoTWF0aC5tYXgoc2lkZVNhZmUsICh3aWR0aCAtIHRvdGFsVykgKiAwLjUpKTtcbiAgICBjb25zdCBib2FyZFkgPSBNYXRoLnJvdW5kKHRvcFNhZmUgKyAoYXZhaWxIIC0gZnJhbWVIKSAqIDAuNSk7XG5cbiAgICBjb25zdCBib2FyZEZyYW1lOiBSZWN0ID0ge1xuICAgICAgeDogc3RhcnRYICsgbGVmdFN0YW5kVyArIGdhcCxcbiAgICAgIHk6IGJvYXJkWSxcbiAgICAgIHc6IGZyYW1lVyxcbiAgICAgIGg6IGZyYW1lSCxcbiAgICB9O1xuXG4gICAgY29uc3QgcGFkWCA9IE1hdGgubWF4KDExLCBmcmFtZVcgKiAwLjA0NCk7XG4gICAgY29uc3QgcGFkVG9wID0gTWF0aC5tYXgoMTUsIGZyYW1lSCAqIDAuMDUpO1xuICAgIGNvbnN0IHBhZEJvdCA9IE1hdGgubWF4KDExLCBmcmFtZUggKiAwLjAzOCk7XG5cbiAgICBjb25zdCBib2FyZElubmVyOiBSZWN0ID0ge1xuICAgICAgeDogYm9hcmRGcmFtZS54ICsgcGFkWCxcbiAgICAgIHk6IGJvYXJkRnJhbWUueSArIHBhZFRvcCxcbiAgICAgIHc6IGJvYXJkRnJhbWUudyAtIHBhZFggKiAyLFxuICAgICAgaDogYm9hcmRGcmFtZS5oIC0gcGFkVG9wIC0gcGFkQm90LFxuICAgIH07XG5cbiAgICBjb25zdCBjZWxsVyA9IGJvYXJkSW5uZXIudyAvIDk7XG4gICAgY29uc3QgY2VsbEggPSBib2FyZElubmVyLmggLyA5O1xuXG4gICAgLy8gUmlnaHQgY29sdW1uIHNwbGl0cyB2ZXJ0aWNhbGx5IGludG86IHRvcCBBZHZpY2UgUGFuZWwgKyBib3R0b20gUGxheWVyIEtvbWFkYWlcbiAgICBjb25zdCByaWdodENvbFggPSBib2FyZEZyYW1lLnggKyBib2FyZEZyYW1lLncgKyBnYXA7XG4gICAgY29uc3QgcmlnaHRHYXAgPSBjb21wYWN0ID8gOCA6IDEyO1xuICAgIGNvbnN0IGFkdmljZUggPSBNYXRoLnJvdW5kKFxuICAgICAgTWF0aC5tYXgoY29tcGFjdCA/IDExNiA6IDE3NiwgTWF0aC5taW4oY29tcGFjdCA/IDE2NCA6IDI2OCwgZnJhbWVIICogMC40NykpLFxuICAgICk7XG4gICAgY29uc3QgcmlnaHRTdGFuZEggPSBNYXRoLm1heChjb21wYWN0ID8gMTA0IDogMTY4LCBmcmFtZUggLSBhZHZpY2VIIC0gcmlnaHRHYXApO1xuICAgIGNvbnN0IGZpbmFsQWR2aWNlSCA9IE1hdGgubWF4KDg4LCBmcmFtZUggLSByaWdodFN0YW5kSCAtIHJpZ2h0R2FwKTtcblxuICAgIGNvbnN0IGFkdmljZVBhbmVsOiBSZWN0ID0ge1xuICAgICAgeDogcmlnaHRDb2xYLFxuICAgICAgeTogYm9hcmRGcmFtZS55LFxuICAgICAgdzogcmlnaHRDb2xXLFxuICAgICAgaDogZmluYWxBZHZpY2VILFxuICAgIH07XG5cbiAgICBjb25zdCByaWdodFN0YW5kOiBSZWN0ID0ge1xuICAgICAgeDogcmlnaHRDb2xYLFxuICAgICAgeTogYm9hcmRGcmFtZS55ICsgZnJhbWVIIC0gcmlnaHRTdGFuZEgsXG4gICAgICB3OiByaWdodENvbFcsXG4gICAgICBoOiByaWdodFN0YW5kSCxcbiAgICB9O1xuXG4gICAgLy8gT3Bwb25lbnQga29tYWRhaSBvbiB0aGUgTEVGVC1IQU5EIFNJREUgKHRvcC1hbGlnbmVkIHdpdGggYm9hcmQpXG4gICAgY29uc3QgbGVmdFN0YW5kSCA9IE1hdGgucm91bmQoXG4gICAgICBNYXRoLm1pbihmcmFtZUggKiAwLjY1LCBNYXRoLm1heChjb21wYWN0ID8gMTM2IDogMjIwLCBmcmFtZUggKiAwLjU2KSksXG4gICAgKTtcbiAgICBjb25zdCBsZWZ0U3RhbmQ6IFJlY3QgPSB7XG4gICAgICB4OiBzdGFydFgsXG4gICAgICB5OiBib2FyZEZyYW1lLnksXG4gICAgICB3OiBsZWZ0U3RhbmRXLFxuICAgICAgaDogbGVmdFN0YW5kSCxcbiAgICB9O1xuXG4gICAgcmV0dXJuIHtcbiAgICAgIHdpZHRoLFxuICAgICAgaGVpZ2h0LFxuICAgICAgYm9hcmRGcmFtZSxcbiAgICAgIGJvYXJkSW5uZXIsXG4gICAgICBjZWxsVyxcbiAgICAgIGNlbGxILFxuICAgICAgcmlnaHRTdGFuZCxcbiAgICAgIGxlZnRTdGFuZCxcbiAgICAgIGFkdmljZVBhbmVsLFxuICAgICAgcmlnaHRTbG90czogW10sXG4gICAgICBsZWZ0U2xvdHM6IFtdLFxuICAgICAgY29tcGFjdCxcbiAgICB9O1xuICB9XG5cbiAgcHJpdmF0ZSBjb21wdXRlSGFuZFNsb3RzKHN0YW5kOiBSZWN0LCBoYW5kczogUmVjb3JkPEhhbmRQaWVjZVR5cGUsIG51bWJlcj4sIGhlYWRlckg6IG51bWJlcik6IEhhbmRTbG90TGF5b3V0W10ge1xuICAgIGNvbnN0IG93bmVkID0gSEFORF9PUkRFUi5maWx0ZXIoKHB0KSA9PiBoYW5kc1twdF0gPiAwKTtcbiAgICBjb25zdCBpbm5lclBhZCA9IE1hdGgubWF4KDYsIHN0YW5kLncgKiAwLjA2KTtcbiAgICBjb25zdCBpbm5lclggPSBzdGFuZC54ICsgaW5uZXJQYWQ7XG4gICAgY29uc3QgaW5uZXJZID0gc3RhbmQueSArIGhlYWRlckggKyA0O1xuICAgIGNvbnN0IGlubmVyVyA9IHN0YW5kLncgLSBpbm5lclBhZCAqIDI7XG4gICAgY29uc3QgaW5uZXJIID0gc3RhbmQuaCAtIGhlYWRlckggLSBpbm5lclBhZCAtIDQ7XG5cbiAgICBjb25zdCBjb2xzID0gc3RhbmQudyA+PSAxMTAgPyAyIDogMTtcbiAgICBjb25zdCByb3dzID0gTWF0aC5tYXgoY29scyA9PT0gMiA/IDQgOiA3LCBNYXRoLmNlaWwob3duZWQubGVuZ3RoIC8gY29scykpO1xuICAgIGNvbnN0IHNsb3RXID0gaW5uZXJXIC8gY29scztcbiAgICBjb25zdCBzbG90SCA9IGlubmVySCAvIHJvd3M7XG5cbiAgICByZXR1cm4gb3duZWQubWFwKChwdCwgaWR4KSA9PiB7XG4gICAgICBjb25zdCBjb2wgPSBpZHggJSBjb2xzO1xuICAgICAgY29uc3Qgcm93ID0gTWF0aC5mbG9vcihpZHggLyBjb2xzKTtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIHBpZWNlVHlwZTogcHQsXG4gICAgICAgIGNvdW50OiBoYW5kc1twdF0sXG4gICAgICAgIHJlY3Q6IHtcbiAgICAgICAgICB4OiBpbm5lclggKyBjb2wgKiBzbG90VyxcbiAgICAgICAgICB5OiBpbm5lclkgKyByb3cgKiBzbG90SCxcbiAgICAgICAgICB3OiBzbG90VyxcbiAgICAgICAgICBoOiBzbG90SCxcbiAgICAgICAgfSxcbiAgICAgIH07XG4gICAgfSk7XG4gIH1cblxuICAvKiogSGl0IHRlc3QgcG9pbnRlciBjb29yZGluYXRlcyAoQ1NTIHB4KS4gKi9cbiAgcHVibGljIGhpdFRlc3QoXG4gICAgcHg6IG51bWJlcixcbiAgICBweTogbnVtYmVyLFxuICApOiB7IGtpbmQ6ICdib2FyZCc7IHI6IG51bWJlcjsgYzogbnVtYmVyIH0gfCB7IGtpbmQ6ICdoYW5kJzsgc2lkZTogU2lkZTsgcGllY2VUeXBlOiBIYW5kUGllY2VUeXBlIH0gfCBudWxsIHtcbiAgICBjb25zdCB7IGJvYXJkSW5uZXIsIGNlbGxXLCBjZWxsSCwgcmlnaHRTbG90cywgbGVmdFNsb3RzIH0gPSB0aGlzLmxheW91dDtcbiAgICBpZiAoXG4gICAgICBweCA+PSBib2FyZElubmVyLnggJiZcbiAgICAgIHB4IDwgYm9hcmRJbm5lci54ICsgYm9hcmRJbm5lci53ICYmXG4gICAgICBweSA+PSBib2FyZElubmVyLnkgJiZcbiAgICAgIHB5IDwgYm9hcmRJbm5lci55ICsgYm9hcmRJbm5lci5oXG4gICAgKSB7XG4gICAgICBjb25zdCBkYyA9IE1hdGguZmxvb3IoKHB4IC0gYm9hcmRJbm5lci54KSAvIGNlbGxXKTtcbiAgICAgIGNvbnN0IGRyID0gTWF0aC5mbG9vcigocHkgLSBib2FyZElubmVyLnkpIC8gY2VsbEgpO1xuICAgICAgaWYgKGRyID49IDAgJiYgZHIgPCA5ICYmIGRjID49IDAgJiYgZGMgPCA5KSB7XG4gICAgICAgIGNvbnN0IHsgciwgYyB9ID0gdGhpcy5mcm9tRGlzcGxheVJDKGRyLCBkYyk7XG4gICAgICAgIHJldHVybiB7IGtpbmQ6ICdib2FyZCcsIHIsIGMgfTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBjb25zdCByaWdodFNpZGU6IFNpZGUgPSB0aGlzLmZsaXBwZWQgPyAnZ290ZScgOiAnc2VudGUnO1xuICAgIGNvbnN0IGxlZnRTaWRlOiBTaWRlID0gdGhpcy5mbGlwcGVkID8gJ3NlbnRlJyA6ICdnb3RlJztcblxuICAgIGZvciAoY29uc3Qgc2xvdCBvZiByaWdodFNsb3RzKSB7XG4gICAgICBjb25zdCB7IHgsIHksIHcsIGggfSA9IHNsb3QucmVjdDtcbiAgICAgIGlmIChweCA+PSB4ICYmIHB4IDw9IHggKyB3ICYmIHB5ID49IHkgJiYgcHkgPD0geSArIGgpIHtcbiAgICAgICAgcmV0dXJuIHsga2luZDogJ2hhbmQnLCBzaWRlOiByaWdodFNpZGUsIHBpZWNlVHlwZTogc2xvdC5waWVjZVR5cGUgfTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBmb3IgKGNvbnN0IHNsb3Qgb2YgbGVmdFNsb3RzKSB7XG4gICAgICBjb25zdCB7IHgsIHksIHcsIGggfSA9IHNsb3QucmVjdDtcbiAgICAgIGlmIChweCA+PSB4ICYmIHB4IDw9IHggKyB3ICYmIHB5ID49IHkgJiYgcHkgPD0geSArIGgpIHtcbiAgICAgICAgcmV0dXJuIHsga2luZDogJ2hhbmQnLCBzaWRlOiBsZWZ0U2lkZSwgcGllY2VUeXBlOiBzbG90LnBpZWNlVHlwZSB9O1xuICAgICAgfVxuICAgIH1cblxuICAgIHJldHVybiBudWxsO1xuICB9XG5cbiAgcHVibGljIHJlbmRlcihyczogUmVuZGVyU3RhdGUpOiB2b2lkIHtcbiAgICB0aGlzLmZsaXBwZWQgPSBycy5wbGF5ZXJTaWRlID09PSAnZ290ZSc7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5jdHg7XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguc2NhbGUodGhpcy5kcHIsIHRoaXMuZHByKTtcblxuICAgIGNvbnN0IHsgd2lkdGgsIGhlaWdodCwgYm9hcmRGcmFtZSwgYm9hcmRJbm5lciwgY2VsbFcsIGNlbGxILCByaWdodFN0YW5kLCBsZWZ0U3RhbmQsIGNvbXBhY3QgfSA9XG4gICAgICB0aGlzLmxheW91dDtcblxuICAgIGNvbnN0IHJpZ2h0U2lkZTogU2lkZSA9IHRoaXMuZmxpcHBlZCA/ICdnb3RlJyA6ICdzZW50ZSc7XG4gICAgY29uc3QgbGVmdFNpZGU6IFNpZGUgPSB0aGlzLmZsaXBwZWQgPyAnc2VudGUnIDogJ2dvdGUnO1xuXG4gICAgLy8gVXBkYXRlIGhhbmQgc2xvdCBsYXlvdXRzIGZvciBjdXJyZW50IGNvdW50c1xuICAgIGNvbnN0IGhlYWRlckggPSBjb21wYWN0ID8gMjIgOiAyODtcbiAgICB0aGlzLmxheW91dC5yaWdodFNsb3RzID0gdGhpcy5jb21wdXRlSGFuZFNsb3RzKHJpZ2h0U3RhbmQsIHJzLmJvYXJkU3RhdGUuaGFuZHNbcmlnaHRTaWRlXSwgaGVhZGVySCk7XG4gICAgdGhpcy5sYXlvdXQubGVmdFNsb3RzID0gdGhpcy5jb21wdXRlSGFuZFNsb3RzKGxlZnRTdGFuZCwgcnMuYm9hcmRTdGF0ZS5oYW5kc1tsZWZ0U2lkZV0sIGhlYWRlckgpO1xuXG4gICAgLy8gMS4gVGF0YW1pIHBhcmxvciBiYWNrZ3JvdW5kIChjb3ZlciBmaXQpXG4gICAgdGhpcy5kcmF3VGF0YW1pQmFja2Ryb3AoY3R4LCB3aWR0aCwgaGVpZ2h0KTtcblxuICAgIC8vIDIuIFdvb2RlbiBTaG9naSBib2FyZCAoa2F5YSB3b29kICsgYmV2ZWwgKyBncmlkICsgY29vcmRpbmF0ZXMpXG4gICAgdGhpcy5kcmF3U2hvZ2lCb2FyZChjdHgsIGJvYXJkRnJhbWUsIGJvYXJkSW5uZXIsIGNlbGxXLCBjZWxsSCk7XG5cbiAgICAvLyAzLiBMYXN0IG1vdmUgc3VidGxlIHdhcm0gaGlnaGxpZ2h0XG4gICAgY29uc3QgbGFzdE1vdmUgPSBycy5ib2FyZFN0YXRlLmxhc3RNb3ZlO1xuICAgIGlmIChsYXN0TW92ZSkge1xuICAgICAgY29uc3QgdG9EaXNwID0gdGhpcy50b0Rpc3BsYXlSQyhsYXN0TW92ZS50b1IsIGxhc3RNb3ZlLnRvQyk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjE3LCAxNTUsIDM4LCAwLjI4KSc7XG4gICAgICBjdHguZmlsbFJlY3QoXG4gICAgICAgIGJvYXJkSW5uZXIueCArIHRvRGlzcC5kYyAqIGNlbGxXICsgMSxcbiAgICAgICAgYm9hcmRJbm5lci55ICsgdG9EaXNwLmRyICogY2VsbEggKyAxLFxuICAgICAgICBjZWxsVyAtIDIsXG4gICAgICAgIGNlbGxIIC0gMixcbiAgICAgICk7XG4gICAgICBpZiAobGFzdE1vdmUua2luZCA9PT0gJ21vdmUnKSB7XG4gICAgICAgIGNvbnN0IGZyb21EaXNwID0gdGhpcy50b0Rpc3BsYXlSQyhsYXN0TW92ZS5mcm9tUiwgbGFzdE1vdmUuZnJvbUMpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjE3LCAxNTUsIDM4LCAwLjE2KSc7XG4gICAgICAgIGN0eC5maWxsUmVjdChcbiAgICAgICAgICBib2FyZElubmVyLnggKyBmcm9tRGlzcC5kYyAqIGNlbGxXICsgMSxcbiAgICAgICAgICBib2FyZElubmVyLnkgKyBmcm9tRGlzcC5kciAqIGNlbGxIICsgMSxcbiAgICAgICAgICBjZWxsVyAtIDIsXG4gICAgICAgICAgY2VsbEggLSAyLFxuICAgICAgICApO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDQuIFNlbGVjdGVkIHNxdWFyZSBoaWdobGlnaHRcbiAgICBpZiAocnMuc2VsZWN0ZWRTcXVhcmUpIHtcbiAgICAgIGNvbnN0IHNlbERpc3AgPSB0aGlzLnRvRGlzcGxheVJDKHJzLnNlbGVjdGVkU3F1YXJlLnIsIHJzLnNlbGVjdGVkU3F1YXJlLmMpO1xuICAgICAgY29uc3Qgc3ggPSBib2FyZElubmVyLnggKyBzZWxEaXNwLmRjICogY2VsbFc7XG4gICAgICBjb25zdCBzeSA9IGJvYXJkSW5uZXIueSArIHNlbERpc3AuZHIgKiBjZWxsSDtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNDUsIDE4MCwgNDUsIDAuMzYpJztcbiAgICAgIGN0eC5maWxsUmVjdChzeCArIDEsIHN5ICsgMSwgY2VsbFcgLSAyLCBjZWxsSCAtIDIpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTgwLCA5NSwgMTAsIDAuOSknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuNTtcbiAgICAgIGN0eC5zdHJva2VSZWN0KHN4ICsgMiwgc3kgKyAyLCBjZWxsVyAtIDQsIGNlbGxIIC0gNCk7XG4gICAgfVxuXG4gICAgLy8gNS4gVGhpbiBSZWQgTGF5ZXIgKFx1ODU4NFx1MzA0NFx1OEQ2NFx1MzA0NFx1MzBFQ1x1MzBBNFx1MzBFNFx1MzBGQykgZm9yIGxlZ2FsIG1vdmVzIC8gZHJvcHNcbiAgICBpZiAocnMubGVnYWxUYXJnZXRzLmxlbmd0aCA+IDApIHtcbiAgICAgIGZvciAoY29uc3QgdCBvZiBycy5sZWdhbFRhcmdldHMpIHtcbiAgICAgICAgY29uc3QgdERpc3AgPSB0aGlzLnRvRGlzcGxheVJDKHQuciwgdC5jKTtcbiAgICAgICAgY29uc3QgdHggPSBib2FyZElubmVyLnggKyB0RGlzcC5kYyAqIGNlbGxXO1xuICAgICAgICBjb25zdCB0eSA9IGJvYXJkSW5uZXIueSArIHREaXNwLmRyICogY2VsbEg7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMjAsIDM4LCAzOCwgMC4yOCknO1xuICAgICAgICBjdHguZmlsbFJlY3QodHggKyAxLjUsIHR5ICsgMS41LCBjZWxsVyAtIDMsIGNlbGxIIC0gMyk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE5NSwgMjQsIDI0LCAwLjU4KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAxLjY7XG4gICAgICAgIGN0eC5zdHJva2VSZWN0KHR4ICsgMi41LCB0eSArIDIuNSwgY2VsbFcgLSA1LCBjZWxsSCAtIDUpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDYuIEtpbmcgaW4gY2hlY2sgcHVsc2luZyBjcmltc29uIGF1cmFcbiAgICBpZiAoaXNJbkNoZWNrKHJzLmJvYXJkU3RhdGUuZ3JpZCwgcnMuYm9hcmRTdGF0ZS50dXJuKSkge1xuICAgICAgdGhpcy5kcmF3Q2hlY2tBdXJhKGN0eCwgcnMuYm9hcmRTdGF0ZSwgYm9hcmRJbm5lciwgY2VsbFcsIGNlbGxILCBycy50aW1lKTtcbiAgICB9XG5cbiAgICAvLyA3LiBQaWVjZXMgb24gdGhlIDl4OSBib2FyZFxuICAgIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgICBmb3IgKGxldCBjID0gMDsgYyA8IDk7IGMrKykge1xuICAgICAgICBjb25zdCBwaWVjZSA9IHJzLmJvYXJkU3RhdGUuZ3JpZFtyXVtjXTtcbiAgICAgICAgaWYgKCFwaWVjZSkgY29udGludWU7XG4gICAgICAgIC8vIFNraXAgZGVzdGluYXRpb24gcGllY2Ugd2hpbGUgaXRzIHNsaWRlIGFuaW1hdGlvbiBpcyBwbGF5aW5nXG4gICAgICAgIGlmIChycy5hbmltYXRpb24gJiYgcnMuYW5pbWF0aW9uLnRvUiA9PT0gciAmJiBycy5hbmltYXRpb24udG9DID09PSBjKSBjb250aW51ZTtcbiAgICAgICAgY29uc3QgZGlzcCA9IHRoaXMudG9EaXNwbGF5UkMociwgYyk7XG4gICAgICAgIGNvbnN0IGN4ID0gYm9hcmRJbm5lci54ICsgKGRpc3AuZGMgKyAwLjUpICogY2VsbFc7XG4gICAgICAgIGNvbnN0IGN5ID0gYm9hcmRJbm5lci55ICsgKGRpc3AuZHIgKyAwLjUpICogY2VsbEg7XG4gICAgICAgIGNvbnN0IGlzU2VsZWN0ZWQgPSBycy5zZWxlY3RlZFNxdWFyZT8uciA9PT0gciAmJiBycy5zZWxlY3RlZFNxdWFyZT8uYyA9PT0gYztcbiAgICAgICAgdGhpcy5kcmF3UGllY2UoY3R4LCBwaWVjZSwgY3gsIGN5LCBjZWxsVywgY2VsbEgsIGlzU2VsZWN0ZWQgPyAxLjA3IDogMS4wKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyA4LiBCbHVlIENpcmNsZSBBZHZpY2UgTGF5ZXIgKFx1OTc1Mlx1NEUzOFx1MzBBMlx1MzBDOVx1MzBEMFx1MzBBNFx1MzBCOSlcbiAgICBpZiAocnMuYWR2aWNlQWN0aXZlICYmIHJzLmFkdmljZU1vdmVzLmxlbmd0aCA+IDApIHtcbiAgICAgIHRoaXMuZHJhd0FkdmljZU92ZXJsYXkoY3R4LCBycy5hZHZpY2VNb3ZlcywgYm9hcmRJbm5lciwgY2VsbFcsIGNlbGxILCBycy50aW1lKTtcbiAgICB9XG5cbiAgICAvLyA5LiBLZXlib2FyZCAvIEdhbWVwYWQgY3Vyc29yXG4gICAgaWYgKHJzLmN1cnNvcikge1xuICAgICAgY29uc3QgY3VyRGlzcCA9IHRoaXMudG9EaXNwbGF5UkMocnMuY3Vyc29yLnIsIHJzLmN1cnNvci5jKTtcbiAgICAgIGNvbnN0IGN4ID0gYm9hcmRJbm5lci54ICsgY3VyRGlzcC5kYyAqIGNlbGxXO1xuICAgICAgY29uc3QgY3kgPSBib2FyZElubmVyLnkgKyBjdXJEaXNwLmRyICogY2VsbEg7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgyNTUsIDI0OCwgMjIwLCAwLjkyKSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gMi41O1xuICAgICAgY3R4LnN0cm9rZVJlY3QoY3ggKyAzLCBjeSArIDMsIGNlbGxXIC0gNiwgY2VsbEggLSA2KTtcbiAgICB9XG5cbiAgICAvLyAxMC4gS29tYWRhaSAoUGllY2UgU3RhbmRzKSBcdTIwMTQgUGxheWVyIG9uIFJpZ2h0LCBPcHBvbmVudCBvbiBMZWZ0XG4gICAgY29uc3QgaXNTdHJhdGVneSA9IHJzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knO1xuICAgIGNvbnN0IHJpZ2h0U2lkZU5hbWUgPSByaWdodFNpZGUgPT09ICdzZW50ZScgPyAnXHU1MTQ4XHU2MjRCJyA6ICdcdTVGOENcdTYyNEInO1xuICAgIGNvbnN0IGxlZnRTaWRlTmFtZSA9IGxlZnRTaWRlID09PSAnc2VudGUnID8gJ1x1NTE0OFx1NjI0QicgOiAnXHU1RjhDXHU2MjRCJztcbiAgICBjb25zdCByaWdodFRpdGxlID0gaXNTdHJhdGVneVxuICAgICAgPyBgXHU2MzAxXHUzMDYxXHU5OUQyXHVGRjA4JHtyaWdodFNpZGVOYW1lfVx1MzBGQlx1ODFFQVx1NTIwNlx1RkYwOWBcbiAgICAgIDogYFx1NjMwMVx1MzA2MVx1OTlEMlx1RkYwOCR7cmlnaHRTaWRlTmFtZX1cdTMwRkJcdTMwNDJcdTMwNkFcdTMwNUZcdUZGMDlgO1xuICAgIGNvbnN0IGxlZnRUaXRsZSA9IGlzU3RyYXRlZ3lcbiAgICAgID8gYFx1NjMwMVx1MzA2MVx1OTlEMlx1RkYwOCR7bGVmdFNpZGVOYW1lfVx1MzBGQlx1NjI0Qlx1NTJENVx1RkYwOWBcbiAgICAgIDogYFx1NjMwMVx1MzA2MVx1OTlEMlx1RkYwOCR7bGVmdFNpZGVOYW1lfVx1MzBGQkNQVVx1RkYwOWA7XG5cbiAgICB0aGlzLmRyYXdLb21hZGFpKFxuICAgICAgY3R4LFxuICAgICAgcmlnaHRTdGFuZCxcbiAgICAgIHRoaXMubGF5b3V0LnJpZ2h0U2xvdHMsXG4gICAgICByaWdodFNpZGUsXG4gICAgICByaWdodFRpdGxlLFxuICAgICAgcnMuc2VsZWN0ZWRIYW5kLFxuICAgICAgcnMuYWR2aWNlQWN0aXZlID8gcnMuYWR2aWNlTW92ZXMgOiBbXSxcbiAgICAgIGhlYWRlckgsXG4gICAgICBycy50aW1lLFxuICAgICAgIXJzLmlzUmVwbGF5ICYmIHJzLmJvYXJkU3RhdGUudHVybiA9PT0gcmlnaHRTaWRlLFxuICAgICAgcnMucGxheWVyU2lkZSxcbiAgICApO1xuICAgIHRoaXMuZHJhd0tvbWFkYWkoXG4gICAgICBjdHgsXG4gICAgICBsZWZ0U3RhbmQsXG4gICAgICB0aGlzLmxheW91dC5sZWZ0U2xvdHMsXG4gICAgICBsZWZ0U2lkZSxcbiAgICAgIGxlZnRUaXRsZSxcbiAgICAgIHJzLnNlbGVjdGVkSGFuZCxcbiAgICAgIFtdLFxuICAgICAgaGVhZGVySCxcbiAgICAgIHJzLnRpbWUsXG4gICAgICAhcnMuaXNSZXBsYXkgJiYgcnMuYm9hcmRTdGF0ZS50dXJuID09PSBsZWZ0U2lkZSxcbiAgICAgIHJzLnBsYXllclNpZGUsXG4gICAgKTtcblxuICAgIC8vIDExLiBBY3RpdmUgc2xpZGUgYW5pbWF0aW9uIG9uIHRvcCBvZiBldmVyeXRoaW5nXG4gICAgaWYgKHJzLmFuaW1hdGlvbikge1xuICAgICAgY29uc3QgYSA9IHJzLmFuaW1hdGlvbjtcbiAgICAgIGNvbnN0IHQgPSBNYXRoLm1pbigxLCBhLmVsYXBzZWQgLyBhLmR1cmF0aW9uKTtcbiAgICAgIGNvbnN0IGVhc2UgPSAxIC0gTWF0aC5wb3coMSAtIHQsIDMpO1xuICAgICAgY29uc3QgeCA9IGEuZnJvbVggKyAoYS50b1ggLSBhLmZyb21YKSAqIGVhc2U7XG4gICAgICBjb25zdCB5ID0gYS5mcm9tWSArIChhLnRvWSAtIGEuZnJvbVkpICogZWFzZTtcbiAgICAgIGNvbnN0IGxpZnQgPSAxICsgTWF0aC5zaW4odCAqIE1hdGguUEkpICogMC4xMjtcbiAgICAgIHRoaXMuZHJhd1BpZWNlKGN0eCwgYS5waWVjZSwgeCwgeSwgY2VsbFcsIGNlbGxILCBsaWZ0KTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VGF0YW1pQmFja2Ryb3AoY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsIHc6IG51bWJlciwgaDogbnVtYmVyKTogdm9pZCB7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMWYxOTEyJztcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgdywgaCk7XG5cbiAgICBpZiAodGhpcy50YXRhbWlJbWcuY29tcGxldGUgJiYgdGhpcy50YXRhbWlJbWcubmF0dXJhbFdpZHRoID4gMCkge1xuICAgICAgY29uc3QgaXcgPSB0aGlzLnRhdGFtaUltZy5uYXR1cmFsV2lkdGg7XG4gICAgICBjb25zdCBpaCA9IHRoaXMudGF0YW1pSW1nLm5hdHVyYWxIZWlnaHQ7XG4gICAgICBjb25zdCBzY2FsZSA9IE1hdGgubWF4KHcgLyBpdywgaCAvIGloKTtcbiAgICAgIGNvbnN0IGR3ID0gaXcgKiBzY2FsZTtcbiAgICAgIGNvbnN0IGRoID0gaWggKiBzY2FsZTtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodGhpcy50YXRhbWlJbWcsICh3IC0gZHcpICogMC41LCAoaCAtIGRoKSAqIDAuNSwgZHcsIGRoKTtcbiAgICB9XG5cbiAgICAvLyBTdWJ0bGUgd2FybSBsYW50ZXJuIHZpZ25ldHRlIHNvIHRoZSBjZW50cmFsIGtheWEgYm9hcmQgc2hpbmVzXG4gICAgY29uc3QgZ3JhZCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudCh3ICogMC41LCBoICogMC41LCBNYXRoLm1pbih3LCBoKSAqIDAuMjUsIHcgKiAwLjUsIGggKiAwLjUsIE1hdGgubWF4KHcsIGgpICogMC43Mik7XG4gICAgZ3JhZC5hZGRDb2xvclN0b3AoMCwgJ3JnYmEoMCwgMCwgMCwgMC4wNCknKTtcbiAgICBncmFkLmFkZENvbG9yU3RvcCgxLCAncmdiYSgxMiwgOCwgNCwgMC41MiknKTtcbiAgICBjdHguZmlsbFN0eWxlID0gZ3JhZDtcbiAgICBjdHguZmlsbFJlY3QoMCwgMCwgdywgaCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTaG9naUJvYXJkKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIGZyYW1lOiBSZWN0LFxuICAgIGlubmVyOiBSZWN0LFxuICAgIGNlbGxXOiBudW1iZXIsXG4gICAgY2VsbEg6IG51bWJlcixcbiAgKTogdm9pZCB7XG4gICAgLy8gRHJvcCBzaGFkb3cgdW5kZXIgYm9hcmRcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zaGFkb3dDb2xvciA9ICdyZ2JhKDAsIDAsIDAsIDAuNTgpJztcbiAgICBjdHguc2hhZG93Qmx1ciA9IDI0O1xuICAgIGN0eC5zaGFkb3dPZmZzZXRZID0gODtcbiAgICBjdHguZmlsbFN0eWxlID0gJyNjODhlNDInO1xuICAgIGN0eC5maWxsUmVjdChmcmFtZS54LCBmcmFtZS55LCBmcmFtZS53LCBmcmFtZS5oKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgLy8gS2F5YSB3b29kIHN1cmZhY2UgdGV4dHVyZVxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5yZWN0KGZyYW1lLngsIGZyYW1lLnksIGZyYW1lLncsIGZyYW1lLmgpO1xuICAgIGN0eC5jbGlwKCk7XG4gICAgaWYgKHRoaXMua2F5YUltZy5jb21wbGV0ZSAmJiB0aGlzLmtheWFJbWcubmF0dXJhbFdpZHRoID4gMCkge1xuICAgICAgY3R4LmRyYXdJbWFnZSh0aGlzLmtheWFJbWcsIGZyYW1lLngsIGZyYW1lLnksIGZyYW1lLncsIGZyYW1lLmgpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb25zdCBncmFkID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KGZyYW1lLngsIGZyYW1lLnksIGZyYW1lLnggKyBmcmFtZS53LCBmcmFtZS55ICsgZnJhbWUuaCk7XG4gICAgICBncmFkLmFkZENvbG9yU3RvcCgwLCAnI2UyYjI2NycpO1xuICAgICAgZ3JhZC5hZGRDb2xvclN0b3AoMSwgJyNjOTkxNDInKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBncmFkO1xuICAgICAgY3R4LmZpbGxSZWN0KGZyYW1lLngsIGZyYW1lLnksIGZyYW1lLncsIGZyYW1lLmgpO1xuICAgIH1cbiAgICAvLyBHZW50bGUgYnJpZ2h0IHdhcm0gd2FzaCB0byBndWFyYW50ZWUgaGlnaCBpbmsgY29udHJhc3RcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyMzIsIDE4NSwgMC4xNCknO1xuICAgIGN0eC5maWxsUmVjdChmcmFtZS54LCBmcmFtZS55LCBmcmFtZS53LCBmcmFtZS5oKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgLy8gV29vZGVuIGJldmVsIGJvcmRlclxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjNWEzNTE0JztcbiAgICBjdHgubGluZVdpZHRoID0gMztcbiAgICBjdHguc3Ryb2tlUmVjdChmcmFtZS54ICsgMS41LCBmcmFtZS55ICsgMS41LCBmcmFtZS53IC0gMywgZnJhbWUuaCAtIDMpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwgMjM1LCAxOTAsIDAuNDUpJztcbiAgICBjdHgubGluZVdpZHRoID0gMTtcbiAgICBjdHguc3Ryb2tlUmVjdChmcmFtZS54ICsgMy41LCBmcmFtZS55ICsgMy41LCBmcmFtZS53IC0gNywgZnJhbWUuaCAtIDcpO1xuXG4gICAgLy8gOXg5IGNyaXNwIGluayBncmlkIGxpbmVzXG4gICAgY3R4LnN0cm9rZVN0eWxlID0gJyMyNDE4MGMnO1xuICAgIGN0eC5saW5lV2lkdGggPSAxLjE1O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8PSA5OyBpKyspIHtcbiAgICAgIGNvbnN0IHggPSBNYXRoLnJvdW5kKGlubmVyLnggKyBpICogY2VsbFcpICsgMC41O1xuICAgICAgY3R4Lm1vdmVUbyh4LCBpbm5lci55KTtcbiAgICAgIGN0eC5saW5lVG8oeCwgaW5uZXIueSArIGlubmVyLmgpO1xuICAgICAgY29uc3QgeSA9IE1hdGgucm91bmQoaW5uZXIueSArIGkgKiBjZWxsSCkgKyAwLjU7XG4gICAgICBjdHgubW92ZVRvKGlubmVyLngsIHkpO1xuICAgICAgY3R4LmxpbmVUbyhpbm5lci54ICsgaW5uZXIudywgeSk7XG4gICAgfVxuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIE91dGVyIGdyaWQgYm9yZGVyIHNsaWdodGx5IHRoaWNrZXJcbiAgICBjdHgubGluZVdpZHRoID0gMjtcbiAgICBjdHguc3Ryb2tlUmVjdChpbm5lci54LCBpbm5lci55LCBpbm5lci53LCBpbm5lci5oKTtcblxuICAgIC8vIDQgU3RhciBwb2ludHMgKFx1NjYxRiAtIGhvc2hpKSBhdCBpbnRlcnNlY3Rpb25zICgzLDMpLCAoMyw2KSwgKDYsMyksICg2LDYpXG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjMjQxODBjJztcbiAgICBjb25zdCBkb3RSID0gTWF0aC5tYXgoMi40LCBjZWxsVyAqIDAuMDU1KTtcbiAgICBmb3IgKGNvbnN0IHIgb2YgWzMsIDZdKSB7XG4gICAgICBmb3IgKGNvbnN0IGMgb2YgWzMsIDZdKSB7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyhpbm5lci54ICsgYyAqIGNlbGxXLCBpbm5lci55ICsgciAqIGNlbGxILCBkb3RSLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gVHJhZGl0aW9uYWwgY29vcmRpbmF0ZXMgKGFkYXB0ZWQgdG8gYm9hcmQgZmxpcClcbiAgICBjb25zdCBjb29yZFNpemUgPSBNYXRoLm1heCg5LCBNYXRoLm1pbigxMywgY2VsbFcgKiAwLjIyKSk7XG4gICAgY3R4LmZvbnQgPSBgNzAwICR7Y29vcmRTaXplfXB4ICR7SlBfRk9OVH1gO1xuICAgIGN0eC5maWxsU3R5bGUgPSAnIzNiMjQxMCc7XG4gICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcblxuICAgIGNvbnN0IHRvcExhYmVsWSA9IGZyYW1lLnkgKyAoaW5uZXIueSAtIGZyYW1lLnkpICogMC41NDtcbiAgICBmb3IgKGxldCBkYyA9IDA7IGRjIDwgOTsgZGMrKykge1xuICAgICAgY29uc3QgbG9naWNhbEMgPSB0aGlzLmZsaXBwZWQgPyA4IC0gZGMgOiBkYztcbiAgICAgIGN0eC5maWxsVGV4dChGSUxFX0xBQkVMU1tsb2dpY2FsQ10sIGlubmVyLnggKyAoZGMgKyAwLjUpICogY2VsbFcsIHRvcExhYmVsWSk7XG4gICAgfVxuXG4gICAgY29uc3QgcmlnaHRMYWJlbFggPSBpbm5lci54ICsgaW5uZXIudyArIChmcmFtZS54ICsgZnJhbWUudyAtIChpbm5lci54ICsgaW5uZXIudykpICogMC41MjtcbiAgICBmb3IgKGxldCBkciA9IDA7IGRyIDwgOTsgZHIrKykge1xuICAgICAgY29uc3QgbG9naWNhbFIgPSB0aGlzLmZsaXBwZWQgPyA4IC0gZHIgOiBkcjtcbiAgICAgIGN0eC5maWxsVGV4dChSQU5LX0xBQkVMU1tsb2dpY2FsUl0sIHJpZ2h0TGFiZWxYLCBpbm5lci55ICsgKGRyICsgMC41KSAqIGNlbGxIKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGRyYXdDaGVja0F1cmEoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgc3RhdGU6IEJvYXJkU3RhdGUsXG4gICAgaW5uZXI6IFJlY3QsXG4gICAgY2VsbFc6IG51bWJlcixcbiAgICBjZWxsSDogbnVtYmVyLFxuICAgIHRpbWU6IG51bWJlcixcbiAgKTogdm9pZCB7XG4gICAgZm9yIChsZXQgciA9IDA7IHIgPCA5OyByKyspIHtcbiAgICAgIGZvciAobGV0IGMgPSAwOyBjIDwgOTsgYysrKSB7XG4gICAgICAgIGNvbnN0IHAgPSBzdGF0ZS5ncmlkW3JdW2NdO1xuICAgICAgICBpZiAocCAmJiBwLm93bmVyID09PSBzdGF0ZS50dXJuICYmIHAudHlwZSA9PT0gJ0snKSB7XG4gICAgICAgICAgY29uc3QgZGlzcCA9IHRoaXMudG9EaXNwbGF5UkMociwgYyk7XG4gICAgICAgICAgY29uc3QgcHVsc2UgPSAwLjUgKyAwLjUgKiBNYXRoLnNpbih0aW1lICogNyk7XG4gICAgICAgICAgY29uc3QgY3ggPSBpbm5lci54ICsgKGRpc3AuZGMgKyAwLjUpICogY2VsbFc7XG4gICAgICAgICAgY29uc3QgY3kgPSBpbm5lci55ICsgKGRpc3AuZHIgKyAwLjUpICogY2VsbEg7XG4gICAgICAgICAgY29uc3QgZ3JhZCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChjeCwgY3ksIGNlbGxXICogMC4xLCBjeCwgY3ksIGNlbGxXICogMC42NSk7XG4gICAgICAgICAgZ3JhZC5hZGRDb2xvclN0b3AoMCwgYHJnYmEoMjIwLCAyMCwgMjAsICR7MC40MiArIHB1bHNlICogMC4yMn0pYCk7XG4gICAgICAgICAgZ3JhZC5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMjIwLCAyMCwgMjAsIDApJyk7XG4gICAgICAgICAgY3R4LmZpbGxTdHlsZSA9IGdyYWQ7XG4gICAgICAgICAgY3R4LmZpbGxSZWN0KGlubmVyLnggKyBkaXNwLmRjICogY2VsbFcsIGlubmVyLnkgKyBkaXNwLmRyICogY2VsbEgsIGNlbGxXLCBjZWxsSCk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBkcmF3QWR2aWNlT3ZlcmxheShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBhZHZpY2VNb3ZlczogQWR2aWNlTW92ZVtdLFxuICAgIGlubmVyOiBSZWN0LFxuICAgIGNlbGxXOiBudW1iZXIsXG4gICAgY2VsbEg6IG51bWJlcixcbiAgICB0aW1lOiBudW1iZXIsXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHB1bHNlID0gMC41ICsgMC41ICogTWF0aC5zaW4odGltZSAqIDQuNSk7XG5cbiAgICBmb3IgKGNvbnN0IGFkdiBvZiBhZHZpY2VNb3Zlcykge1xuICAgICAgY29uc3QgbSA9IGFkdi5tb3ZlO1xuICAgICAgY29uc3QgdG9EaXNwID0gdGhpcy50b0Rpc3BsYXlSQyhtLnRvUiwgbS50b0MpO1xuICAgICAgY29uc3QgdHggPSBpbm5lci54ICsgKHRvRGlzcC5kYyArIDAuNSkgKiBjZWxsVztcbiAgICAgIGNvbnN0IHR5ID0gaW5uZXIueSArICh0b0Rpc3AuZHIgKyAwLjUpICogY2VsbEg7XG4gICAgICBjb25zdCBpc1ByaW1hcnkgPSBhZHYucmFuayA9PT0gMTtcbiAgICAgIGNvbnN0IHJhZGl1cyA9IE1hdGgubWluKGNlbGxXLCBjZWxsSCkgKiAoaXNQcmltYXJ5ID8gMC40MiA6IDAuMzUpICsgcHVsc2UgKiAxLjY7XG5cbiAgICAgIC8vIFN1YnRsZSBjb25uZWN0aW5nIGxpbmUgZnJvbSBzb3VyY2Ugc3F1YXJlIGZvciBib2FyZCBtb3Zlc1xuICAgICAgaWYgKG0ua2luZCA9PT0gJ21vdmUnKSB7XG4gICAgICAgIGNvbnN0IGZyb21EaXNwID0gdGhpcy50b0Rpc3BsYXlSQyhtLmZyb21SLCBtLmZyb21DKTtcbiAgICAgICAgY29uc3QgZnggPSBpbm5lci54ICsgKGZyb21EaXNwLmRjICsgMC41KSAqIGNlbGxXO1xuICAgICAgICBjb25zdCBmeSA9IGlubmVyLnkgKyAoZnJvbURpc3AuZHIgKyAwLjUpICogY2VsbEg7XG4gICAgICAgIGN0eC5zYXZlKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGlzUHJpbWFyeSA/ICdyZ2JhKDI2LCAxMTUsIDIzMiwgMC43MiknIDogJ3JnYmEoNTksIDEzMCwgMjQ2LCAwLjQ1KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBpc1ByaW1hcnkgPyAyLjYgOiAxLjg7XG4gICAgICAgIGN0eC5zZXRMaW5lRGFzaChbNSwgNF0pO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8oZngsIGZ5KTtcbiAgICAgICAgY3R4LmxpbmVUbyh0eCwgdHkpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgLy8gU21hbGwgYmx1ZSByaW5nIGFyb3VuZCBzb3VyY2UgcGllY2VcbiAgICAgICAgY3R4LnNldExpbmVEYXNoKFtdKTtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKGZ4LCBmeSwgTWF0aC5taW4oY2VsbFcsIGNlbGxIKSAqIDAuMjIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHgucmVzdG9yZSgpO1xuICAgICAgfVxuXG4gICAgICAvLyBCbHVlIENpcmNsZSAoXHU5NzUyXHU0RTM4KSBvbiBkZXN0aW5hdGlvbiBzcXVhcmVcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKHR4LCB0eSwgcmFkaXVzLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gaXNQcmltYXJ5XG4gICAgICAgID8gYHJnYmEoMjYsIDExNSwgMjMyLCAkezAuMjIgKyBwdWxzZSAqIDAuMX0pYFxuICAgICAgICA6ICdyZ2JhKDU5LCAxMzAsIDI0NiwgMC4xNiknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBpc1ByaW1hcnkgPyAzLjIgOiAyLjI7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpc1ByaW1hcnkgPyAnIzE1NjVkOCcgOiAnIzNiODJmNic7XG4gICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgIC8vIElubmVyIGJyaWdodCBjcmlzcCByaW5nIGZvciAjMSByZWNvbW1lbmRlZCBtb3ZlXG4gICAgICBpZiAoaXNQcmltYXJ5KSB7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyh0eCwgdHksIHJhZGl1cyAtIDMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuMjtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTkxLCAyMTksIDI1NCwgMC44NSknO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZHJhd1BpZWNlKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIHBpZWNlOiBQaWVjZSxcbiAgICBjeDogbnVtYmVyLFxuICAgIGN5OiBudW1iZXIsXG4gICAgY2VsbFc6IG51bWJlcixcbiAgICBjZWxsSDogbnVtYmVyLFxuICAgIHNjYWxlID0gMS4wLFxuICApOiB2b2lkIHtcbiAgICAvLyBUcmFkaXRpb25hbCBncmFkdWF0ZWQgcGllY2Ugc2l6aW5nXG4gICAgY29uc3Qgc2l6ZUZhY3RvciA9XG4gICAgICBwaWVjZS50eXBlID09PSAnSydcbiAgICAgICAgPyAwLjkyXG4gICAgICAgIDogcGllY2UudHlwZSA9PT0gJ1InIHx8IHBpZWNlLnR5cGUgPT09ICdCJ1xuICAgICAgICAgID8gMC45XG4gICAgICAgICAgOiBwaWVjZS50eXBlID09PSAnUCdcbiAgICAgICAgICAgID8gMC44XG4gICAgICAgICAgICA6IDAuODU7XG5cbiAgICBjb25zdCBwdyA9IGNlbGxXICogc2l6ZUZhY3RvciAqIHNjYWxlO1xuICAgIGNvbnN0IHBoID0gY2VsbEggKiBzaXplRmFjdG9yICogc2NhbGU7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoY3gsIGN5KTtcbiAgICBjb25zdCBzaG91bGRSb3RhdGUgPSB0aGlzLmZsaXBwZWQgPyBwaWVjZS5vd25lciA9PT0gJ3NlbnRlJyA6IHBpZWNlLm93bmVyID09PSAnZ290ZSc7XG4gICAgaWYgKHNob3VsZFJvdGF0ZSkge1xuICAgICAgY3R4LnJvdGF0ZShNYXRoLlBJKTtcbiAgICB9XG5cbiAgICAvLyBBdXRoZW50aWMgNS1zaWRlZCBTaG9naSBrb21hIHBlbnRhZ29uXG4gICAgY29uc3QgdG9wWSA9IC1waCAqIDAuNDg7XG4gICAgY29uc3Qgc2hvdWxkZXJZID0gLXBoICogMC4yNztcbiAgICBjb25zdCBib3RZID0gcGggKiAwLjQ3O1xuICAgIGNvbnN0IHNob3VsZGVyWCA9IHB3ICogMC4zNTtcbiAgICBjb25zdCBiYXNlWCA9IHB3ICogMC40NTtcblxuICAgIGNvbnN0IHRyYWNlS29tYSA9IChvZmZzZXRZID0gMCkgPT4ge1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbygwLCB0b3BZICsgb2Zmc2V0WSk7XG4gICAgICBjdHgubGluZVRvKHNob3VsZGVyWCwgc2hvdWxkZXJZICsgb2Zmc2V0WSk7XG4gICAgICBjdHgubGluZVRvKGJhc2VYLCBib3RZICsgb2Zmc2V0WSk7XG4gICAgICBjdHgubGluZVRvKC1iYXNlWCwgYm90WSArIG9mZnNldFkpO1xuICAgICAgY3R4LmxpbmVUbygtc2hvdWxkZXJYLCBzaG91bGRlclkgKyBvZmZzZXRZKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICB9O1xuXG4gICAgLy8gU29mdCBkcm9wIHNoYWRvd1xuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnNoYWRvd0NvbG9yID0gJ3JnYmEoMTUsIDgsIDIsIDAuNDUpJztcbiAgICBjdHguc2hhZG93Qmx1ciA9IDU7XG4gICAgY3R4LnNoYWRvd09mZnNldFggPSAxLjU7XG4gICAgY3R4LnNoYWRvd09mZnNldFkgPSAyLjU7XG4gICAgdHJhY2VLb21hKCk7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjYzQ5NjU2JztcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAvLyAzRCB3b29kZW4gdGhpY2tuZXNzIGJldmVsIGF0IGJvdHRvbVxuICAgIHRyYWNlS29tYSgyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gJyM5YTZkMzYnO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICAvLyBNYWluIGJveHdvb2QgZmFjZSBncmFkaWVudFxuICAgIHRyYWNlS29tYSgpO1xuICAgIGNvbnN0IGdyYWQgPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQoMCwgdG9wWSwgMCwgYm90WSk7XG4gICAgZ3JhZC5hZGRDb2xvclN0b3AoMCwgJyNmYWU2YmMnKTtcbiAgICBncmFkLmFkZENvbG9yU3RvcCgwLjU1LCAnI2VmZDA5NCcpO1xuICAgIGdyYWQuYWRkQ29sb3JTdG9wKDEsICcjZDliMDZhJyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGdyYWQ7XG4gICAgY3R4LmZpbGwoKTtcblxuICAgIC8vIFN1YnRsZSB3b29kIG91dGxpbmUgJiBpbm5lciBoaWdobGlnaHRcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzZmNDgxZCc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDEuMjtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBLYW5qaSBjaGFyYWN0ZXJcbiAgICBjb25zdCBlbnRyeSA9IFBJRUNFX0tBTkpJW3BpZWNlLnR5cGVdO1xuICAgIGNvbnN0IGthbmppID0gcGllY2UucHJvbW90ZWRcbiAgICAgID8gZW50cnkucHJvbW90ZWQgPz8gZW50cnkubm9ybWFsXG4gICAgICA6IHBpZWNlLm93bmVyID09PSAnZ290ZScgJiYgZW50cnkuZ290ZU5vcm1hbFxuICAgICAgICA/IGVudHJ5LmdvdGVOb3JtYWxcbiAgICAgICAgOiBlbnRyeS5ub3JtYWw7XG5cbiAgICBjb25zdCBmb250U2l6ZSA9IE1hdGgucm91bmQocGggKiAwLjU2KTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHtmb250U2l6ZX1weCAke0pQX0ZPTlR9YDtcbiAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgIGN0eC5maWxsU3R5bGUgPSBwaWVjZS5wcm9tb3RlZCA/ICcjYjkxYzFjJyA6ICcjMWIxMjBiJztcbiAgICBjdHguZmlsbFRleHQoa2FuamksIDAsIHBoICogMC4wNik7XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3S29tYWRhaShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBzdGFuZDogUmVjdCxcbiAgICBzbG90czogSGFuZFNsb3RMYXlvdXRbXSxcbiAgICBzaWRlOiBTaWRlLFxuICAgIHRpdGxlOiBzdHJpbmcsXG4gICAgc2VsZWN0ZWRIYW5kOiB7IHNpZGU6IFNpZGU7IHBpZWNlVHlwZTogSGFuZFBpZWNlVHlwZSB9IHwgbnVsbCxcbiAgICBhZHZpY2VNb3ZlczogQWR2aWNlTW92ZVtdLFxuICAgIGhlYWRlckg6IG51bWJlcixcbiAgICB0aW1lOiBudW1iZXIsXG4gICAgaXNBY3RpdmVUdXJuID0gZmFsc2UsXG4gICAgYWR2aXNlZFNpZGU6IFNpZGUgPSAnc2VudGUnLFxuICApOiB2b2lkIHtcbiAgICAvLyBXb29kZW4gc3RhbmQgc2hhZG93ICsga2V5YWtpIHRleHR1cmVcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zaGFkb3dDb2xvciA9ICdyZ2JhKDAsIDAsIDAsIDAuNSknO1xuICAgIGN0eC5zaGFkb3dCbHVyID0gMTY7XG4gICAgY3R4LnNoYWRvd09mZnNldFkgPSA1O1xuICAgIGN0eC5maWxsU3R5bGUgPSAnIzRhMmMxNic7XG4gICAgY3R4LmZpbGxSZWN0KHN0YW5kLngsIHN0YW5kLnksIHN0YW5kLncsIHN0YW5kLmgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgucmVjdChzdGFuZC54LCBzdGFuZC55LCBzdGFuZC53LCBzdGFuZC5oKTtcbiAgICBjdHguY2xpcCgpO1xuICAgIGlmICh0aGlzLmtvbWFkYWlJbWcuY29tcGxldGUgJiYgdGhpcy5rb21hZGFpSW1nLm5hdHVyYWxXaWR0aCA+IDApIHtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodGhpcy5rb21hZGFpSW1nLCBzdGFuZC54LCBzdGFuZC55LCBzdGFuZC53LCBzdGFuZC5oKTtcbiAgICB9IGVsc2Uge1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjNWIzNzFjJztcbiAgICAgIGN0eC5maWxsUmVjdChzdGFuZC54LCBzdGFuZC55LCBzdGFuZC53LCBzdGFuZC5oKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIFRyaW0gYm9yZGVyICh3YXJtIGdvbGQgZ2xvdyB3aGVuIGFjdGl2ZSBzaWRlKVxuICAgIGN0eC5zdHJva2VTdHlsZSA9IGlzQWN0aXZlVHVybiA/ICcjZjRkMjhiJyA6ICcjMmQxODBhJztcbiAgICBjdHgubGluZVdpZHRoID0gaXNBY3RpdmVUdXJuID8gMi42IDogMi4yO1xuICAgIGN0eC5zdHJva2VSZWN0KHN0YW5kLnggKyAxLCBzdGFuZC55ICsgMSwgc3RhbmQudyAtIDIsIHN0YW5kLmggLSAyKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpc0FjdGl2ZVR1cm4gPyAncmdiYSgyNDQsIDIxMCwgMTM5LCAwLjU1KScgOiAncmdiYSgyNDAsIDIwMCwgMTQwLCAwLjI4KSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDE7XG4gICAgY3R4LnN0cm9rZVJlY3Qoc3RhbmQueCArIDMuNSwgc3RhbmQueSArIDMuNSwgc3RhbmQudyAtIDcsIHN0YW5kLmggLSA3KTtcblxuICAgIC8vIEhlYWRlciBzdHJpcFxuICAgIGN0eC5maWxsU3R5bGUgPSBpc0FjdGl2ZVR1cm4gPyAncmdiYSg0MiwgMjYsIDEwLCAwLjcyKScgOiAncmdiYSgyMCwgMTEsIDUsIDAuNTUpJztcbiAgICBjdHguZmlsbFJlY3Qoc3RhbmQueCArIDIsIHN0YW5kLnkgKyAyLCBzdGFuZC53IC0gNCwgaGVhZGVySCk7XG4gICAgY29uc3QgdGl0bGVTaXplID0gTWF0aC5tYXgoOS41LCBNYXRoLm1pbigxMi41LCBzdGFuZC53ICogMC4wODUpKTtcbiAgICBjdHguZm9udCA9IGA3MDAgJHt0aXRsZVNpemV9cHggJHtKUF9GT05UfWA7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGlzQWN0aXZlVHVybiA/ICcjZmZlNmE4JyA6ICcjZjNkZmMwJztcbiAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgIGN0eC5maWxsVGV4dCh0aXRsZSwgc3RhbmQueCArIHN0YW5kLncgKiAwLjUsIHN0YW5kLnkgKyAyICsgaGVhZGVySCAqIDAuNSwgc3RhbmQudyAtIDgpO1xuXG4gICAgaWYgKHNsb3RzLmxlbmd0aCA9PT0gMCkge1xuICAgICAgY3R4LmZvbnQgPSBgNDAwICR7TWF0aC5tYXgoMTAsIHRpdGxlU2l6ZSAtIDEpfXB4ICR7SlBfRk9OVH1gO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDI0MywgMjIzLCAxOTIsIDAuNDIpJztcbiAgICAgIGN0eC5maWxsVGV4dCgnXHUzMDZBXHUzMDU3Jywgc3RhbmQueCArIHN0YW5kLncgKiAwLjUsIHN0YW5kLnkgKyBoZWFkZXJIICsgKHN0YW5kLmggLSBoZWFkZXJIKSAqIDAuNSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgY29uc3QgcHVsc2UgPSAwLjUgKyAwLjUgKiBNYXRoLnNpbih0aW1lICogNC41KTtcblxuICAgIGZvciAoY29uc3Qgc2xvdCBvZiBzbG90cykge1xuICAgICAgY29uc3QgeyB4LCB5LCB3LCBoIH0gPSBzbG90LnJlY3Q7XG4gICAgICBjb25zdCBpc1NlbGVjdGVkID1cbiAgICAgICAgc2VsZWN0ZWRIYW5kICE9PSBudWxsICYmXG4gICAgICAgIHNlbGVjdGVkSGFuZC5zaWRlID09PSBzaWRlICYmXG4gICAgICAgIHNlbGVjdGVkSGFuZC5waWVjZVR5cGUgPT09IHNsb3QucGllY2VUeXBlO1xuICAgICAgY29uc3QgaXNBZHZpc2VkRHJvcCA9XG4gICAgICAgIHNpZGUgPT09IGFkdmlzZWRTaWRlICYmXG4gICAgICAgIGFkdmljZU1vdmVzLnNvbWUoXG4gICAgICAgICAgKGEpID0+IGEubW92ZS5raW5kID09PSAnZHJvcCcgJiYgYS5tb3ZlLnBpZWNlVHlwZSA9PT0gc2xvdC5waWVjZVR5cGUsXG4gICAgICAgICk7XG5cbiAgICAgIGlmIChpc1NlbGVjdGVkKSB7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNDUsIDE4MCwgNDUsIDAuMzUpJztcbiAgICAgICAgY3R4LmZpbGxSZWN0KHggKyAyLCB5ICsgMiwgdyAtIDQsIGggLSA0KTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNmNWI0MmQnO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gMjtcbiAgICAgICAgY3R4LnN0cm9rZVJlY3QoeCArIDIsIHkgKyAyLCB3IC0gNCwgaCAtIDQpO1xuICAgICAgfVxuXG4gICAgICBpZiAoaXNBZHZpc2VkRHJvcCkge1xuICAgICAgICBjdHguc2F2ZSgpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoeCArIHcgKiAwLjUsIHkgKyBoICogMC41LCBNYXRoLm1pbih3LCBoKSAqIDAuNDQgKyBwdWxzZSAqIDEuNSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjYsIDExNSwgMjMyLCAwLjI1KSc7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjM2I4MmY2JztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuNDtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHgucmVzdG9yZSgpO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBwaWVjZURpbSA9IE1hdGgubWluKHcgKiAwLjg4LCBoICogMC44OCwgdGhpcy5sYXlvdXQuY2VsbFcgKiAxLjA1KTtcbiAgICAgIHRoaXMuZHJhd1BpZWNlKFxuICAgICAgICBjdHgsXG4gICAgICAgIHsgdHlwZTogc2xvdC5waWVjZVR5cGUsIG93bmVyOiBzaWRlLCBwcm9tb3RlZDogZmFsc2UgfSxcbiAgICAgICAgeCArIHcgKiAwLjUsXG4gICAgICAgIHkgKyBoICogMC41LFxuICAgICAgICBwaWVjZURpbSxcbiAgICAgICAgcGllY2VEaW0gKiAxLjA2LFxuICAgICAgICBpc1NlbGVjdGVkID8gMS4wOCA6IDEuMCxcbiAgICAgICk7XG5cbiAgICAgIGlmIChzbG90LmNvdW50ID4gMSkge1xuICAgICAgICBjb25zdCBiYWRnZVIgPSBNYXRoLm1heCg4LCBwaWVjZURpbSAqIDAuMik7XG4gICAgICAgIGNvbnN0IGJ4ID0geCArIHcgLSBiYWRnZVIgLSAzO1xuICAgICAgICBjb25zdCBieSA9IHkgKyBoIC0gYmFkZ2VSIC0gMztcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKGJ4LCBieSwgYmFkZ2VSLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzhiMWUxZSc7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZjZlNGMxJztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuMjtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHguZm9udCA9IGA3MDAgJHtNYXRoLnJvdW5kKGJhZGdlUiAqIDEuMjUpfXB4IHNhbnMtc2VyaWZgO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJyNmZmY4ZWMnO1xuICAgICAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgICAgIGN0eC50ZXh0QmFzZWxpbmUgPSAnbWlkZGxlJztcbiAgICAgICAgY3R4LmZpbGxUZXh0KFN0cmluZyhzbG90LmNvdW50KSwgYngsIGJ5ICsgMC41KTtcbiAgICAgIH1cbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBCb2FyZFN0YXRlLCBNb3ZlIH0gZnJvbSAnLi4vdHlwZXMnO1xuaW1wb3J0IHtcbiAgYXBwbHlNb3ZlLFxuICBmaW5kS2luZyxcbiAgaXNDaGVja21hdGUsXG4gIGlzSW5DaGVjayxcbiAgaXNTcXVhcmVBdHRhY2tlZCxcbiAgb3Bwb25lbnQsXG4gIFBJRUNFX0ZVTExfTkFNRSxcbn0gZnJvbSAnLi9ydWxlcyc7XG5cbmNvbnN0IFBJRUNFX1ZBTFVFX1NJTVBMRTogUmVjb3JkPHN0cmluZywgbnVtYmVyPiA9IHtcbiAgSzogMTUwMDAsXG4gIFI6IDEwMDAsXG4gIEI6IDg2MCxcbiAgRzogNTgwLFxuICBTOiA1MTAsXG4gIE46IDM2MCxcbiAgTDogMzMwLFxuICBQOiAxMDAsXG59O1xuXG5mdW5jdGlvbiBnZXRQaWVjZUxhYmVsKHR5cGU6IGtleW9mIHR5cGVvZiBQSUVDRV9GVUxMX05BTUUsIHByb21vdGVkOiBib29sZWFuKTogc3RyaW5nIHtcbiAgY29uc3QgZW50cnkgPSBQSUVDRV9GVUxMX05BTUVbdHlwZV07XG4gIHJldHVybiBwcm9tb3RlZCAmJiBlbnRyeS5wcm9tb3RlZCA/IGVudHJ5LnByb21vdGVkIDogZW50cnkubm9ybWFsO1xufVxuXG4vKipcbiAqIEdlbmVyYXRlIGEgY2xlYXIsIGNvbmNpc2UgSmFwYW5lc2UgZXhwbGFuYXRpb24gb2Ygd2h5IGEgcmVjb21tZW5kZWQgbW92ZSBpcyBzdHJvbmcuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBleHBsYWluUmVjb21tZW5kZWRNb3ZlKFxuICBzdGF0ZTogQm9hcmRTdGF0ZSxcbiAgbW92ZTogTW92ZSxcbiAgc2NvcmU6IG51bWJlcixcbiAgaXNNYXRlID0gZmFsc2UsXG4pOiBzdHJpbmcge1xuICBjb25zdCBzaWRlID0gc3RhdGUudHVybjtcbiAgY29uc3Qgb3BwID0gb3Bwb25lbnQoc2lkZSk7XG4gIGNvbnN0IG5leHQgPSBhcHBseU1vdmUoc3RhdGUsIG1vdmUpO1xuICBjb25zdCB3YXNJbkNoZWNrID0gaXNJbkNoZWNrKHN0YXRlLmdyaWQsIHNpZGUpO1xuICBjb25zdCBnaXZlc0NoZWNrID0gaXNJbkNoZWNrKG5leHQuZ3JpZCwgb3BwKTtcblxuICAvLyAxLiBJbW1lZGlhdGUgY2hlY2ttYXRlIG9yIGZvcmNlZCBtYXRlIGxpbmVcbiAgaWYgKGdpdmVzQ2hlY2sgJiYgaXNDaGVja21hdGUobmV4dCkpIHtcbiAgICByZXR1cm4gJ1x1MzA1M1x1MzA2RVx1NEUwMFx1NjI0Qlx1MzA2N1x1NzZGOFx1NjI0Qlx1NzM4OVx1MzA5Mlx1OEE3MFx1MzA3Rlx1MzA2Qlx1OEZGRFx1MzA0NFx1OEZCQ1x1MzA4MVx1MzA3RVx1MzA1OSc7XG4gIH1cbiAgaWYgKGlzTWF0ZSB8fCBzY29yZSA+PSA5MDAwMCkge1xuICAgIHJldHVybiAnXHU4QTcwXHUzMDdGXHU3QjRCXHUzMDZCXHU1MTY1XHUzMDhCXHU2QzdBXHUzMDgxXHU2MjRCXHUzMDY3XHUzMDU5XHUzMDAyXHU3OEJBXHU1QjlGXHUzMDZCXHU0RUQ1XHU3NTU5XHUzMDgxXHUzMDdFXHUzMDU3XHUzMDg3XHUzMDQ2JztcbiAgfVxuXG4gIC8vIDIuIEVzY2FwaW5nIGNoZWNrXG4gIGlmICh3YXNJbkNoZWNrKSB7XG4gICAgaWYgKG1vdmUua2luZCA9PT0gJ21vdmUnICYmIG1vdmUuY2FwdHVyZWQpIHtcbiAgICAgIGNvbnN0IGNhcE5hbWUgPSBnZXRQaWVjZUxhYmVsKG1vdmUuY2FwdHVyZWQudHlwZSwgbW92ZS5jYXB0dXJlZC5wcm9tb3RlZCk7XG4gICAgICByZXR1cm4gYFx1NzM4Qlx1NjI0Qlx1MzA1N1x1MzA2Nlx1MzA0RFx1MzA1RiR7Y2FwTmFtZX1cdTMwOTJcdTUzRDZcdTMwOEFcdTMwMDFcdTMwRDRcdTMwRjNcdTMwQzFcdTMwOTJcdTUyMDdcdTMwOEFcdTYyOUNcdTMwNTFcdTMwN0VcdTMwNTlgO1xuICAgIH1cbiAgICBpZiAobW92ZS5raW5kID09PSAnbW92ZScgJiYgbW92ZS5waWVjZS50eXBlID09PSAnSycpIHtcbiAgICAgIHJldHVybiAnXHU3Mzg5XHUzMDkyXHU1Qjg5XHU1MTY4XHUzMDZBXHU0RjREXHU3RjZFXHUzMDc4XHU5MDAzXHUzMDRDXHUzMDU3XHUzMDY2XHU3MzhCXHU2MjRCXHUzMDkyXHU1NkRFXHU5MDdGXHUzMDU3XHUzMDdFXHUzMDU5JztcbiAgICB9XG4gICAgaWYgKG1vdmUua2luZCA9PT0gJ2Ryb3AnKSB7XG4gICAgICBjb25zdCBwTmFtZSA9IGdldFBpZWNlTGFiZWwobW92ZS5waWVjZVR5cGUsIGZhbHNlKTtcbiAgICAgIHJldHVybiBgJHtwTmFtZX1cdTMwOTJcdTU0MDhcdTk5RDJcdTMwNTdcdTMwNjZcdTczOEJcdTYyNEJcdTMwOTJcdTk2MzJcdTMwNEVcdTMwN0VcdTMwNTlgO1xuICAgIH1cbiAgICByZXR1cm4gJ1x1NzM4Qlx1NjI0Qlx1MzA5Mlx1OTYzMlx1MzA0RVx1MzA2NFx1MzA2NFx1NTNEN1x1MzA1MVx1MzA2RVx1NUY2Mlx1MzA5Mlx1NjU3NFx1MzA0OFx1MzA3RVx1MzA1OSc7XG4gIH1cblxuICAvLyAzLiBHaXZlcyBjaGVja1xuICBpZiAoZ2l2ZXNDaGVjaykge1xuICAgIGlmIChtb3ZlLmtpbmQgPT09ICdtb3ZlJyAmJiBtb3ZlLmNhcHR1cmVkKSB7XG4gICAgICBjb25zdCBjYXBOYW1lID0gZ2V0UGllY2VMYWJlbChtb3ZlLmNhcHR1cmVkLnR5cGUsIG1vdmUuY2FwdHVyZWQucHJvbW90ZWQpO1xuICAgICAgcmV0dXJuIGAke2NhcE5hbWV9XHUzMDkyXHU1M0Q2XHUzMDhBXHUzMDZBXHUzMDRDXHUzMDg5XHU3MzhCXHU2MjRCXHUzMDkyXHUzMDRCXHUzMDUxXHUzMDAxXHU0RTNCXHU1QzBFXHU2QTI5XHUzMDkyXHU2M0UxXHUzMDhBXHUzMDdFXHUzMDU5YDtcbiAgICB9XG4gICAgaWYgKG1vdmUua2luZCA9PT0gJ21vdmUnICYmIG1vdmUucHJvbW90ZSkge1xuICAgICAgY29uc3QgcHJvbU5hbWUgPSBnZXRQaWVjZUxhYmVsKG1vdmUucGllY2UudHlwZSwgdHJ1ZSk7XG4gICAgICByZXR1cm4gYCR7cHJvbU5hbWV9XHUzMDZCXHU2MjEwXHUzMDYzXHUzMDY2XHU3MzhCXHU2MjRCXHUzMDkyXHUzMDRCXHUzMDUxXHUzMDAxXHU3NkY4XHU2MjRCXHU3Mzg5XHUzMDZCXHU4RkVCXHUzMDhBXHUzMDdFXHUzMDU5YDtcbiAgICB9XG4gICAgaWYgKG1vdmUua2luZCA9PT0gJ2Ryb3AnKSB7XG4gICAgICBjb25zdCBwTmFtZSA9IGdldFBpZWNlTGFiZWwobW92ZS5waWVjZVR5cGUsIGZhbHNlKTtcbiAgICAgIHJldHVybiBgJHtwTmFtZX1cdTMwOTJcdTYyNTNcdTMwNjNcdTMwNjZcdTczOEJcdTYyNEJcdTMwOTJcdTMwNEJcdTMwNTFcdTMwMDFcdTc2RjhcdTYyNEJcdTMwNkVcdTUzRDdcdTMwNTFcdTMwOTJcdTVGMzdcdTUyMzZcdTMwNTdcdTMwN0VcdTMwNTlgO1xuICAgIH1cbiAgICByZXR1cm4gJ1x1NzM4Qlx1NjI0Qlx1MzA5Mlx1MzA0Qlx1MzA1MVx1MzA2Nlx1NEUzQlx1NUMwRVx1NkEyOVx1MzA5Mlx1NjNFMVx1MzA4QVx1MzAwMVx1NzZGOFx1NjI0Qlx1NzM4OVx1MzA5Mlx1OEZGRFx1MzA0NFx1OEE3MFx1MzA4MVx1MzA3RVx1MzA1OSc7XG4gIH1cblxuICBjb25zdCBlbmVteUtpbmcgPSBmaW5kS2luZyhuZXh0LmdyaWQsIG9wcCk7XG4gIGNvbnN0IG93bktpbmcgPSBmaW5kS2luZyhuZXh0LmdyaWQsIHNpZGUpO1xuXG4gIC8vIDQuIENhcHR1cmVzIGFuZCBwcm9tb3Rpb25zXG4gIGlmIChtb3ZlLmtpbmQgPT09ICdtb3ZlJykge1xuICAgIGNvbnN0IHBOYW1lID0gZ2V0UGllY2VMYWJlbChtb3ZlLnBpZWNlLnR5cGUsIG1vdmUucGllY2UucHJvbW90ZWQpO1xuICAgIGNvbnN0IHByb21OYW1lID0gZ2V0UGllY2VMYWJlbChtb3ZlLnBpZWNlLnR5cGUsIHRydWUpO1xuXG4gICAgaWYgKG1vdmUuY2FwdHVyZWQgJiYgbW92ZS5wcm9tb3RlKSB7XG4gICAgICBjb25zdCBjYXBOYW1lID0gZ2V0UGllY2VMYWJlbChtb3ZlLmNhcHR1cmVkLnR5cGUsIG1vdmUuY2FwdHVyZWQucHJvbW90ZWQpO1xuICAgICAgcmV0dXJuIGAke2NhcE5hbWV9XHUzMDkyXHU1M0Q2XHUzMDhBXHUzMDY0XHUzMDY0JHtwcm9tTmFtZX1cdTMwNkJcdTYyMTBcdTMwOEFcdTMwMDFcdTY1M0JcdTMwODFcdTMwOTJcdTVGMzdcdTUzMTZcdTMwNTdcdTMwN0VcdTMwNTlgO1xuICAgIH1cblxuICAgIGlmIChtb3ZlLmNhcHR1cmVkKSB7XG4gICAgICBjb25zdCBjYXBOYW1lID0gZ2V0UGllY2VMYWJlbChtb3ZlLmNhcHR1cmVkLnR5cGUsIG1vdmUuY2FwdHVyZWQucHJvbW90ZWQpO1xuICAgICAgaWYgKG1vdmUuY2FwdHVyZWQudHlwZSA9PT0gJ1InIHx8IG1vdmUuY2FwdHVyZWQudHlwZSA9PT0gJ0InIHx8IG1vdmUuY2FwdHVyZWQucHJvbW90ZWQpIHtcbiAgICAgICAgcmV0dXJuIGBcdTc2RjhcdTYyNEJcdTMwNkVcdTVGMzdcdTUyOUJcdTMwNkEke2NhcE5hbWV9XHUzMDkyXHU1M0Q2XHUzMDYzXHUzMDY2XHU1OTI3XHUzMDREXHUzMDRGXHU5OUQyXHU1Rjk3XHUzMDU3XHUzMDdFXHUzMDU5YDtcbiAgICAgIH1cbiAgICAgIGlmIChtb3ZlLmNhcHR1cmVkLnR5cGUgPT09ICdHJyB8fCBtb3ZlLmNhcHR1cmVkLnR5cGUgPT09ICdTJykge1xuICAgICAgICByZXR1cm4gYFx1NzZGOFx1NjI0Qlx1MzA2RSR7Y2FwTmFtZX1cdTMwOTJcdTUzRDZcdTMwNjNcdTMwNjZcdTYyMjZcdTUyOUJcdTVERUVcdTMwOTJcdTVFODNcdTMwNTJcdTMwN0VcdTMwNTlgO1xuICAgICAgfVxuICAgICAgcmV0dXJuIGBcdTc2RjhcdTYyNEJcdTMwNkUke2NhcE5hbWV9XHUzMDkyXHU1M0Q2XHUzMDYzXHUzMDY2XHU5OUQyXHU1Rjk3XHUzMDY4XHU0RTNCXHU1QzBFXHU2QTI5XHUzMDkyXHU3MkQ5XHUzMDQ0XHUzMDdFXHUzMDU5YDtcbiAgICB9XG5cbiAgICBpZiAobW92ZS5wcm9tb3RlKSB7XG4gICAgICBpZiAobW92ZS5waWVjZS50eXBlID09PSAnUicgfHwgbW92ZS5waWVjZS50eXBlID09PSAnQicpIHtcbiAgICAgICAgcmV0dXJuIGAke3BOYW1lfVx1MzA5MiR7cHJvbU5hbWV9XHUzMDZCXHU2MjEwXHUzMDYzXHUzMDY2XHU2NTNCXHUzMDgxXHUzMDZFXHU1QTAxXHU1MjlCXHUzMDkyXHU5QUQ4XHUzMDgxXHUzMDdFXHUzMDU5YDtcbiAgICAgIH1cbiAgICAgIGlmIChtb3ZlLnBpZWNlLnR5cGUgPT09ICdQJykge1xuICAgICAgICByZXR1cm4gJ1x1NkI2OVx1MzA5Mlx1MzAwQ1x1MzA2OFx1OTFEMVx1MzAwRFx1MzA2Qlx1NjIxMFx1MzA2M1x1MzA2Nlx1NjU3NVx1OTY2M1x1MzA3OFx1MzA2RVx1NjJFMFx1NzBCOVx1MzA5Mlx1NEY1Q1x1MzA4QVx1MzA3RVx1MzA1OSc7XG4gICAgICB9XG4gICAgICByZXR1cm4gYCR7cE5hbWV9XHUzMDkyXHU2MjEwXHUzMDYzXHUzMDY2XHU2MjI2XHU1MjlCXHUzMDkyXHU1RjM3XHU1MzE2XHUzMDU3XHUzMDAxXHU2NTc1XHU5NjYzXHUzMDkyXHU1NzI3XHU4RkVCXHUzMDU3XHUzMDdFXHUzMDU5YDtcbiAgICB9XG5cbiAgICAvLyA1LiBTYXZpbmcgYW4gYXR0YWNrZWQgcGllY2VcbiAgICBjb25zdCBtb3ZlZFZhbCA9IFBJRUNFX1ZBTFVFX1NJTVBMRVttb3ZlLnBpZWNlLnR5cGVdID8/IDEwMDtcbiAgICBpZiAoXG4gICAgICBtb3ZlZFZhbCA+PSAzNjAgJiZcbiAgICAgIG1vdmUucGllY2UudHlwZSAhPT0gJ0snICYmXG4gICAgICBpc1NxdWFyZUF0dGFja2VkKHN0YXRlLmdyaWQsIG1vdmUuZnJvbVIsIG1vdmUuZnJvbUMsIG9wcCkgJiZcbiAgICAgICFpc1NxdWFyZUF0dGFja2VkKG5leHQuZ3JpZCwgbW92ZS50b1IsIG1vdmUudG9DLCBvcHApXG4gICAgKSB7XG4gICAgICByZXR1cm4gYFx1NzJEOVx1MzA4Rlx1MzA4Q1x1MzA2Nlx1MzA0NFx1MzA1RiR7cE5hbWV9XHUzMDkyXHU1Qjg5XHU1MTY4XHUzMDZBXHU0RjREXHU3RjZFXHUzMDc4XHU5MDAzXHUzMDRDXHUzMDU3XHUzMDdFXHUzMDU5YDtcbiAgICB9XG5cbiAgICAvLyA2LiBPcGVuaW5nIC8gQ2xhc3NpYyBTaG9naSBtb3RpZnNcbiAgICBpZiAobW92ZS5waWVjZS50eXBlID09PSAnUCcgJiYgIW1vdmUucGllY2UucHJvbW90ZWQpIHtcbiAgICAgIC8vIEJpc2hvcCBkaWFnb25hbCBvcGVuaW5nOiBTZW50ZSA3XHU1MTZEXHU2QjY5ICg2LDIpLT4oNSwyKSwgR290ZSAzXHU1NkRCXHU2QjY5ICgyLDYpLT4oMyw2KVxuICAgICAgaWYgKFxuICAgICAgICAoc2lkZSA9PT0gJ3NlbnRlJyAmJiBtb3ZlLmZyb21SID09PSA2ICYmIG1vdmUuZnJvbUMgPT09IDIgJiYgbW92ZS50b1IgPT09IDUpIHx8XG4gICAgICAgIChzaWRlID09PSAnZ290ZScgJiYgbW92ZS5mcm9tUiA9PT0gMiAmJiBtb3ZlLmZyb21DID09PSA2ICYmIG1vdmUudG9SID09PSAzKVxuICAgICAgKSB7XG4gICAgICAgIHJldHVybiAnXHU4OUQyXHU5MDUzXHUzMDkyXHU5NThCXHUzMDUxXHUzMDY2XHU2NTNCXHUzMDgxXHUzMDY4XHU1Qjg4XHUzMDhBXHUzMDZFXHU1RTQ1XHUzMDkyXHU1RTgzXHUzMDUyXHUzMDdFXHUzMDU5JztcbiAgICAgIH1cbiAgICAgIC8vIFJvb2sgcGF3biBhZHZhbmNlOiBTZW50ZSAyXHU1MTZEXHU2QjY5LzJcdTRFOTRcdTZCNjksIEdvdGUgOFx1NTZEQlx1NkI2OS84XHU0RTk0XHU2QjY5XG4gICAgICBpZiAoXG4gICAgICAgIChzaWRlID09PSAnc2VudGUnICYmIG1vdmUuZnJvbUMgPT09IDcgJiYgKG1vdmUudG9SID09PSA1IHx8IG1vdmUudG9SID09PSA0KSkgfHxcbiAgICAgICAgKHNpZGUgPT09ICdnb3RlJyAmJiBtb3ZlLmZyb21DID09PSAxICYmIChtb3ZlLnRvUiA9PT0gMyB8fCBtb3ZlLnRvUiA9PT0gNCkpXG4gICAgICApIHtcbiAgICAgICAgcmV0dXJuICdcdTk4REJcdThFQ0FcdTUxNDhcdTMwNkVcdTZCNjlcdTMwOTJcdTRGMzhcdTMwNzBcdTMwNTdcdTMwNjZcdTY1M0JcdTMwODFcdTMwNkVcdTVGNjJcdTMwOTJcdTRGNUNcdTMwOEFcdTMwN0VcdTMwNTknO1xuICAgICAgfVxuICAgICAgLy8gQ2xvc2luZyBiaXNob3AgZGlhZ29uYWw6IFNlbnRlIDZcdTUxNkRcdTZCNjksIEdvdGUgNFx1NTZEQlx1NkI2OVxuICAgICAgaWYgKFxuICAgICAgICAoc2lkZSA9PT0gJ3NlbnRlJyAmJiBtb3ZlLmZyb21SID09PSA2ICYmIG1vdmUuZnJvbUMgPT09IDMgJiYgbW92ZS50b1IgPT09IDUpIHx8XG4gICAgICAgIChzaWRlID09PSAnZ290ZScgJiYgbW92ZS5mcm9tUiA9PT0gMiAmJiBtb3ZlLmZyb21DID09PSA1ICYmIG1vdmUudG9SID09PSAzKVxuICAgICAgKSB7XG4gICAgICAgIHJldHVybiAnXHU4OUQyXHU5MDUzXHUzMDkyXHU2QjYyXHUzMDgxXHUzMDY2XHU5NjYzXHU1RjYyXHUzMDkyXHU2NTc0XHUzMDQ4XHUzMDAxXHU4NDNEXHUzMDYxXHU3NzQwXHUzMDQ0XHUzMDVGXHU1QzU1XHU5NThCXHUzMDZCXHUzMDU3XHUzMDdFXHUzMDU5JztcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBSb29rIHN3aW5naW5nIChcdTYzMkZcdTMwOEFcdTk4REJcdThFQ0EpXG4gICAgaWYgKFxuICAgICAgbW92ZS5waWVjZS50eXBlID09PSAnUicgJiZcbiAgICAgICFtb3ZlLnBpZWNlLnByb21vdGVkICYmXG4gICAgICBtb3ZlLmZyb21SID09PSBtb3ZlLnRvUiAmJlxuICAgICAgKChzaWRlID09PSAnc2VudGUnICYmIG1vdmUuZnJvbVIgPT09IDcpIHx8IChzaWRlID09PSAnZ290ZScgJiYgbW92ZS5mcm9tUiA9PT0gMSkpXG4gICAgKSB7XG4gICAgICByZXR1cm4gJ1x1OThEQlx1OEVDQVx1MzA5Mlx1NjMyRlx1MzA2M1x1MzA2Nlx1NzJEOVx1MzA0NFx1MzA2RVx1N0I0Qlx1MzA0Qlx1MzA4OVx1NjUzQlx1MzA4MVx1MzA4Qlx1NjlDQlx1MzA0OFx1MzA5Mlx1NEY1Q1x1MzA4QVx1MzA3RVx1MzA1OSc7XG4gICAgfVxuXG4gICAgLy8gS2luZyBjYXN0bGluZyAvIG1vdmluZyB0byBzYWZldHlcbiAgICBpZiAobW92ZS5waWVjZS50eXBlID09PSAnSycpIHtcbiAgICAgIGNvbnN0IGZyb21EaXN0Q2VudGVyID0gTWF0aC5hYnMobW92ZS5mcm9tQyAtIDQpO1xuICAgICAgY29uc3QgdG9EaXN0Q2VudGVyID0gTWF0aC5hYnMobW92ZS50b0MgLSA0KTtcbiAgICAgIGlmICh0b0Rpc3RDZW50ZXIgPiBmcm9tRGlzdENlbnRlcikge1xuICAgICAgICByZXR1cm4gJ1x1NzM4OVx1MzA5Mlx1NTZGMlx1MzA0NFx1NUJDNFx1MzA1Qlx1MzA2Nlx1NUI4OVx1NTE2OFx1MzA2QVx1NEY0RFx1N0Y2RVx1MzA3OFx1NzlGQlx1MzA1N1x1MzA3RVx1MzA1OSc7XG4gICAgICB9XG4gICAgICByZXR1cm4gJ1x1NzM4OVx1MzA5Mlx1NUI4OVx1NTE2OFx1MzA2QVx1NEY0RFx1N0Y2RVx1MzA3OFx1NTJENVx1MzA0Qlx1MzA1N1x1MzA2Nlx1NUI4OFx1MzA4QVx1MzA5Mlx1NjU3NFx1MzA0OFx1MzA3RVx1MzA1OSc7XG4gICAgfVxuXG4gICAgLy8gR29sZCAvIFNpbHZlciBzdHJlbmd0aGVuaW5nIGtpbmcgZGVmZW5zZVxuICAgIGlmICgobW92ZS5waWVjZS50eXBlID09PSAnRycgfHwgbW92ZS5waWVjZS50eXBlID09PSAnUycpICYmIG93bktpbmcpIHtcbiAgICAgIGNvbnN0IGRpc3RCZWZvcmUgPSBNYXRoLm1heChNYXRoLmFicyhtb3ZlLmZyb21SIC0gb3duS2luZ1swXSksIE1hdGguYWJzKG1vdmUuZnJvbUMgLSBvd25LaW5nWzFdKSk7XG4gICAgICBjb25zdCBkaXN0QWZ0ZXIgPSBNYXRoLm1heChNYXRoLmFicyhtb3ZlLnRvUiAtIG93bktpbmdbMF0pLCBNYXRoLmFicyhtb3ZlLnRvQyAtIG93bktpbmdbMV0pKTtcbiAgICAgIGlmIChkaXN0QWZ0ZXIgPD0gMiAmJiBkaXN0QWZ0ZXIgPD0gZGlzdEJlZm9yZSkge1xuICAgICAgICByZXR1cm4gYFx1ODFFQVx1NzM4OVx1MzA2RVx1OEZEMVx1MzA0Rlx1MzA3OCR7cE5hbWV9XHUzMDkyXHU1QkM0XHUzMDVCXHUzMDY2XHU1Qjg4XHUzMDhBXHUzMDkyXHU1NkZBXHUzMDgxXHUzMDdFXHUzMDU5YDtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBBZHZhbmNpbmcgdG93YXJkIGVuZW15IGtpbmdcbiAgICBpZiAoZW5lbXlLaW5nKSB7XG4gICAgICBjb25zdCBkaXN0QmVmb3JlID0gTWF0aC5hYnMobW92ZS5mcm9tUiAtIGVuZW15S2luZ1swXSkgKyBNYXRoLmFicyhtb3ZlLmZyb21DIC0gZW5lbXlLaW5nWzFdKTtcbiAgICAgIGNvbnN0IGRpc3RBZnRlciA9IE1hdGguYWJzKG1vdmUudG9SIC0gZW5lbXlLaW5nWzBdKSArIE1hdGguYWJzKG1vdmUudG9DIC0gZW5lbXlLaW5nWzFdKTtcbiAgICAgIGlmIChkaXN0QWZ0ZXIgPD0gMyAmJiBkaXN0QWZ0ZXIgPCBkaXN0QmVmb3JlKSB7XG4gICAgICAgIHJldHVybiBgXHU3NkY4XHU2MjRCXHU3Mzg5XHUzMDZFXHU2NUI5XHU5NzYyXHUzMDc4JHtwTmFtZX1cdTMwOTJcdTkwMzJcdTMwODFcdTMwMDFcdTY1M0JcdTMwODFcdTMwNkVcdTU3MjdcdTUyOUJcdTMwOTJcdTlBRDhcdTMwODFcdTMwN0VcdTMwNTlgO1xuICAgICAgfVxuICAgIH1cblxuICAgIGlmIChzY29yZSA+PSA0NTApIHtcbiAgICAgIHJldHVybiBgXHU1MTJBXHU1MkUyXHUzMDkyXHU1RTgzXHUzMDUyXHUzMDhCJHtwTmFtZX1cdTMwNkVcdTU5N0RcdTYyNEJcdTMwNjdcdTMwNTlgO1xuICAgIH1cbiAgICByZXR1cm4gYCR7cE5hbWV9XHUzMDkyXHU2RDNCXHU3NTI4XHUzMDU3XHUzMDY2XHU5NjYzXHU1RjYyXHUzMDkyXHU2NTc0XHUzMDQ4XHUzMDAxXHU2QjIxXHUzMDZFXHU2NTNCXHUzMDgxXHUzMDZCXHU1MDk5XHUzMDQ4XHUzMDdFXHUzMDU5YDtcbiAgfVxuXG4gIC8vIDcuIERyb3AgbW92ZSByZWFzb25pbmdcbiAgY29uc3QgZHJvcE5hbWUgPSBnZXRQaWVjZUxhYmVsKG1vdmUucGllY2VUeXBlLCBmYWxzZSk7XG4gIGlmIChlbmVteUtpbmcpIHtcbiAgICBjb25zdCBkaXN0ID0gTWF0aC5hYnMobW92ZS50b1IgLSBlbmVteUtpbmdbMF0pICsgTWF0aC5hYnMobW92ZS50b0MgLSBlbmVteUtpbmdbMV0pO1xuICAgIGlmIChkaXN0IDw9IDIpIHtcbiAgICAgIHJldHVybiBgXHU3NkY4XHU2MjRCXHU3Mzg5XHUzMDZFXHU4RkQxXHUzMDRGXHUzMDZCJHtkcm9wTmFtZX1cdTMwOTJcdTYyNTNcdTMwNjFcdThGQkNcdTMwN0ZcdTMwMDFcdTUzQjNcdTMwNTdcdTMwNEZcdTY1M0JcdTMwODFcdTdBQ0JcdTMwNjZcdTMwN0VcdTMwNTlgO1xuICAgIH1cbiAgfVxuICBpZiAob3duS2luZykge1xuICAgIGNvbnN0IGRpc3QgPSBNYXRoLm1heChNYXRoLmFicyhtb3ZlLnRvUiAtIG93bktpbmdbMF0pLCBNYXRoLmFicyhtb3ZlLnRvQyAtIG93bktpbmdbMV0pKTtcbiAgICBpZiAoZGlzdCA8PSAyKSB7XG4gICAgICByZXR1cm4gYFx1ODFFQVx1NzM4OVx1MzA2RVx1OEZEMVx1MzA0Rlx1MzA2QiR7ZHJvcE5hbWV9XHUzMDkyXHU2MjUzXHUzMDYzXHUzMDY2XHU1Qjg4XHUzMDhBXHUzMDkyXHU1NkZBXHUzMDgxXHUzMDdFXHUzMDU5YDtcbiAgICB9XG4gIH1cbiAgcmV0dXJuIGBcdTYzMDFcdTMwNjFcdTk5RDJcdTMwNkUke2Ryb3BOYW1lfVx1MzA5Mlx1ODk4MVx1NjI0MFx1MzA2Qlx1NjI1M1x1MzA2MVx1OEZCQ1x1MzA3Rlx1MzAwMVx1NUM0MFx1OTc2Mlx1MzA5Mlx1NTEyQVx1NEY0RFx1MzA2Qlx1OTAzMlx1MzA4MVx1MzA3RVx1MzA1OWA7XG59XG4iLCAiaW1wb3J0IHtcbiAgQWR2aWNlTW92ZSxcbiAgQmFzZVBpZWNlVHlwZSxcbiAgQm9hcmRTdGF0ZSxcbiAgRGlmZmljdWx0eSxcbiAgTW92ZSxcbiAgUGllY2UsXG4gIFNpZGUsXG59IGZyb20gJy4uL3R5cGVzJztcbmltcG9ydCB7XG4gIGFwcGx5TW92ZSxcbiAgZmluZEtpbmcsXG4gIGZvcm1hdE1vdmVOb3RhdGlvbixcbiAgZ2V0QWxsTGVnYWxNb3ZlcyxcbiAgSEFORF9PUkRFUixcbiAgaXNJbkNoZWNrLFxuICBvcHBvbmVudCxcbn0gZnJvbSAnLi9ydWxlcyc7XG5pbXBvcnQgeyBleHBsYWluUmVjb21tZW5kZWRNb3ZlIH0gZnJvbSAnLi9hZHZpY2VSZWFzb24nO1xuXG5jb25zdCBQSUVDRV9WQUxVRTogUmVjb3JkPEJhc2VQaWVjZVR5cGUsIG51bWJlcj4gPSB7XG4gIEs6IDE1MDAwLFxuICBSOiAxMDIwLFxuICBCOiA4ODAsXG4gIEc6IDU4MCxcbiAgUzogNTEwLFxuICBOOiAzNjAsXG4gIEw6IDMzMCxcbiAgUDogMTAwLFxufTtcblxuY29uc3QgUFJPTU9URURfVkFMVUU6IFJlY29yZDxCYXNlUGllY2VUeXBlLCBudW1iZXI+ID0ge1xuICBLOiAxNTAwMCxcbiAgUjogMTMyMCxcbiAgQjogMTE4MCxcbiAgRzogNTgwLFxuICBTOiA1NzAsXG4gIE46IDU1MCxcbiAgTDogNTQwLFxuICBQOiA1MzAsXG59O1xuXG5jb25zdCBIQU5EX1ZBTFVFOiBSZWNvcmQ8RXhjbHVkZTxCYXNlUGllY2VUeXBlLCAnSyc+LCBudW1iZXI+ID0ge1xuICBSOiAxMTAwLFxuICBCOiA5NTAsXG4gIEc6IDYyMCxcbiAgUzogNTUwLFxuICBOOiAzOTAsXG4gIEw6IDM1MCxcbiAgUDogMTE1LFxufTtcblxuZnVuY3Rpb24gZ2V0UGllY2VWYWx1ZShwaWVjZTogUGllY2UpOiBudW1iZXIge1xuICByZXR1cm4gcGllY2UucHJvbW90ZWQgPyBQUk9NT1RFRF9WQUxVRVtwaWVjZS50eXBlXSA6IFBJRUNFX1ZBTFVFW3BpZWNlLnR5cGVdO1xufVxuXG4vKiogU3RhdGljIGV2YWx1YXRpb24gZnJvbSBTZW50ZSdzIHBlcnNwZWN0aXZlIChwb3NpdGl2ZSA9IFNlbnRlIGFkdmFudGFnZSkuICovXG5leHBvcnQgZnVuY3Rpb24gZXZhbHVhdGVTdGF0ZShzdGF0ZTogQm9hcmRTdGF0ZSk6IG51bWJlciB7XG4gIGxldCBzY29yZSA9IDA7XG5cbiAgY29uc3Qgc2VudGVLaW5nID0gZmluZEtpbmcoc3RhdGUuZ3JpZCwgJ3NlbnRlJyk7XG4gIGNvbnN0IGdvdGVLaW5nID0gZmluZEtpbmcoc3RhdGUuZ3JpZCwgJ2dvdGUnKTtcblxuICBmb3IgKGxldCByID0gMDsgciA8IDk7IHIrKykge1xuICAgIGZvciAobGV0IGMgPSAwOyBjIDwgOTsgYysrKSB7XG4gICAgICBjb25zdCBwID0gc3RhdGUuZ3JpZFtyXVtjXTtcbiAgICAgIGlmICghcCkgY29udGludWU7XG5cbiAgICAgIGNvbnN0IHNpZ24gPSBwLm93bmVyID09PSAnc2VudGUnID8gMSA6IC0xO1xuICAgICAgbGV0IHZhbCA9IGdldFBpZWNlVmFsdWUocCk7XG5cbiAgICAgIC8vIFBvc2l0aW9uYWwgYm9udXNlczogYWR2YW5jZW1lbnQgJiBjZW50ZXIgY29udHJvbFxuICAgICAgY29uc3QgYWR2ID0gcC5vd25lciA9PT0gJ3NlbnRlJyA/IDggLSByIDogcjsgLy8gMCAoYmFjaykgLi4gOCAoZW5lbXkgYmFjaylcbiAgICAgIGNvbnN0IGNlbnRlckJvbnVzID0gNCAtIE1hdGguYWJzKGMgLSA0KTsgLy8gMC4uNFxuXG4gICAgICBpZiAocC50eXBlID09PSAnUCcgJiYgIXAucHJvbW90ZWQpIHtcbiAgICAgICAgdmFsICs9IGFkdiAqIDggKyBjZW50ZXJCb251cyAqIDM7XG4gICAgICB9IGVsc2UgaWYgKHAudHlwZSA9PT0gJ1MnIHx8IHAudHlwZSA9PT0gJ04nIHx8IHAudHlwZSA9PT0gJ0wnKSB7XG4gICAgICAgIHZhbCArPSBhZHYgKiA2ICsgY2VudGVyQm9udXMgKiA0O1xuICAgICAgfSBlbHNlIGlmIChwLnR5cGUgPT09ICdHJyB8fCBwLnByb21vdGVkKSB7XG4gICAgICAgIHZhbCArPSBhZHYgKiA1ICsgY2VudGVyQm9udXMgKiA1O1xuICAgICAgfSBlbHNlIGlmIChwLnR5cGUgPT09ICdSJyB8fCBwLnR5cGUgPT09ICdCJykge1xuICAgICAgICB2YWwgKz0gYWR2ICogNCArIGNlbnRlckJvbnVzICogNDtcbiAgICAgIH0gZWxzZSBpZiAocC50eXBlID09PSAnSycpIHtcbiAgICAgICAgLy8gS2VlcCBraW5nIHNhZmVyIGluIGJhY2sgMiByYW5rcyBhbmQgc2xpZ2h0bHkgb2ZmIGNlbnRlciAoY2FzdGxlKVxuICAgICAgICBjb25zdCBiYWNrRGlzdCA9IHAub3duZXIgPT09ICdzZW50ZScgPyA4IC0gciA6IHI7XG4gICAgICAgIHZhbCAtPSBiYWNrRGlzdCAqIDE4O1xuICAgICAgICB2YWwgKz0gTWF0aC5hYnMoYyAtIDQpICogNjtcbiAgICAgIH1cblxuICAgICAgLy8gS2luZyBkZWZlbnNlIGJvbnVzOiBmcmllbmRseSBHb2xkL1NpbHZlciBuZWFyIG93biBraW5nXG4gICAgICBjb25zdCBvd25LaW5nID0gcC5vd25lciA9PT0gJ3NlbnRlJyA/IHNlbnRlS2luZyA6IGdvdGVLaW5nO1xuICAgICAgaWYgKG93bktpbmcgJiYgKHAudHlwZSA9PT0gJ0cnIHx8IHAudHlwZSA9PT0gJ1MnKSAmJiAhcC5wcm9tb3RlZCkge1xuICAgICAgICBjb25zdCBkaXN0ID0gTWF0aC5tYXgoTWF0aC5hYnMociAtIG93bktpbmdbMF0pLCBNYXRoLmFicyhjIC0gb3duS2luZ1sxXSkpO1xuICAgICAgICBpZiAoZGlzdCA8PSAyKSB7XG4gICAgICAgICAgdmFsICs9ICgzIC0gZGlzdCkgKiAxNDtcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICAvLyBBdHRhY2tpbmcgcHJveGltaXR5IHRvIGVuZW15IGtpbmdcbiAgICAgIGNvbnN0IGVuZW15S2luZyA9IHAub3duZXIgPT09ICdzZW50ZScgPyBnb3RlS2luZyA6IHNlbnRlS2luZztcbiAgICAgIGlmIChlbmVteUtpbmcgJiYgcC50eXBlICE9PSAnSycpIHtcbiAgICAgICAgY29uc3QgZGlzdCA9IE1hdGguYWJzKHIgLSBlbmVteUtpbmdbMF0pICsgTWF0aC5hYnMoYyAtIGVuZW15S2luZ1sxXSk7XG4gICAgICAgIGlmIChkaXN0IDw9IDMpIHtcbiAgICAgICAgICB2YWwgKz0gKDQgLSBkaXN0KSAqIChwLnByb21vdGVkID8gMTggOiAxMCk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgc2NvcmUgKz0gc2lnbiAqIHZhbDtcbiAgICB9XG4gIH1cblxuICAvLyBIYW5kIHBpZWNlc1xuICBmb3IgKGNvbnN0IHB0IG9mIEhBTkRfT1JERVIpIHtcbiAgICBjb25zdCBzQ250ID0gc3RhdGUuaGFuZHMuc2VudGVbcHRdO1xuICAgIGNvbnN0IGdDbnQgPSBzdGF0ZS5oYW5kcy5nb3RlW3B0XTtcbiAgICBpZiAoc0NudCA+IDApIHNjb3JlICs9IHNDbnQgKiBIQU5EX1ZBTFVFW3B0XTtcbiAgICBpZiAoZ0NudCA+IDApIHNjb3JlIC09IGdDbnQgKiBIQU5EX1ZBTFVFW3B0XTtcbiAgfVxuXG4gIHJldHVybiBzY29yZTtcbn1cblxuLyoqIE9yZGVyIG1vdmVzIGZvciBiZXR0ZXIgYWxwaGEtYmV0YSBwcnVuaW5nIChjYXB0dXJlcywgcHJvbW90aW9ucywgY2VudHJhbC9hdHRhY2tpbmcgbW92ZXMgZmlyc3QpLiAqL1xuZnVuY3Rpb24gc2NvcmVNb3ZlT3JkZXIobW92ZTogTW92ZSwgZW5lbXlLaW5nOiBbbnVtYmVyLCBudW1iZXJdIHwgbnVsbCk6IG51bWJlciB7XG4gIGxldCBzID0gMDtcbiAgaWYgKG1vdmUua2luZCA9PT0gJ21vdmUnKSB7XG4gICAgaWYgKG1vdmUuY2FwdHVyZWQpIHtcbiAgICAgIHMgKz0gZ2V0UGllY2VWYWx1ZShtb3ZlLmNhcHR1cmVkKSAqIDEwIC0gZ2V0UGllY2VWYWx1ZShtb3ZlLnBpZWNlKTtcbiAgICB9XG4gICAgaWYgKG1vdmUucHJvbW90ZSkge1xuICAgICAgcyArPSA0NTA7XG4gICAgfVxuICB9IGVsc2Uge1xuICAgIC8vIERyb3BzOiBwcmlvcml0aXplIGRyb3BwaW5nIHN0cm9uZ2VyIHBpZWNlcyBuZWFyIGVuZW15IGtpbmdcbiAgICBzICs9IEhBTkRfVkFMVUVbbW92ZS5waWVjZVR5cGVdICogMC40O1xuICB9XG5cbiAgaWYgKGVuZW15S2luZykge1xuICAgIGNvbnN0IGRpc3QgPSBNYXRoLmFicyhtb3ZlLnRvUiAtIGVuZW15S2luZ1swXSkgKyBNYXRoLmFicyhtb3ZlLnRvQyAtIGVuZW15S2luZ1sxXSk7XG4gICAgaWYgKGRpc3QgPD0gMikgcyArPSAoMyAtIGRpc3QpICogMTIwO1xuICB9XG5cbiAgcmV0dXJuIHM7XG59XG5cbmZ1bmN0aW9uIG9yZGVyTW92ZXMobW92ZXM6IE1vdmVbXSwgc3RhdGU6IEJvYXJkU3RhdGUpOiBNb3ZlW10ge1xuICBjb25zdCBlbmVteUtpbmcgPSBmaW5kS2luZyhzdGF0ZS5ncmlkLCBvcHBvbmVudChzdGF0ZS50dXJuKSk7XG4gIHJldHVybiBtb3Zlc1xuICAgIC5tYXAoKG0pID0+ICh7IG0sIHM6IHNjb3JlTW92ZU9yZGVyKG0sIGVuZW15S2luZykgfSkpXG4gICAgLnNvcnQoKGEsIGIpID0+IGIucyAtIGEucylcbiAgICAubWFwKCh4KSA9PiB4Lm0pO1xufVxuXG5pbnRlcmZhY2UgU2VhcmNoQ29udGV4dCB7XG4gIGRlYWRsaW5lOiBudW1iZXI7XG4gIG5vZGVzOiBudW1iZXI7XG4gIGFib3J0ZWQ6IGJvb2xlYW47XG59XG5cbmNvbnN0IE1BVEVfU0NPUkUgPSAxMDAwMDA7XG5cbmZ1bmN0aW9uIGFscGhhQmV0YShcbiAgc3RhdGU6IEJvYXJkU3RhdGUsXG4gIGRlcHRoOiBudW1iZXIsXG4gIGFscGhhOiBudW1iZXIsXG4gIGJldGE6IG51bWJlcixcbiAgbWF4aW1pemluZzogYm9vbGVhbixcbiAgY3R4OiBTZWFyY2hDb250ZXh0LFxuKTogbnVtYmVyIHtcbiAgY3R4Lm5vZGVzKys7XG4gIGlmICgoY3R4Lm5vZGVzICYgNjMpID09PSAwICYmIHBlcmZvcm1hbmNlLm5vdygpID4gY3R4LmRlYWRsaW5lKSB7XG4gICAgY3R4LmFib3J0ZWQgPSB0cnVlO1xuICAgIHJldHVybiBldmFsdWF0ZVN0YXRlKHN0YXRlKTtcbiAgfVxuXG4gIGlmIChkZXB0aCA8PSAwKSB7XG4gICAgcmV0dXJuIGV2YWx1YXRlU3RhdGUoc3RhdGUpO1xuICB9XG5cbiAgY29uc3QgbW92ZXMgPSBnZXRBbGxMZWdhbE1vdmVzKHN0YXRlKTtcbiAgaWYgKG1vdmVzLmxlbmd0aCA9PT0gMCkge1xuICAgIC8vIEN1cnJlbnQgc2lkZSB0byBtb3ZlIGlzIGNoZWNrbWF0ZWQgKHByZWZlciBmYXN0ZXIgbWF0ZXMpXG4gICAgcmV0dXJuIG1heGltaXppbmcgPyAtTUFURV9TQ09SRSAtIGRlcHRoICogMTAwIDogTUFURV9TQ09SRSArIGRlcHRoICogMTAwO1xuICB9XG5cbiAgY29uc3Qgb3JkZXJlZCA9IG9yZGVyTW92ZXMobW92ZXMsIHN0YXRlKTtcblxuICBpZiAobWF4aW1pemluZykge1xuICAgIGxldCBiZXN0ID0gLUluZmluaXR5O1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgb3JkZXJlZC5sZW5ndGg7IGkrKykge1xuICAgICAgY29uc3QgbmV4dCA9IGFwcGx5TW92ZShzdGF0ZSwgb3JkZXJlZFtpXSk7XG4gICAgICBjb25zdCB2YWwgPSBhbHBoYUJldGEobmV4dCwgZGVwdGggLSAxLCBhbHBoYSwgYmV0YSwgZmFsc2UsIGN0eCk7XG4gICAgICBpZiAoY3R4LmFib3J0ZWQpIGJyZWFrO1xuICAgICAgaWYgKHZhbCA+IGJlc3QpIGJlc3QgPSB2YWw7XG4gICAgICBpZiAoYmVzdCA+IGFscGhhKSBhbHBoYSA9IGJlc3Q7XG4gICAgICBpZiAoYWxwaGEgPj0gYmV0YSkgYnJlYWs7XG4gICAgfVxuICAgIHJldHVybiBiZXN0ID09PSAtSW5maW5pdHkgPyBldmFsdWF0ZVN0YXRlKHN0YXRlKSA6IGJlc3Q7XG4gIH0gZWxzZSB7XG4gICAgbGV0IGJlc3QgPSBJbmZpbml0eTtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IG9yZGVyZWQubGVuZ3RoOyBpKyspIHtcbiAgICAgIGNvbnN0IG5leHQgPSBhcHBseU1vdmUoc3RhdGUsIG9yZGVyZWRbaV0pO1xuICAgICAgY29uc3QgdmFsID0gYWxwaGFCZXRhKG5leHQsIGRlcHRoIC0gMSwgYWxwaGEsIGJldGEsIHRydWUsIGN0eCk7XG4gICAgICBpZiAoY3R4LmFib3J0ZWQpIGJyZWFrO1xuICAgICAgaWYgKHZhbCA8IGJlc3QpIGJlc3QgPSB2YWw7XG4gICAgICBpZiAoYmVzdCA8IGJldGEpIGJldGEgPSBiZXN0O1xuICAgICAgaWYgKGFscGhhID49IGJldGEpIGJyZWFrO1xuICAgIH1cbiAgICByZXR1cm4gYmVzdCA9PT0gSW5maW5pdHkgPyBldmFsdWF0ZVN0YXRlKHN0YXRlKSA6IGJlc3Q7XG4gIH1cbn1cblxuLyoqIENob29zZSBhIG1vdmUgZm9yIHRoZSBDUFUgYWNjb3JkaW5nIHRvIGRpZmZpY3VsdHkuICovXG5leHBvcnQgZnVuY3Rpb24gY2hvb3NlQ3B1TW92ZShzdGF0ZTogQm9hcmRTdGF0ZSwgZGlmZmljdWx0eTogRGlmZmljdWx0eSk6IE1vdmUgfCBudWxsIHtcbiAgY29uc3QgbW92ZXMgPSBnZXRBbGxMZWdhbE1vdmVzKHN0YXRlKTtcbiAgaWYgKG1vdmVzLmxlbmd0aCA9PT0gMCkgcmV0dXJuIG51bGw7XG4gIGlmIChtb3Zlcy5sZW5ndGggPT09IDEpIHJldHVybiBtb3Zlc1swXTtcblxuICBjb25zdCBpc01heGltaXppbmcgPSBzdGF0ZS50dXJuID09PSAnc2VudGUnO1xuICBjb25zdCBvcmRlcmVkID0gb3JkZXJNb3Zlcyhtb3Zlcywgc3RhdGUpO1xuXG4gIGlmIChkaWZmaWN1bHR5ID09PSAnZWFzeScpIHtcbiAgICAvLyBFYXN5OiAxLXBseSBldmFsdWF0aW9uIHdpdGggc29mdCByYW5kb21uZXNzIHNvIGJlZ2lubmVycyBoYXZlIGEgZmFpciwgZnVuIG1hdGNoXG4gICAgY29uc3Qgc2NvcmVkID0gb3JkZXJlZC5tYXAoKG1vdmUpID0+IHtcbiAgICAgIGNvbnN0IG5leHQgPSBhcHBseU1vdmUoc3RhdGUsIG1vdmUpO1xuICAgICAgbGV0IHNjID0gZXZhbHVhdGVTdGF0ZShuZXh0KTtcbiAgICAgIGlmICghaXNNYXhpbWl6aW5nKSBzYyA9IC1zYztcbiAgICAgIC8vIENoZWNrIGlmIGltbWVkaWF0ZSBjaGVja21hdGVcbiAgICAgIGlmIChpc0luQ2hlY2sobmV4dC5ncmlkLCBuZXh0LnR1cm4pICYmIGdldEFsbExlZ2FsTW92ZXMobmV4dCkubGVuZ3RoID09PSAwKSB7XG4gICAgICAgIHNjID0gTUFURV9TQ09SRTtcbiAgICAgIH1cbiAgICAgIHJldHVybiB7IG1vdmUsIHNjb3JlOiBzYyArIChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDI2MCB9O1xuICAgIH0pO1xuICAgIHNjb3JlZC5zb3J0KChhLCBiKSA9PiBiLnNjb3JlIC0gYS5zY29yZSk7XG4gICAgY29uc3QgcG9vbFNpemUgPSBNYXRoLm1pbig0LCBzY29yZWQubGVuZ3RoKTtcbiAgICBjb25zdCBwaWNrSWR4ID0gTWF0aC5mbG9vcihNYXRoLnJhbmRvbSgpICogcG9vbFNpemUpO1xuICAgIHJldHVybiBzY29yZWRbcGlja0lkeF0ubW92ZTtcbiAgfVxuXG4gIGNvbnN0IGRlcHRoID0gZGlmZmljdWx0eSA9PT0gJ25vcm1hbCcgPyAyIDogMztcbiAgY29uc3QgYnVkZ2V0TXMgPSBkaWZmaWN1bHR5ID09PSAnbm9ybWFsJyA/IDMwMCA6IDY1MDtcbiAgY29uc3QgY3R4OiBTZWFyY2hDb250ZXh0ID0ge1xuICAgIGRlYWRsaW5lOiBwZXJmb3JtYW5jZS5ub3coKSArIGJ1ZGdldE1zLFxuICAgIG5vZGVzOiAwLFxuICAgIGFib3J0ZWQ6IGZhbHNlLFxuICB9O1xuXG4gIGxldCBiZXN0TW92ZSA9IG9yZGVyZWRbMF07XG4gIGxldCBiZXN0U2NvcmUgPSBpc01heGltaXppbmcgPyAtSW5maW5pdHkgOiBJbmZpbml0eTtcbiAgY29uc3QgdG9wQ2FuZGlkYXRlczogeyBtb3ZlOiBNb3ZlOyBzY29yZTogbnVtYmVyIH1bXSA9IFtdO1xuXG4gIGZvciAobGV0IGkgPSAwOyBpIDwgb3JkZXJlZC5sZW5ndGg7IGkrKykge1xuICAgIGNvbnN0IG1vdmUgPSBvcmRlcmVkW2ldO1xuICAgIGNvbnN0IG5leHQgPSBhcHBseU1vdmUoc3RhdGUsIG1vdmUpO1xuICAgIGNvbnN0IHZhbCA9IGFscGhhQmV0YShcbiAgICAgIG5leHQsXG4gICAgICBkZXB0aCAtIDEsXG4gICAgICAtSW5maW5pdHksXG4gICAgICBJbmZpbml0eSxcbiAgICAgICFpc01heGltaXppbmcsXG4gICAgICBjdHgsXG4gICAgKTtcbiAgICBpZiAoY3R4LmFib3J0ZWQgJiYgaSA+IDApIGJyZWFrO1xuXG4gICAgdG9wQ2FuZGlkYXRlcy5wdXNoKHsgbW92ZSwgc2NvcmU6IHZhbCB9KTtcbiAgICBpZiAoaXNNYXhpbWl6aW5nID8gdmFsID4gYmVzdFNjb3JlIDogdmFsIDwgYmVzdFNjb3JlKSB7XG4gICAgICBiZXN0U2NvcmUgPSB2YWw7XG4gICAgICBiZXN0TW92ZSA9IG1vdmU7XG4gICAgfVxuICB9XG5cbiAgLy8gU2xpZ2h0IHZhcmlldHkgZm9yIE5vcm1hbCBhbW9uZyBuZWFybHktdGllZCB0b3AgbW92ZXNcbiAgaWYgKGRpZmZpY3VsdHkgPT09ICdub3JtYWwnICYmIHRvcENhbmRpZGF0ZXMubGVuZ3RoID4gMSkge1xuICAgIGNvbnN0IG5lYXJCZXN0ID0gdG9wQ2FuZGlkYXRlcy5maWx0ZXIoKGMpID0+IE1hdGguYWJzKGMuc2NvcmUgLSBiZXN0U2NvcmUpIDw9IDI4KTtcbiAgICBpZiAobmVhckJlc3QubGVuZ3RoID4gMSkge1xuICAgICAgcmV0dXJuIG5lYXJCZXN0W01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIG5lYXJCZXN0Lmxlbmd0aCldLm1vdmU7XG4gICAgfVxuICB9XG5cbiAgcmV0dXJuIGJlc3RNb3ZlO1xufVxuXG4vKiogQ29tcHV0ZSB0b3AgcmVjb21tZW5kZWQgd2lubmluZyBtb3ZlcyBmb3IgQWR2aWNlIE1vZGUgKHNob3duIHdpdGggYmx1ZSBjaXJjbGVzIFx1OTc1Mlx1NEUzOCkuICovXG5leHBvcnQgZnVuY3Rpb24gY29tcHV0ZUFkdmljZU1vdmVzKHN0YXRlOiBCb2FyZFN0YXRlLCBzaWRlOiBTaWRlLCBtYXhDb3VudCA9IDMpOiBBZHZpY2VNb3ZlW10ge1xuICBpZiAoc3RhdGUudHVybiAhPT0gc2lkZSkgcmV0dXJuIFtdO1xuICBjb25zdCBtb3ZlcyA9IGdldEFsbExlZ2FsTW92ZXMoc3RhdGUpO1xuICBpZiAobW92ZXMubGVuZ3RoID09PSAwKSByZXR1cm4gW107XG5cbiAgY29uc3QgaXNNYXhpbWl6aW5nID0gc2lkZSA9PT0gJ3NlbnRlJztcbiAgY29uc3Qgb3JkZXJlZCA9IG9yZGVyTW92ZXMobW92ZXMsIHN0YXRlKTtcbiAgY29uc3QgY3R4OiBTZWFyY2hDb250ZXh0ID0ge1xuICAgIGRlYWRsaW5lOiBwZXJmb3JtYW5jZS5ub3coKSArIDI2MCxcbiAgICBub2RlczogMCxcbiAgICBhYm9ydGVkOiBmYWxzZSxcbiAgfTtcblxuICBjb25zdCByZXN1bHRzOiB7IG1vdmU6IE1vdmU7IHNjb3JlOiBudW1iZXIgfVtdID0gW107XG5cbiAgLy8gU2VhcmNoIGRlcHRoIDIgZm9yIGZhc3QsIGFjY3VyYXRlIHRhY3RpY2FsIGFkdmljZVxuICBmb3IgKGxldCBpID0gMDsgaSA8IG9yZGVyZWQubGVuZ3RoOyBpKyspIHtcbiAgICBjb25zdCBtb3ZlID0gb3JkZXJlZFtpXTtcbiAgICBjb25zdCBuZXh0ID0gYXBwbHlNb3ZlKHN0YXRlLCBtb3ZlKTtcbiAgICBjb25zdCB2YWwgPSBhbHBoYUJldGEobmV4dCwgMSwgLUluZmluaXR5LCBJbmZpbml0eSwgIWlzTWF4aW1pemluZywgY3R4KTtcbiAgICBpZiAoY3R4LmFib3J0ZWQgJiYgcmVzdWx0cy5sZW5ndGggPj0gMykgYnJlYWs7XG4gICAgcmVzdWx0cy5wdXNoKHsgbW92ZSwgc2NvcmU6IGlzTWF4aW1pemluZyA/IHZhbCA6IC12YWwgfSk7XG4gIH1cblxuICByZXN1bHRzLnNvcnQoKGEsIGIpID0+IGIuc2NvcmUgLSBhLnNjb3JlKTtcblxuICBjb25zdCBjaG9zZW46IEFkdmljZU1vdmVbXSA9IFtdO1xuICBjb25zdCB1c2VkVGFyZ2V0cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBjb25zdCBiZXN0U2NvcmUgPSByZXN1bHRzWzBdPy5zY29yZSA/PyAwO1xuXG4gIGZvciAoY29uc3QgciBvZiByZXN1bHRzKSB7XG4gICAgaWYgKGNob3Nlbi5sZW5ndGggPj0gbWF4Q291bnQpIGJyZWFrO1xuICAgIC8vIEtlZXAgbW92ZXMgcmVhc29uYWJseSBjbG9zZSB0byB0aGUgYmVzdCBtb3ZlIChhbHdheXMgaW5jbHVkZSAjMSlcbiAgICBpZiAoY2hvc2VuLmxlbmd0aCA+IDAgJiYgYmVzdFNjb3JlIC0gci5zY29yZSA+IDExMCkgYnJlYWs7XG4gICAgY29uc3Qga2V5ID0gYCR7ci5tb3ZlLnRvUn0sJHtyLm1vdmUudG9DfWA7XG4gICAgaWYgKHVzZWRUYXJnZXRzLmhhcyhrZXkpKSBjb250aW51ZTtcbiAgICB1c2VkVGFyZ2V0cy5hZGQoa2V5KTtcbiAgICBjb25zdCBpc01hdGUgPSByLnNjb3JlID49IE1BVEVfU0NPUkUgLSA1MDA7XG4gICAgY2hvc2VuLnB1c2goe1xuICAgICAgbW92ZTogci5tb3ZlLFxuICAgICAgc2NvcmU6IHIuc2NvcmUsXG4gICAgICByYW5rOiBjaG9zZW4ubGVuZ3RoICsgMSxcbiAgICAgIG5vdGF0aW9uOiBmb3JtYXRNb3ZlTm90YXRpb24oci5tb3ZlLCBzdGF0ZSksXG4gICAgICBpc01hdGUsXG4gICAgICByZWFzb246IGV4cGxhaW5SZWNvbW1lbmRlZE1vdmUoc3RhdGUsIHIubW92ZSwgci5zY29yZSwgaXNNYXRlKSxcbiAgICB9KTtcbiAgfVxuXG4gIHJldHVybiBjaG9zZW47XG59XG4iLCAiaW1wb3J0IHtcbiAgQWR2aWNlTW92ZSxcbiAgQmFzZVBpZWNlVHlwZSxcbiAgQm9hcmRTdGF0ZSxcbiAgSGFuZFBpZWNlVHlwZSxcbiAgTW92ZSxcbiAgU2lkZSxcbn0gZnJvbSAnLi4vdHlwZXMnO1xuaW1wb3J0IHsgZm9ybWF0TW92ZU5vdGF0aW9uLCBnZXRBbGxMZWdhbE1vdmVzIH0gZnJvbSAnLi9ydWxlcyc7XG5pbXBvcnQgeyBleHBsYWluUmVjb21tZW5kZWRNb3ZlIH0gZnJvbSAnLi9hZHZpY2VSZWFzb24nO1xuXG4vKipcbiAqIEhpZ2gtcGVyZm9ybWFuY2UgU2hvZ2kgZGVlcCBzZWFyY2ggZW5naW5lIGZvciBcdTY1M0JcdTc1NjVcdTMwRTJcdTMwRkNcdTMwQzkgKFN0cmF0ZWd5IE1vZGUpLlxuICogVXNlcyBjb21wYWN0IEludDhBcnJheSg4MSkgYm9hcmQsIGluLXBsYWNlIG1ha2UvdW5tYWtlLCBab2JyaXN0IFRyYW5zcG9zaXRpb24gVGFibGUsXG4gKiBJdGVyYXRpdmUgRGVlcGVuaW5nLCBQcmluY2lwYWwgVmFyaWF0aW9uIFNlYXJjaCAoUFZTKSwgTnVsbC1Nb3ZlIFBydW5pbmcsXG4gKiBMYXRlIE1vdmUgUmVkdWN0aW9ucyAoTE1SKSwgQ2hlY2sgRXh0ZW5zaW9ucywgUXVpZXNjZW5jZSBTZWFyY2gsIEtpbGxlciAmIEhpc3RvcnkgaGV1cmlzdGljcyxcbiAqIGFuZCBQaWVjZS1TcXVhcmUgKyBLaW5nLVNhZmV0eSBldmFsdWF0aW9uLlxuICpcbiAqIENvb3BlcmF0aXZlIHRpbWUtc2xpY2VkIHN0ZXBwaW5nIGtlZXBzIHRoZSBVSSByZXNwb25zaXZlIGF0IDYwIEZQUyB3aXRoIHplcm8gV2ViIFdvcmtlciBDU1AgaXNzdWVzLlxuICovXG5cbi8vIFBpZWNlIGNvZGVzICgxLi4xNSkuIFBvc2l0aXZlID0gU2VudGUsIE5lZ2F0aXZlID0gR290ZS5cbmNvbnN0IEVNUFRZID0gMDtcbmNvbnN0IFAgPSAxO1xuY29uc3QgTCA9IDI7XG5jb25zdCBOID0gMztcbmNvbnN0IFMgPSA0O1xuY29uc3QgRyA9IDU7XG5jb25zdCBCID0gNjtcbmNvbnN0IFIgPSA3O1xuY29uc3QgSyA9IDg7XG5jb25zdCBQUCA9IDk7ICAvLyArUCAoXHUzMDY4KVxuY29uc3QgUEwgPSAxMDsgLy8gK0wgKFx1Njc0RilcbmNvbnN0IFBOID0gMTE7IC8vICtOIChcdTU3MkQpXG5jb25zdCBQUyA9IDEyOyAvLyArUyAoXHU1MTY4KVxuY29uc3QgUEIgPSAxNDsgLy8gK0IgKFx1OTlBQylcbmNvbnN0IFBSID0gMTU7IC8vICtSIChcdTlGOEQpXG5cbmNvbnN0IEJBU0VfVFlQRV9UT19DT0RFOiBSZWNvcmQ8QmFzZVBpZWNlVHlwZSwgbnVtYmVyPiA9IHtcbiAgUCxcbiAgTCxcbiAgTixcbiAgUyxcbiAgRyxcbiAgQixcbiAgUixcbiAgSyxcbn07XG5cbmNvbnN0IENPREVfVE9fSEFORF9UWVBFOiAoSGFuZFBpZWNlVHlwZSB8IG51bGwpW10gPSBbXG4gIG51bGwsXG4gICdQJyxcbiAgJ0wnLFxuICAnTicsXG4gICdTJyxcbiAgJ0cnLFxuICAnQicsXG4gICdSJyxcbl07XG5cbi8vIFBpZWNlIHZhbHVlcyAoYm9hcmQpXG5jb25zdCBQSUVDRV9WQUwgPSBuZXcgSW50MTZBcnJheShbXG4gIDAsICAgICAvLyAwOiBlbXB0eVxuICA5MCwgICAgLy8gMTogUFxuICAzMjAsICAgLy8gMjogTFxuICA0MDAsICAgLy8gMzogTlxuICA1NDAsICAgLy8gNDogU1xuICA2MDAsICAgLy8gNTogR1xuICA4NjAsICAgLy8gNjogQlxuICAxMDAwLCAgLy8gNzogUlxuICAxNTAwMCwgLy8gODogS1xuICA1NDAsICAgLy8gOTogK1BcbiAgNTQwLCAgIC8vIDEwOiArTFxuICA1NDAsICAgLy8gMTE6ICtOXG4gIDU0MCwgICAvLyAxMjogK1NcbiAgMCwgICAgIC8vIDEzOiB1bnVzZWRcbiAgMTA4MCwgIC8vIDE0OiArQlxuICAxMzIwLCAgLy8gMTU6ICtSXG5dKTtcblxuLy8gUGllY2UgdmFsdWVzIGluIGhhbmQgKHNsaWdodGx5IGhpZ2hlciBkdWUgdG8gZHJvcCBmbGV4aWJpbGl0eSlcbmNvbnN0IEhBTkRfVkFMID0gbmV3IEludDE2QXJyYXkoW1xuICAwLFxuICAxMDUsICAvLyBQXG4gIDM1MCwgIC8vIExcbiAgNDM1LCAgLy8gTlxuICA1ODUsICAvLyBTXG4gIDY0NSwgIC8vIEdcbiAgOTMwLCAgLy8gQlxuICAxMDkwLCAvLyBSXG5dKTtcblxuLy8gUGllY2Utc3F1YXJlIHRhYmxlcyBmcm9tIFNlbnRlJ3MgcGVyc3BlY3RpdmUgKHJvdyAwID0gdG9wL2VuZW15IGJhY2sgcmFuaywgcm93IDggPSBvd24gYmFjayByYW5rKVxuLy8gSW5kZXhlZCBieSBzcSA9IHIgKiA5ICsgYy4gRm9yIEdvdGUsIG1pcnJvciB3aXRoIDgwIC0gc3EuXG5jb25zdCBQU1RfUEFXTiA9IG5ldyBJbnQxNkFycmF5KFtcbiAgIDAsICAwLCAgMCwgIDAsICAwLCAgMCwgIDAsICAwLCAgMCxcbiAgNDgsIDQ4LCA1MiwgNTQsIDU2LCA1NCwgNTIsIDUwLCA0OCxcbiAgMzgsIDQwLCA0NiwgNDgsIDUwLCA0OCwgNDYsIDQ0LCAzOCxcbiAgMjYsIDI4LCAzNiwgMzgsIDQyLCAzOCwgMzYsIDM2LCAyNixcbiAgMTQsIDE4LCAyOCwgMjgsIDMyLCAyOCwgMjYsIDMyLCAxNCxcbiAgIDYsIDEwLCAyNCwgMTgsIDI0LCAxOCwgMTYsIDI2LCAgNixcbiAgIDAsICAyLCAgNCwgIDQsICA0LCAgNCwgIDQsICA2LCAgMCxcbiAgIDAsICAwLCAgMCwgIDAsICAwLCAgMCwgIDAsICAwLCAgMCxcbiAgIDAsICAwLCAgMCwgIDAsICAwLCAgMCwgIDAsICAwLCAgMCxcbl0pO1xuXG5jb25zdCBQU1RfS0lORyA9IG5ldyBJbnQxNkFycmF5KFtcbiAgLTkwLC05MCwtOTAsLTkwLC05MCwtOTAsLTkwLC05MCwtOTAsXG4gIC04MCwtODAsLTgwLC04MCwtODAsLTgwLC04MCwtODAsLTgwLFxuICAtNzAsLTcwLC03MCwtNzAsLTcwLC03MCwtNzAsLTcwLC03MCxcbiAgLTYwLC02MCwtNjAsLTYwLC02MCwtNjAsLTYwLC02MCwtNjAsXG4gIC01MCwtNTAsLTUwLC01MCwtNTAsLTUwLC01MCwtNTAsLTUwLFxuICAtMzUsLTM1LC0zNSwtNDAsLTQ1LC00MCwtMzUsLTM1LC0zNSxcbiAgLTE1LC0xMCwgLTgsLTE2LC0yMiwtMTYsIC04LC0xMCwtMTUsXG4gICAgNSwgMjgsIDIyLCAgOCwgLTQsICA4LCAyMiwgMjgsICA1LFxuICAgMTgsIDM0LCAyNiwgMTIsICAwLCAxMiwgMjYsIDM0LCAxOCxcbl0pO1xuXG5jb25zdCBQU1RfR09MRCA9IG5ldyBJbnQxNkFycmF5KFtcbiAgMTUsIDIyLCAyNiwgMzAsIDMyLCAzMCwgMjYsIDIyLCAxNSxcbiAgMjAsIDI4LCAzMiwgMzYsIDM4LCAzNiwgMzIsIDI4LCAyMCxcbiAgMTgsIDI0LCAzMCwgMzQsIDM2LCAzNCwgMzAsIDI0LCAxOCxcbiAgMTIsIDE4LCAyMiwgMjYsIDI4LCAyNiwgMjIsIDE4LCAxMixcbiAgIDYsIDEyLCAxNiwgMjAsIDIyLCAyMCwgMTYsIDEyLCAgNixcbiAgIDIsICA2LCAxMiwgMTQsIDE2LCAxNCwgMTIsICA2LCAgMixcbiAgIDAsICA4LCAxMiwgMTQsIDE0LCAxNCwgMTIsICA4LCAgMCxcbiAgIDIsIDEyLCAxNiwgMTYsIDE0LCAxNiwgMTYsIDEyLCAgMixcbiAgLTQsICA0LCAgOCwgMTAsICA2LCAxMCwgIDgsICA0LCAtNCxcbl0pO1xuXG5jb25zdCBQU1RfU0lMVkVSID0gbmV3IEludDE2QXJyYXkoW1xuICAxMCwgMTQsIDE4LCAyMCwgMjIsIDIwLCAxOCwgMTQsIDEwLFxuICAxNiwgMjIsIDI2LCAzMCwgMzIsIDMwLCAyNiwgMjIsIDE2LFxuICAxOCwgMjQsIDMwLCAzNCwgMzYsIDM0LCAzMCwgMjQsIDE4LFxuICAxNCwgMjAsIDI2LCAzMCwgMzIsIDMwLCAyNiwgMjAsIDE0LFxuICAgOCwgMTQsIDIwLCAyNCwgMjYsIDI0LCAyMCwgMTQsICA4LFxuICAgNCwgMTAsIDE2LCAxOCwgMjAsIDE4LCAxNiwgMTAsICA0LFxuICAgMiwgIDgsIDE0LCAxNiwgMTQsIDE2LCAxNCwgIDgsICAyLFxuICAgMCwgIDgsIDEyLCAxMiwgMTAsIDEyLCAxMiwgIDgsICAwLFxuICAtNiwgIDAsICA0LCAgNCwgIDIsICA0LCAgNCwgIDAsIC02LFxuXSk7XG5cbmNvbnN0IFBTVF9NQUpPUiA9IG5ldyBJbnQxNkFycmF5KFtcbiAgMjQsIDI4LCAzMiwgMzQsIDM2LCAzNCwgMzIsIDI4LCAyNCxcbiAgMjYsIDM0LCAzOCwgNDAsIDQyLCA0MCwgMzgsIDM0LCAyNixcbiAgMjIsIDMwLCAzNiwgMzgsIDQwLCAzOCwgMzYsIDMwLCAyMixcbiAgMTYsIDIyLCAyOCwgMzIsIDM0LCAzMiwgMjgsIDIyLCAxNixcbiAgMTAsIDE2LCAyMiwgMjYsIDI4LCAyNiwgMjIsIDE2LCAxMCxcbiAgIDYsIDEyLCAxNiwgMjAsIDIyLCAyMCwgMTYsIDEyLCAgNixcbiAgIDQsICA4LCAxMiwgMTQsIDE2LCAxNCwgMTIsICA4LCAgNCxcbiAgIDIsICA4LCAxMCwgMTAsIDEyLCAxMCwgMTAsICA4LCAgMixcbiAgIDAsICA0LCAgNiwgIDYsICA2LCAgNiwgIDYsICA0LCAgMCxcbl0pO1xuXG4vLyBNb3ZlIGJpdC1wYWNraW5nICgzMi1iaXQgaW50KTpcbi8vIGJpdHMgMC4uNjogICB0b1NxICgwLi44MClcbi8vIGJpdHMgNy4uMTM6ICBmcm9tU3EgKDAuLjgwKSBPUiAoODEgKyBwaWVjZVR5cGUpIGZvciBkcm9wICg4Mi4uODgpXG4vLyBiaXQgIDE0OiAgICAgcHJvbW90ZSAoMCBvciAxKVxuLy8gYml0cyAxNS4uMTk6IGNhcHR1cmVkIHVuc2lnbmVkIHBpZWNlIGNvZGUgKDAuLjE1KVxuLy8gYml0cyAyMC4uMjM6IG1vdmVkIHVuc2lnbmVkIHBpZWNlIGNvZGUgKDEuLjE1KVxuY29uc3QgRFJPUF9CQVNFID0gODE7XG5cbmZ1bmN0aW9uIGVuY29kZUJvYXJkTW92ZShcbiAgZnJvbVNxOiBudW1iZXIsXG4gIHRvU3E6IG51bWJlcixcbiAgcHJvbW90ZTogbnVtYmVyLFxuICBjYXB0dXJlZEFiczogbnVtYmVyLFxuICBtb3ZlZEFiczogbnVtYmVyLFxuKTogbnVtYmVyIHtcbiAgcmV0dXJuIChcbiAgICB0b1NxIHxcbiAgICAoZnJvbVNxIDw8IDcpIHxcbiAgICAocHJvbW90ZSA8PCAxNCkgfFxuICAgIChjYXB0dXJlZEFicyA8PCAxNSkgfFxuICAgIChtb3ZlZEFicyA8PCAyMClcbiAgKTtcbn1cblxuZnVuY3Rpb24gZW5jb2RlRHJvcE1vdmUocGllY2VDb2RlOiBudW1iZXIsIHRvU3E6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiB0b1NxIHwgKChEUk9QX0JBU0UgKyBwaWVjZUNvZGUpIDw8IDcpIHwgKHBpZWNlQ29kZSA8PCAyMCk7XG59XG5cbi8vIFpvYnJpc3QgaGFzaGluZyB0YWJsZXMgKGRldGVybWluaXN0aWMgUFJORyBmb3IgcmVwcm9kdWNpYmlsaXR5KVxuY29uc3QgWl9CT0FSRF9MTyA9IG5ldyBJbnQzMkFycmF5KDgxICogMzIpO1xuY29uc3QgWl9CT0FSRF9ISSA9IG5ldyBJbnQzMkFycmF5KDgxICogMzIpO1xuY29uc3QgWl9IQU5EX0xPID0gbmV3IEludDMyQXJyYXkoMTYgKiAxOSk7XG5jb25zdCBaX0hBTkRfSEkgPSBuZXcgSW50MzJBcnJheSgxNiAqIDE5KTtcbmxldCBaX1RVUk5fTE8gPSAwO1xubGV0IFpfVFVSTl9ISSA9IDA7XG5cbihmdW5jdGlvbiBpbml0Wm9icmlzdCgpIHtcbiAgbGV0IHNlZWQgPSAweDllMzc3OWI5O1xuICBjb25zdCBuZXh0MzIgPSAoKSA9PiB7XG4gICAgc2VlZCBePSBzZWVkIDw8IDEzO1xuICAgIHNlZWQgXj0gc2VlZCA+Pj4gMTc7XG4gICAgc2VlZCBePSBzZWVkIDw8IDU7XG4gICAgcmV0dXJuIHNlZWQgfCAwO1xuICB9O1xuICBmb3IgKGxldCBpID0gMDsgaSA8IFpfQk9BUkRfTE8ubGVuZ3RoOyBpKyspIHtcbiAgICBaX0JPQVJEX0xPW2ldID0gbmV4dDMyKCk7XG4gICAgWl9CT0FSRF9ISVtpXSA9IG5leHQzMigpO1xuICB9XG4gIGZvciAobGV0IGkgPSAwOyBpIDwgWl9IQU5EX0xPLmxlbmd0aDsgaSsrKSB7XG4gICAgWl9IQU5EX0xPW2ldID0gbmV4dDMyKCk7XG4gICAgWl9IQU5EX0hJW2ldID0gbmV4dDMyKCk7XG4gIH1cbiAgWl9UVVJOX0xPID0gbmV4dDMyKCk7XG4gIFpfVFVSTl9ISSA9IG5leHQzMigpO1xufSkoKTtcblxuLy8gVHJhbnNwb3NpdGlvbiBUYWJsZSAoNjU1MzYgZW50cmllcylcbmNvbnN0IFRUX1NJWkUgPSA2NTUzNjtcbmNvbnN0IFRUX01BU0sgPSBUVF9TSVpFIC0gMTtcbmNvbnN0IFRUX0VYQUNUID0gMTtcbmNvbnN0IFRUX0FMUEhBID0gMjsgLy8gdXBwZXIgYm91bmRcbmNvbnN0IFRUX0JFVEEgPSAzOyAgLy8gbG93ZXIgYm91bmRcblxuY29uc3QgTUFURV9TQ09SRSA9IDEwMDAwMDtcbmNvbnN0IE1BVEVfVEhSRVNIT0xEID0gOTAwMDA7XG5jb25zdCBNQVhfUExZID0gNjQ7XG5cbmNsYXNzIEZhc3RCb2FyZCB7XG4gIGdyaWQgPSBuZXcgSW50OEFycmF5KDgxKTtcbiAgaGFuZHMgPSBuZXcgSW50OEFycmF5KDE2KTsgLy8gMS4uNyBzZW50ZSwgOS4uMTUgZ290ZVxuICB0dXJuID0gMTsgLy8gMSA9IHNlbnRlLCAtMSA9IGdvdGVcbiAgc2VudGVLaW5nID0gLTE7XG4gIGdvdGVLaW5nID0gLTE7XG4gIGhhc2hMbyA9IDA7XG4gIGhhc2hIaSA9IDA7XG5cbiAgbG9hZEZyb20oc3RhdGU6IEJvYXJkU3RhdGUpOiB2b2lkIHtcbiAgICB0aGlzLmdyaWQuZmlsbCgwKTtcbiAgICB0aGlzLmhhbmRzLmZpbGwoMCk7XG4gICAgdGhpcy5zZW50ZUtpbmcgPSAtMTtcbiAgICB0aGlzLmdvdGVLaW5nID0gLTE7XG4gICAgdGhpcy5oYXNoTG8gPSAwO1xuICAgIHRoaXMuaGFzaEhpID0gMDtcblxuICAgIGZvciAobGV0IHIgPSAwOyByIDwgOTsgcisrKSB7XG4gICAgICBmb3IgKGxldCBjID0gMDsgYyA8IDk7IGMrKykge1xuICAgICAgICBjb25zdCBwID0gc3RhdGUuZ3JpZFtyXVtjXTtcbiAgICAgICAgaWYgKCFwKSBjb250aW51ZTtcbiAgICAgICAgbGV0IGNvZGUgPSBCQVNFX1RZUEVfVE9fQ09ERVtwLnR5cGVdO1xuICAgICAgICBpZiAocC5wcm9tb3RlZCkgY29kZSArPSA4O1xuICAgICAgICBjb25zdCBzaWduZWQgPSBwLm93bmVyID09PSAnc2VudGUnID8gY29kZSA6IC1jb2RlO1xuICAgICAgICBjb25zdCBzcSA9IHIgKiA5ICsgYztcbiAgICAgICAgdGhpcy5ncmlkW3NxXSA9IHNpZ25lZDtcbiAgICAgICAgaWYgKHAudHlwZSA9PT0gJ0snKSB7XG4gICAgICAgICAgaWYgKHAub3duZXIgPT09ICdzZW50ZScpIHRoaXMuc2VudGVLaW5nID0gc3E7XG4gICAgICAgICAgZWxzZSB0aGlzLmdvdGVLaW5nID0gc3E7XG4gICAgICAgIH1cbiAgICAgICAgY29uc3QgeklkeCA9IHNxICogMzIgKyAoc2lnbmVkICsgMTYpO1xuICAgICAgICB0aGlzLmhhc2hMbyBePSBaX0JPQVJEX0xPW3pJZHhdO1xuICAgICAgICB0aGlzLmhhc2hIaSBePSBaX0JPQVJEX0hJW3pJZHhdO1xuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGhhbmRNYXA6IFtIYW5kUGllY2VUeXBlLCBudW1iZXJdW10gPSBbXG4gICAgICBbJ1AnLCBQXSxcbiAgICAgIFsnTCcsIExdLFxuICAgICAgWydOJywgTl0sXG4gICAgICBbJ1MnLCBTXSxcbiAgICAgIFsnRycsIEddLFxuICAgICAgWydCJywgQl0sXG4gICAgICBbJ1InLCBSXSxcbiAgICBdO1xuICAgIGZvciAoY29uc3QgW3B0LCBjb2RlXSBvZiBoYW5kTWFwKSB7XG4gICAgICBjb25zdCBzYyA9IHN0YXRlLmhhbmRzLnNlbnRlW3B0XTtcbiAgICAgIGlmIChzYyA+IDApIHtcbiAgICAgICAgdGhpcy5oYW5kc1tjb2RlXSA9IHNjO1xuICAgICAgICBjb25zdCBoSWR4ID0gY29kZSAqIDE5ICsgTWF0aC5taW4oMTgsIHNjKTtcbiAgICAgICAgdGhpcy5oYXNoTG8gXj0gWl9IQU5EX0xPW2hJZHhdO1xuICAgICAgICB0aGlzLmhhc2hIaSBePSBaX0hBTkRfSElbaElkeF07XG4gICAgICB9XG4gICAgICBjb25zdCBnYyA9IHN0YXRlLmhhbmRzLmdvdGVbcHRdO1xuICAgICAgaWYgKGdjID4gMCkge1xuICAgICAgICB0aGlzLmhhbmRzWzggKyBjb2RlXSA9IGdjO1xuICAgICAgICBjb25zdCBoSWR4ID0gKDggKyBjb2RlKSAqIDE5ICsgTWF0aC5taW4oMTgsIGdjKTtcbiAgICAgICAgdGhpcy5oYXNoTG8gXj0gWl9IQU5EX0xPW2hJZHhdO1xuICAgICAgICB0aGlzLmhhc2hIaSBePSBaX0hBTkRfSElbaElkeF07XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy50dXJuID0gc3RhdGUudHVybiA9PT0gJ3NlbnRlJyA/IDEgOiAtMTtcbiAgICBpZiAodGhpcy50dXJuID09PSAtMSkge1xuICAgICAgdGhpcy5oYXNoTG8gXj0gWl9UVVJOX0xPO1xuICAgICAgdGhpcy5oYXNoSGkgXj0gWl9UVVJOX0hJO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgeG9yQm9hcmQoc3E6IG51bWJlciwgc2lnbmVkUGllY2U6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHpJZHggPSBzcSAqIDMyICsgKHNpZ25lZFBpZWNlICsgMTYpO1xuICAgIHRoaXMuaGFzaExvIF49IFpfQk9BUkRfTE9beklkeF07XG4gICAgdGhpcy5oYXNoSGkgXj0gWl9CT0FSRF9ISVt6SWR4XTtcbiAgfVxuXG4gIHByaXZhdGUgeG9ySGFuZChzbG90OiBudW1iZXIsIGNvdW50OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBoSWR4ID0gc2xvdCAqIDE5ICsgTWF0aC5taW4oMTgsIGNvdW50KTtcbiAgICB0aGlzLmhhc2hMbyBePSBaX0hBTkRfTE9baElkeF07XG4gICAgdGhpcy5oYXNoSGkgXj0gWl9IQU5EX0hJW2hJZHhdO1xuICB9XG5cbiAgbWFrZU1vdmUobW92ZTogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgdG9TcSA9IG1vdmUgJiAweDdmO1xuICAgIGNvbnN0IGZyb21SYXcgPSAobW92ZSA+PiA3KSAmIDB4N2Y7XG4gICAgY29uc3Qgc2lkZSA9IHRoaXMudHVybjtcblxuICAgIGlmIChmcm9tUmF3ID4gRFJPUF9CQVNFKSB7XG4gICAgICAvLyBEcm9wIG1vdmVcbiAgICAgIGNvbnN0IHBDb2RlID0gZnJvbVJhdyAtIERST1BfQkFTRTtcbiAgICAgIGNvbnN0IGhTbG90ID0gc2lkZSA9PT0gMSA/IHBDb2RlIDogOCArIHBDb2RlO1xuICAgICAgY29uc3Qgb2xkQ250ID0gdGhpcy5oYW5kc1toU2xvdF07XG4gICAgICB0aGlzLnhvckhhbmQoaFNsb3QsIG9sZENudCk7XG4gICAgICB0aGlzLmhhbmRzW2hTbG90XSA9IG9sZENudCAtIDE7XG4gICAgICB0aGlzLnhvckhhbmQoaFNsb3QsIG9sZENudCAtIDEpO1xuXG4gICAgICBjb25zdCBwbGFjZWQgPSBzaWRlICogcENvZGU7XG4gICAgICB0aGlzLmdyaWRbdG9TcV0gPSBwbGFjZWQ7XG4gICAgICB0aGlzLnhvckJvYXJkKHRvU3EsIHBsYWNlZCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGNvbnN0IGZyb21TcSA9IGZyb21SYXc7XG4gICAgICBjb25zdCBwcm9tb3RlID0gKG1vdmUgPj4gMTQpICYgMTtcbiAgICAgIGNvbnN0IGNhcEFicyA9IChtb3ZlID4+IDE1KSAmIDB4MWY7XG4gICAgICBjb25zdCBtb3ZlZFNpZ25lZCA9IHRoaXMuZ3JpZFtmcm9tU3FdO1xuICAgICAgY29uc3QgbW92ZWRBYnMgPSBtb3ZlZFNpZ25lZCA+IDAgPyBtb3ZlZFNpZ25lZCA6IC1tb3ZlZFNpZ25lZDtcblxuICAgICAgdGhpcy54b3JCb2FyZChmcm9tU3EsIG1vdmVkU2lnbmVkKTtcbiAgICAgIHRoaXMuZ3JpZFtmcm9tU3FdID0gRU1QVFk7XG5cbiAgICAgIGlmIChjYXBBYnMgIT09IDApIHtcbiAgICAgICAgY29uc3QgY2FwU2lnbmVkID0gLXNpZGUgKiBjYXBBYnM7XG4gICAgICAgIHRoaXMueG9yQm9hcmQodG9TcSwgY2FwU2lnbmVkKTtcbiAgICAgICAgY29uc3QgYmFzZUNhcCA9IGNhcEFicyA+IDggPyBjYXBBYnMgLSA4IDogY2FwQWJzO1xuICAgICAgICBpZiAoYmFzZUNhcCAhPT0gSykge1xuICAgICAgICAgIGNvbnN0IGhTbG90ID0gc2lkZSA9PT0gMSA/IGJhc2VDYXAgOiA4ICsgYmFzZUNhcDtcbiAgICAgICAgICBjb25zdCBvbGRDbnQgPSB0aGlzLmhhbmRzW2hTbG90XTtcbiAgICAgICAgICB0aGlzLnhvckhhbmQoaFNsb3QsIG9sZENudCk7XG4gICAgICAgICAgdGhpcy5oYW5kc1toU2xvdF0gPSBvbGRDbnQgKyAxO1xuICAgICAgICAgIHRoaXMueG9ySGFuZChoU2xvdCwgb2xkQ250ICsgMSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgaWYgKHNpZGUgPT09IDEpIHRoaXMuZ290ZUtpbmcgPSAtMTtcbiAgICAgICAgICBlbHNlIHRoaXMuc2VudGVLaW5nID0gLTE7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgY29uc3QgZmluYWxBYnMgPSBwcm9tb3RlID8gbW92ZWRBYnMgKyA4IDogbW92ZWRBYnM7XG4gICAgICBjb25zdCBmaW5hbFNpZ25lZCA9IHNpZGUgKiBmaW5hbEFicztcbiAgICAgIHRoaXMuZ3JpZFt0b1NxXSA9IGZpbmFsU2lnbmVkO1xuICAgICAgdGhpcy54b3JCb2FyZCh0b1NxLCBmaW5hbFNpZ25lZCk7XG5cbiAgICAgIGlmIChtb3ZlZEFicyA9PT0gSykge1xuICAgICAgICBpZiAoc2lkZSA9PT0gMSkgdGhpcy5zZW50ZUtpbmcgPSB0b1NxO1xuICAgICAgICBlbHNlIHRoaXMuZ290ZUtpbmcgPSB0b1NxO1xuICAgICAgfVxuICAgIH1cblxuICAgIHRoaXMudHVybiA9IC1zaWRlO1xuICAgIHRoaXMuaGFzaExvIF49IFpfVFVSTl9MTztcbiAgICB0aGlzLmhhc2hIaSBePSBaX1RVUk5fSEk7XG4gIH1cblxuICB1bm1ha2VNb3ZlKG1vdmU6IG51bWJlcik6IHZvaWQge1xuICAgIHRoaXMudHVybiA9IC10aGlzLnR1cm47XG4gICAgdGhpcy5oYXNoTG8gXj0gWl9UVVJOX0xPO1xuICAgIHRoaXMuaGFzaEhpIF49IFpfVFVSTl9ISTtcblxuICAgIGNvbnN0IHNpZGUgPSB0aGlzLnR1cm47XG4gICAgY29uc3QgdG9TcSA9IG1vdmUgJiAweDdmO1xuICAgIGNvbnN0IGZyb21SYXcgPSAobW92ZSA+PiA3KSAmIDB4N2Y7XG5cbiAgICBpZiAoZnJvbVJhdyA+IERST1BfQkFTRSkge1xuICAgICAgY29uc3QgcENvZGUgPSBmcm9tUmF3IC0gRFJPUF9CQVNFO1xuICAgICAgY29uc3QgcGxhY2VkID0gc2lkZSAqIHBDb2RlO1xuICAgICAgdGhpcy54b3JCb2FyZCh0b1NxLCBwbGFjZWQpO1xuICAgICAgdGhpcy5ncmlkW3RvU3FdID0gRU1QVFk7XG5cbiAgICAgIGNvbnN0IGhTbG90ID0gc2lkZSA9PT0gMSA/IHBDb2RlIDogOCArIHBDb2RlO1xuICAgICAgY29uc3Qgb2xkQ250ID0gdGhpcy5oYW5kc1toU2xvdF07XG4gICAgICB0aGlzLnhvckhhbmQoaFNsb3QsIG9sZENudCk7XG4gICAgICB0aGlzLmhhbmRzW2hTbG90XSA9IG9sZENudCArIDE7XG4gICAgICB0aGlzLnhvckhhbmQoaFNsb3QsIG9sZENudCArIDEpO1xuICAgIH0gZWxzZSB7XG4gICAgICBjb25zdCBmcm9tU3EgPSBmcm9tUmF3O1xuICAgICAgY29uc3QgY2FwQWJzID0gKG1vdmUgPj4gMTUpICYgMHgxZjtcbiAgICAgIGNvbnN0IG1vdmVkQWJzID0gKG1vdmUgPj4gMjApICYgMHhmO1xuICAgICAgY29uc3QgcGxhY2VkU2lnbmVkID0gdGhpcy5ncmlkW3RvU3FdO1xuXG4gICAgICB0aGlzLnhvckJvYXJkKHRvU3EsIHBsYWNlZFNpZ25lZCk7XG4gICAgICBpZiAoY2FwQWJzICE9PSAwKSB7XG4gICAgICAgIGNvbnN0IGNhcFNpZ25lZCA9IC1zaWRlICogY2FwQWJzO1xuICAgICAgICB0aGlzLmdyaWRbdG9TcV0gPSBjYXBTaWduZWQ7XG4gICAgICAgIHRoaXMueG9yQm9hcmQodG9TcSwgY2FwU2lnbmVkKTtcblxuICAgICAgICBjb25zdCBiYXNlQ2FwID0gY2FwQWJzID4gOCA/IGNhcEFicyAtIDggOiBjYXBBYnM7XG4gICAgICAgIGlmIChiYXNlQ2FwICE9PSBLKSB7XG4gICAgICAgICAgY29uc3QgaFNsb3QgPSBzaWRlID09PSAxID8gYmFzZUNhcCA6IDggKyBiYXNlQ2FwO1xuICAgICAgICAgIGNvbnN0IG9sZENudCA9IHRoaXMuaGFuZHNbaFNsb3RdO1xuICAgICAgICAgIHRoaXMueG9ySGFuZChoU2xvdCwgb2xkQ250KTtcbiAgICAgICAgICB0aGlzLmhhbmRzW2hTbG90XSA9IG9sZENudCAtIDE7XG4gICAgICAgICAgdGhpcy54b3JIYW5kKGhTbG90LCBvbGRDbnQgLSAxKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICBpZiAoc2lkZSA9PT0gMSkgdGhpcy5nb3RlS2luZyA9IHRvU3E7XG4gICAgICAgICAgZWxzZSB0aGlzLnNlbnRlS2luZyA9IHRvU3E7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuZ3JpZFt0b1NxXSA9IEVNUFRZO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBvcmlnU2lnbmVkID0gc2lkZSAqIG1vdmVkQWJzO1xuICAgICAgdGhpcy5ncmlkW2Zyb21TcV0gPSBvcmlnU2lnbmVkO1xuICAgICAgdGhpcy54b3JCb2FyZChmcm9tU3EsIG9yaWdTaWduZWQpO1xuXG4gICAgICBpZiAobW92ZWRBYnMgPT09IEspIHtcbiAgICAgICAgaWYgKHNpZGUgPT09IDEpIHRoaXMuc2VudGVLaW5nID0gZnJvbVNxO1xuICAgICAgICBlbHNlIHRoaXMuZ290ZUtpbmcgPSBmcm9tU3E7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgbWFrZU51bGxNb3ZlKCk6IHZvaWQge1xuICAgIHRoaXMudHVybiA9IC10aGlzLnR1cm47XG4gICAgdGhpcy5oYXNoTG8gXj0gWl9UVVJOX0xPO1xuICAgIHRoaXMuaGFzaEhpIF49IFpfVFVSTl9ISTtcbiAgfVxuXG4gIC8qKiBGYXN0IHJldmVyc2UtbG9va3VwIGF0dGFjayBjaGVjazogaXMgYHNxYCBhdHRhY2tlZCBieSBgYXR0YWNrZXJgICgxIG9yIC0xKT8gKi9cbiAgaXNBdHRhY2tlZChzcTogbnVtYmVyLCBhdHRhY2tlcjogbnVtYmVyKTogYm9vbGVhbiB7XG4gICAgY29uc3QgdHIgPSAoc3EgLyA5KSB8IDA7XG4gICAgY29uc3QgdGMgPSBzcSAlIDk7XG4gICAgY29uc3QgYXR0RGlyID0gYXR0YWNrZXIgPT09IDEgPyAtMSA6IDE7XG4gICAgY29uc3QgYmFja0RpciA9IC1hdHREaXI7XG4gICAgY29uc3QgZ3JpZCA9IHRoaXMuZ3JpZDtcblxuICAgIC8vIDEuIEtuaWdodFxuICAgIGNvbnN0IGtyID0gdHIgKyBiYWNrRGlyICogMjtcbiAgICBpZiAoa3IgPj0gMCAmJiBrciA8IDkpIHtcbiAgICAgIGNvbnN0IGtuaWdodFNpZ25lZCA9IGF0dGFja2VyICogTjtcbiAgICAgIGlmICh0YyA+IDAgJiYgZ3JpZFtrciAqIDkgKyB0YyAtIDFdID09PSBrbmlnaHRTaWduZWQpIHJldHVybiB0cnVlO1xuICAgICAgaWYgKHRjIDwgOCAmJiBncmlkW2tyICogOSArIHRjICsgMV0gPT09IGtuaWdodFNpZ25lZCkgcmV0dXJuIHRydWU7XG4gICAgfVxuXG4gICAgLy8gMi4gQWRqYWNlbnQgOCBzcXVhcmVzXG4gICAgZm9yIChsZXQgZHIgPSAtMTsgZHIgPD0gMTsgZHIrKykge1xuICAgICAgY29uc3QgbnIgPSB0ciArIGRyO1xuICAgICAgaWYgKG5yIDwgMCB8fCBuciA+PSA5KSBjb250aW51ZTtcbiAgICAgIGZvciAobGV0IGRjID0gLTE7IGRjIDw9IDE7IGRjKyspIHtcbiAgICAgICAgaWYgKGRyID09PSAwICYmIGRjID09PSAwKSBjb250aW51ZTtcbiAgICAgICAgY29uc3QgbmMgPSB0YyArIGRjO1xuICAgICAgICBpZiAobmMgPCAwIHx8IG5jID49IDkpIGNvbnRpbnVlO1xuICAgICAgICBjb25zdCBwID0gZ3JpZFtuciAqIDkgKyBuY107XG4gICAgICAgIGlmIChwID09PSAwIHx8IChwID4gMCA/IDEgOiAtMSkgIT09IGF0dGFja2VyKSBjb250aW51ZTtcblxuICAgICAgICBjb25zdCBhYnMgPSBwID4gMCA/IHAgOiAtcDtcbiAgICAgICAgaWYgKGFicyA9PT0gSyB8fCBhYnMgPT09IFBSIHx8IGFicyA9PT0gUEIpIHJldHVybiB0cnVlO1xuXG4gICAgICAgIGNvbnN0IG1yID0gLWRyO1xuICAgICAgICBjb25zdCBtYyA9IC1kYztcbiAgICAgICAgaWYgKGFicyA9PT0gRyB8fCAoYWJzID49IFBQICYmIGFicyA8PSBQUykpIHtcbiAgICAgICAgICBpZiAobXIgPT09IGF0dERpciB8fCAobXIgPT09IDAgJiYgKG1jID09PSAxIHx8IG1jID09PSAtMSkpIHx8IChtciA9PT0gLWF0dERpciAmJiBtYyA9PT0gMCkpIHtcbiAgICAgICAgICAgIHJldHVybiB0cnVlO1xuICAgICAgICAgIH1cbiAgICAgICAgfSBlbHNlIGlmIChhYnMgPT09IFMpIHtcbiAgICAgICAgICBpZiAoKGRyICE9PSAwICYmIGRjICE9PSAwKSB8fCAobXIgPT09IGF0dERpciAmJiBtYyA9PT0gMCkpIHJldHVybiB0cnVlO1xuICAgICAgICB9IGVsc2UgaWYgKGFicyA9PT0gUCkge1xuICAgICAgICAgIGlmIChtciA9PT0gYXR0RGlyICYmIG1jID09PSAwKSByZXR1cm4gdHJ1ZTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDMuIE9ydGhvZ29uYWwgcmF5cyAoUiwgK1IsIGFuZCBMIGZyb20gYmFja0RpcilcbiAgICBjb25zdCByb29rMSA9IGF0dGFja2VyICogUjtcbiAgICBjb25zdCByb29rMiA9IGF0dGFja2VyICogUFI7XG4gICAgY29uc3QgbGFuY2UgPSBhdHRhY2tlciAqIEw7XG5cbiAgICAvLyBVcCAoZHI9LTEsIGRjPTApXG4gICAgZm9yIChsZXQgbnIgPSB0ciAtIDE7IG5yID49IDA7IG5yLS0pIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW25yICogOSArIHRjXTtcbiAgICAgIGlmIChwICE9PSAwKSB7XG4gICAgICAgIGlmIChwID09PSByb29rMSB8fCBwID09PSByb29rMiB8fCAoYmFja0RpciA9PT0gLTEgJiYgcCA9PT0gbGFuY2UpKSByZXR1cm4gdHJ1ZTtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG4gICAgfVxuICAgIC8vIERvd24gKGRyPTEsIGRjPTApXG4gICAgZm9yIChsZXQgbnIgPSB0ciArIDE7IG5yIDwgOTsgbnIrKykge1xuICAgICAgY29uc3QgcCA9IGdyaWRbbnIgKiA5ICsgdGNdO1xuICAgICAgaWYgKHAgIT09IDApIHtcbiAgICAgICAgaWYgKHAgPT09IHJvb2sxIHx8IHAgPT09IHJvb2syIHx8IChiYWNrRGlyID09PSAxICYmIHAgPT09IGxhbmNlKSkgcmV0dXJuIHRydWU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cbiAgICAvLyBMZWZ0XG4gICAgZm9yIChsZXQgbmMgPSB0YyAtIDE7IG5jID49IDA7IG5jLS0pIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW3RyICogOSArIG5jXTtcbiAgICAgIGlmIChwICE9PSAwKSB7XG4gICAgICAgIGlmIChwID09PSByb29rMSB8fCBwID09PSByb29rMikgcmV0dXJuIHRydWU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cbiAgICAvLyBSaWdodFxuICAgIGZvciAobGV0IG5jID0gdGMgKyAxOyBuYyA8IDk7IG5jKyspIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW3RyICogOSArIG5jXTtcbiAgICAgIGlmIChwICE9PSAwKSB7XG4gICAgICAgIGlmIChwID09PSByb29rMSB8fCBwID09PSByb29rMikgcmV0dXJuIHRydWU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDQuIERpYWdvbmFsIHJheXMgKEIsICtCKVxuICAgIGNvbnN0IGJpc2gxID0gYXR0YWNrZXIgKiBCO1xuICAgIGNvbnN0IGJpc2gyID0gYXR0YWNrZXIgKiBQQjtcbiAgICBmb3IgKGxldCBuciA9IHRyIC0gMSwgbmMgPSB0YyAtIDE7IG5yID49IDAgJiYgbmMgPj0gMDsgbnItLSwgbmMtLSkge1xuICAgICAgY29uc3QgcCA9IGdyaWRbbnIgKiA5ICsgbmNdO1xuICAgICAgaWYgKHAgIT09IDApIHtcbiAgICAgICAgaWYgKHAgPT09IGJpc2gxIHx8IHAgPT09IGJpc2gyKSByZXR1cm4gdHJ1ZTtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG4gICAgfVxuICAgIGZvciAobGV0IG5yID0gdHIgLSAxLCBuYyA9IHRjICsgMTsgbnIgPj0gMCAmJiBuYyA8IDk7IG5yLS0sIG5jKyspIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW25yICogOSArIG5jXTtcbiAgICAgIGlmIChwICE9PSAwKSB7XG4gICAgICAgIGlmIChwID09PSBiaXNoMSB8fCBwID09PSBiaXNoMikgcmV0dXJuIHRydWU7XG4gICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cbiAgICBmb3IgKGxldCBuciA9IHRyICsgMSwgbmMgPSB0YyAtIDE7IG5yIDwgOSAmJiBuYyA+PSAwOyBucisrLCBuYy0tKSB7XG4gICAgICBjb25zdCBwID0gZ3JpZFtuciAqIDkgKyBuY107XG4gICAgICBpZiAocCAhPT0gMCkge1xuICAgICAgICBpZiAocCA9PT0gYmlzaDEgfHwgcCA9PT0gYmlzaDIpIHJldHVybiB0cnVlO1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICB9XG4gICAgZm9yIChsZXQgbnIgPSB0ciArIDEsIG5jID0gdGMgKyAxOyBuciA8IDkgJiYgbmMgPCA5OyBucisrLCBuYysrKSB7XG4gICAgICBjb25zdCBwID0gZ3JpZFtuciAqIDkgKyBuY107XG4gICAgICBpZiAocCAhPT0gMCkge1xuICAgICAgICBpZiAocCA9PT0gYmlzaDEgfHwgcCA9PT0gYmlzaDIpIHJldHVybiB0cnVlO1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICB9XG5cbiAgICByZXR1cm4gZmFsc2U7XG4gIH1cblxuICBpc0luQ2hlY2soc2lkZTogbnVtYmVyKTogYm9vbGVhbiB7XG4gICAgY29uc3Qga1NxID0gc2lkZSA9PT0gMSA/IHRoaXMuc2VudGVLaW5nIDogdGhpcy5nb3RlS2luZztcbiAgICBpZiAoa1NxIDwgMCkgcmV0dXJuIGZhbHNlO1xuICAgIHJldHVybiB0aGlzLmlzQXR0YWNrZWQoa1NxLCAtc2lkZSk7XG4gIH1cblxuICBoYXNQYXduT25GaWxlKGM6IG51bWJlciwgc2lkZTogbnVtYmVyKTogYm9vbGVhbiB7XG4gICAgY29uc3QgdGFyZ2V0ID0gc2lkZSAqIFA7XG4gICAgY29uc3QgZ3JpZCA9IHRoaXMuZ3JpZDtcbiAgICBmb3IgKGxldCByID0gMDsgciA8IDk7IHIrKykge1xuICAgICAgaWYgKGdyaWRbciAqIDkgKyBjXSA9PT0gdGFyZ2V0KSByZXR1cm4gdHJ1ZTtcbiAgICB9XG4gICAgcmV0dXJuIGZhbHNlO1xuICB9XG5cbiAgLyoqIEdlbmVyYXRlIHBzZXVkby1sZWdhbCBtb3ZlcyBpbnRvIGBvdXRgIGJ1ZmZlciBzdGFydGluZyBhdCBgb2Zmc2V0YC4gUmV0dXJucyBuZXcgZW5kIGluZGV4LiAqL1xuICBnZW5lcmF0ZVBzZXVkb01vdmVzKG91dDogSW50MzJBcnJheSwgb2Zmc2V0OiBudW1iZXIsIGNhcHR1cmVzT25seTogYm9vbGVhbik6IG51bWJlciB7XG4gICAgbGV0IGlkeCA9IG9mZnNldDtcbiAgICBjb25zdCBzaWRlID0gdGhpcy50dXJuO1xuICAgIGNvbnN0IGRpciA9IHNpZGUgPT09IDEgPyAtMSA6IDE7XG4gICAgY29uc3QgZ3JpZCA9IHRoaXMuZ3JpZDtcblxuICAgIGNvbnN0IHB1c2hCb2FyZE1vdmUgPSAoZnJvbVNxOiBudW1iZXIsIHRvU3E6IG51bWJlciwgbW92ZWRBYnM6IG51bWJlciwgY2FwQWJzOiBudW1iZXIpID0+IHtcbiAgICAgIGlmIChjYXB0dXJlc09ubHkgJiYgY2FwQWJzID09PSAwKSB7XG4gICAgICAgIC8vIEFsc28gYWxsb3cgcHJvbW90aW9ucyBpbiBxdWllc2NlbmNlXG4gICAgICAgIGNvbnN0IGZyb21SID0gKGZyb21TcSAvIDkpIHwgMDtcbiAgICAgICAgY29uc3QgdG9SID0gKHRvU3EgLyA5KSB8IDA7XG4gICAgICAgIGNvbnN0IGNhblByb20gPVxuICAgICAgICAgIG1vdmVkQWJzIDwgOCAmJlxuICAgICAgICAgIG1vdmVkQWJzICE9PSBHICYmXG4gICAgICAgICAgKHNpZGUgPT09IDEgPyBmcm9tUiA8PSAyIHx8IHRvUiA8PSAyIDogZnJvbVIgPj0gNiB8fCB0b1IgPj0gNik7XG4gICAgICAgIGlmICghY2FuUHJvbSkgcmV0dXJuO1xuICAgICAgICBvdXRbaWR4KytdID0gZW5jb2RlQm9hcmRNb3ZlKGZyb21TcSwgdG9TcSwgMSwgY2FwQWJzLCBtb3ZlZEFicyk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cblxuICAgICAgY29uc3QgZnJvbVIgPSAoZnJvbVNxIC8gOSkgfCAwO1xuICAgICAgY29uc3QgdG9SID0gKHRvU3EgLyA5KSB8IDA7XG4gICAgICBjb25zdCBjYW5Qcm9tID1cbiAgICAgICAgbW92ZWRBYnMgPCA4ICYmXG4gICAgICAgIG1vdmVkQWJzICE9PSBHICYmXG4gICAgICAgIChzaWRlID09PSAxID8gZnJvbVIgPD0gMiB8fCB0b1IgPD0gMiA6IGZyb21SID49IDYgfHwgdG9SID49IDYpO1xuXG4gICAgICBpZiAoY2FuUHJvbSkge1xuICAgICAgICBjb25zdCBtdXN0UHJvbSA9XG4gICAgICAgICAgKChtb3ZlZEFicyA9PT0gUCB8fCBtb3ZlZEFicyA9PT0gTCkgJiYgKHNpZGUgPT09IDEgPyB0b1IgPT09IDAgOiB0b1IgPT09IDgpKSB8fFxuICAgICAgICAgIChtb3ZlZEFicyA9PT0gTiAmJiAoc2lkZSA9PT0gMSA/IHRvUiA8PSAxIDogdG9SID49IDcpKTtcbiAgICAgICAgb3V0W2lkeCsrXSA9IGVuY29kZUJvYXJkTW92ZShmcm9tU3EsIHRvU3EsIDEsIGNhcEFicywgbW92ZWRBYnMpO1xuICAgICAgICBpZiAoIW11c3RQcm9tKSB7XG4gICAgICAgICAgLy8gUHJ1bmUgY2xlYXJseSBpbmZlcmlvciBub24tcHJvbW90aW9ucyBvZiBSLCBCLCBQIGluIGRlZXAgc2VhcmNoPyBLZWVwIFNpbHZlci9LbmlnaHQvTGFuY2UgdW5wcm9tb3RlZC5cbiAgICAgICAgICBpZiAobW92ZWRBYnMgIT09IFIgJiYgbW92ZWRBYnMgIT09IEIgJiYgbW92ZWRBYnMgIT09IFApIHtcbiAgICAgICAgICAgIG91dFtpZHgrK10gPSBlbmNvZGVCb2FyZE1vdmUoZnJvbVNxLCB0b1NxLCAwLCBjYXBBYnMsIG1vdmVkQWJzKTtcbiAgICAgICAgICB9IGVsc2UgaWYgKGNhcHR1cmVzT25seSkge1xuICAgICAgICAgICAgLy8gU2tpcCB1bnByb21vdGVkIFIvQi9QIGluIHF1aWVzY2VuY2VcbiAgICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgICAgb3V0W2lkeCsrXSA9IGVuY29kZUJvYXJkTW92ZShmcm9tU3EsIHRvU3EsIDAsIGNhcEFicywgbW92ZWRBYnMpO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfSBlbHNlIHtcbiAgICAgICAgb3V0W2lkeCsrXSA9IGVuY29kZUJvYXJkTW92ZShmcm9tU3EsIHRvU3EsIDAsIGNhcEFicywgbW92ZWRBYnMpO1xuICAgICAgfVxuICAgIH07XG5cbiAgICBjb25zdCB0cnlTdGVwID0gKGZyb21TcTogbnVtYmVyLCByOiBudW1iZXIsIGM6IG51bWJlciwgZHI6IG51bWJlciwgZGM6IG51bWJlciwgbW92ZWRBYnM6IG51bWJlcikgPT4ge1xuICAgICAgY29uc3QgbnIgPSByICsgZHI7XG4gICAgICBjb25zdCBuYyA9IGMgKyBkYztcbiAgICAgIGlmIChuciA8IDAgfHwgbnIgPj0gOSB8fCBuYyA8IDAgfHwgbmMgPj0gOSkgcmV0dXJuO1xuICAgICAgY29uc3QgdG9TcSA9IG5yICogOSArIG5jO1xuICAgICAgY29uc3Qgb2NjID0gZ3JpZFt0b1NxXTtcbiAgICAgIGlmIChvY2MgIT09IDApIHtcbiAgICAgICAgaWYgKChvY2MgPiAwID8gMSA6IC0xKSA9PT0gc2lkZSkgcmV0dXJuO1xuICAgICAgICBwdXNoQm9hcmRNb3ZlKGZyb21TcSwgdG9TcSwgbW92ZWRBYnMsIG9jYyA+IDAgPyBvY2MgOiAtb2NjKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHB1c2hCb2FyZE1vdmUoZnJvbVNxLCB0b1NxLCBtb3ZlZEFicywgMCk7XG4gICAgICB9XG4gICAgfTtcblxuICAgIGNvbnN0IHRyeVNsaWRlID0gKGZyb21TcTogbnVtYmVyLCByOiBudW1iZXIsIGM6IG51bWJlciwgZHI6IG51bWJlciwgZGM6IG51bWJlciwgbW92ZWRBYnM6IG51bWJlcikgPT4ge1xuICAgICAgbGV0IG5yID0gciArIGRyO1xuICAgICAgbGV0IG5jID0gYyArIGRjO1xuICAgICAgd2hpbGUgKG5yID49IDAgJiYgbnIgPCA5ICYmIG5jID49IDAgJiYgbmMgPCA5KSB7XG4gICAgICAgIGNvbnN0IHRvU3EgPSBuciAqIDkgKyBuYztcbiAgICAgICAgY29uc3Qgb2NjID0gZ3JpZFt0b1NxXTtcbiAgICAgICAgaWYgKG9jYyAhPT0gMCkge1xuICAgICAgICAgIGlmICgob2NjID4gMCA/IDEgOiAtMSkgIT09IHNpZGUpIHtcbiAgICAgICAgICAgIHB1c2hCb2FyZE1vdmUoZnJvbVNxLCB0b1NxLCBtb3ZlZEFicywgb2NjID4gMCA/IG9jYyA6IC1vY2MpO1xuICAgICAgICAgIH1cbiAgICAgICAgICBicmVhaztcbiAgICAgICAgfVxuICAgICAgICBwdXNoQm9hcmRNb3ZlKGZyb21TcSwgdG9TcSwgbW92ZWRBYnMsIDApO1xuICAgICAgICBuciArPSBkcjtcbiAgICAgICAgbmMgKz0gZGM7XG4gICAgICB9XG4gICAgfTtcblxuICAgIC8vIDEuIEJvYXJkIG1vdmVzXG4gICAgZm9yIChsZXQgc3EgPSAwOyBzcSA8IDgxOyBzcSsrKSB7XG4gICAgICBjb25zdCBwID0gZ3JpZFtzcV07XG4gICAgICBpZiAocCA9PT0gMCB8fCAocCA+IDAgPyAxIDogLTEpICE9PSBzaWRlKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGFicyA9IHAgPiAwID8gcCA6IC1wO1xuICAgICAgY29uc3QgciA9IChzcSAvIDkpIHwgMDtcbiAgICAgIGNvbnN0IGMgPSBzcSAlIDk7XG5cbiAgICAgIHN3aXRjaCAoYWJzKSB7XG4gICAgICAgIGNhc2UgUDpcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCBkaXIsIDAsIGFicyk7XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIGNhc2UgTDpcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgZGlyLCAwLCBhYnMpO1xuICAgICAgICAgIGJyZWFrO1xuICAgICAgICBjYXNlIE46XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgZGlyICogMiwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgZGlyICogMiwgMSwgYWJzKTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBTOlxuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIGRpciwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgZGlyLCAwLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIGRpciwgMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAtZGlyLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAtZGlyLCAxLCBhYnMpO1xuICAgICAgICAgIGJyZWFrO1xuICAgICAgICBjYXNlIEc6XG4gICAgICAgIGNhc2UgUFA6XG4gICAgICAgIGNhc2UgUEw6XG4gICAgICAgIGNhc2UgUE46XG4gICAgICAgIGNhc2UgUFM6XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgZGlyLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCBkaXIsIDAsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgZGlyLCAxLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIDAsIC0xLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIDAsIDEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgLWRpciwgMCwgYWJzKTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBCOlxuICAgICAgICAgIHRyeVNsaWRlKHNxLCByLCBjLCAtMSwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIC0xLCAxLCBhYnMpO1xuICAgICAgICAgIHRyeVNsaWRlKHNxLCByLCBjLCAxLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgMSwgMSwgYWJzKTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBSOlxuICAgICAgICAgIHRyeVNsaWRlKHNxLCByLCBjLCAtMSwgMCwgYWJzKTtcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgMSwgMCwgYWJzKTtcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgMCwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIDAsIDEsIGFicyk7XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIGNhc2UgUEI6XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIC0xLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgLTEsIDEsIGFicyk7XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIDEsIC0xLCBhYnMpO1xuICAgICAgICAgIHRyeVNsaWRlKHNxLCByLCBjLCAxLCAxLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIC0xLCAwLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIDEsIDAsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgMCwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgMCwgMSwgYWJzKTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBQUjpcbiAgICAgICAgICB0cnlTbGlkZShzcSwgciwgYywgLTEsIDAsIGFicyk7XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIDEsIDAsIGFicyk7XG4gICAgICAgICAgdHJ5U2xpZGUoc3EsIHIsIGMsIDAsIC0xLCBhYnMpO1xuICAgICAgICAgIHRyeVNsaWRlKHNxLCByLCBjLCAwLCAxLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIC0xLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAtMSwgMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAxLCAtMSwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAxLCAxLCBhYnMpO1xuICAgICAgICAgIGJyZWFrO1xuICAgICAgICBjYXNlIEs6XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgLTEsIC0xLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIC0xLCAwLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIC0xLCAxLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIDAsIC0xLCBhYnMpO1xuICAgICAgICAgIHRyeVN0ZXAoc3EsIHIsIGMsIDAsIDEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgMSwgLTEsIGFicyk7XG4gICAgICAgICAgdHJ5U3RlcChzcSwgciwgYywgMSwgMCwgYWJzKTtcbiAgICAgICAgICB0cnlTdGVwKHNxLCByLCBjLCAxLCAxLCBhYnMpO1xuICAgICAgICAgIGJyZWFrO1xuICAgICAgfVxuICAgIH1cblxuICAgIGlmIChjYXB0dXJlc09ubHkpIHJldHVybiBpZHg7XG5cbiAgICAvLyAyLiBEcm9wc1xuICAgIGNvbnN0IGhhbmRPZmZzZXQgPSBzaWRlID09PSAxID8gMCA6IDg7XG4gICAgY29uc3QgcGF3bkZpbGVNYXNrID0gbmV3IFVpbnQ4QXJyYXkoOSk7XG4gICAgaWYgKHRoaXMuaGFuZHNbaGFuZE9mZnNldCArIFBdID4gMCkge1xuICAgICAgZm9yIChsZXQgYyA9IDA7IGMgPCA5OyBjKyspIHtcbiAgICAgICAgaWYgKHRoaXMuaGFzUGF3bk9uRmlsZShjLCBzaWRlKSkgcGF3bkZpbGVNYXNrW2NdID0gMTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBmb3IgKGxldCBwQ29kZSA9IFI7IHBDb2RlID49IFA7IHBDb2RlLS0pIHtcbiAgICAgIGlmICh0aGlzLmhhbmRzW2hhbmRPZmZzZXQgKyBwQ29kZV0gPD0gMCkgY29udGludWU7XG4gICAgICBsZXQgbWluUiA9IDA7XG4gICAgICBsZXQgbWF4UiA9IDg7XG4gICAgICBpZiAocENvZGUgPT09IFAgfHwgcENvZGUgPT09IEwpIHtcbiAgICAgICAgaWYgKHNpZGUgPT09IDEpIG1pblIgPSAxO1xuICAgICAgICBlbHNlIG1heFIgPSA3O1xuICAgICAgfSBlbHNlIGlmIChwQ29kZSA9PT0gTikge1xuICAgICAgICBpZiAoc2lkZSA9PT0gMSkgbWluUiA9IDI7XG4gICAgICAgIGVsc2UgbWF4UiA9IDY7XG4gICAgICB9XG5cbiAgICAgIGZvciAobGV0IHIgPSBtaW5SOyByIDw9IG1heFI7IHIrKykge1xuICAgICAgICBjb25zdCByb3dCYXNlID0gciAqIDk7XG4gICAgICAgIGZvciAobGV0IGMgPSAwOyBjIDwgOTsgYysrKSB7XG4gICAgICAgICAgaWYgKGdyaWRbcm93QmFzZSArIGNdICE9PSBFTVBUWSkgY29udGludWU7XG4gICAgICAgICAgaWYgKHBDb2RlID09PSBQICYmIHBhd25GaWxlTWFza1tjXSkgY29udGludWU7XG4gICAgICAgICAgb3V0W2lkeCsrXSA9IGVuY29kZURyb3BNb3ZlKHBDb2RlLCByb3dCYXNlICsgYyk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICByZXR1cm4gaWR4O1xuICB9XG5cbiAgLyoqIENoZWNrIGlmIGN1cnJlbnQgc2lkZSBoYXMgYW55IGxlZ2FsIG1vdmUgKHVzZWQgZm9yIFVjaGlmdXp1bWUgY2hlY2spLiAqL1xuICBoYXNBbnlMZWdhbE1vdmUoc2NyYXRjaEJ1ZjogSW50MzJBcnJheSwgb2Zmc2V0OiBudW1iZXIpOiBib29sZWFuIHtcbiAgICBjb25zdCBzaWRlID0gdGhpcy50dXJuO1xuICAgIGNvbnN0IGVuZCA9IHRoaXMuZ2VuZXJhdGVQc2V1ZG9Nb3ZlcyhzY3JhdGNoQnVmLCBvZmZzZXQsIGZhbHNlKTtcbiAgICBmb3IgKGxldCBpID0gb2Zmc2V0OyBpIDwgZW5kOyBpKyspIHtcbiAgICAgIGNvbnN0IG0gPSBzY3JhdGNoQnVmW2ldO1xuICAgICAgdGhpcy5tYWtlTW92ZShtKTtcbiAgICAgIGNvbnN0IGlsbGVnYWwgPSB0aGlzLmlzSW5DaGVjayhzaWRlKTtcbiAgICAgIHRoaXMudW5tYWtlTW92ZShtKTtcbiAgICAgIGlmICghaWxsZWdhbCkgcmV0dXJuIHRydWU7XG4gICAgfVxuICAgIHJldHVybiBmYWxzZTtcbiAgfVxuXG4gIC8qKiBTdGF0aWMgZXZhbHVhdGlvbiBmcm9tIGN1cnJlbnQgc2lkZS10by1tb3ZlJ3MgcGVyc3BlY3RpdmUgKG5lZ2FtYXggY29udmVudGlvbikuICovXG4gIGV2YWx1YXRlKCk6IG51bWJlciB7XG4gICAgbGV0IHNjb3JlID0gMDsgLy8gU2VudGUgcGVyc3BlY3RpdmVcbiAgICBjb25zdCBncmlkID0gdGhpcy5ncmlkO1xuICAgIGNvbnN0IHNrID0gdGhpcy5zZW50ZUtpbmc7XG4gICAgY29uc3QgZ2sgPSB0aGlzLmdvdGVLaW5nO1xuICAgIGNvbnN0IHNrUiA9IHNrID49IDAgPyAoc2sgLyA5KSB8IDAgOiA4O1xuICAgIGNvbnN0IHNrQyA9IHNrID49IDAgPyBzayAlIDkgOiA0O1xuICAgIGNvbnN0IGdrUiA9IGdrID49IDAgPyAoZ2sgLyA5KSB8IDAgOiAwO1xuICAgIGNvbnN0IGdrQyA9IGdrID49IDAgPyBnayAlIDkgOiA0O1xuXG4gICAgbGV0IHNlbnRlS2luZ0RlZiA9IDA7XG4gICAgbGV0IGdvdGVLaW5nRGVmID0gMDtcbiAgICBsZXQgc2VudGVBdHRhY2tPbkdvdGUgPSAwO1xuICAgIGxldCBnb3RlQXR0YWNrT25TZW50ZSA9IDA7XG5cbiAgICBmb3IgKGxldCBzcSA9IDA7IHNxIDwgODE7IHNxKyspIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW3NxXTtcbiAgICAgIGlmIChwID09PSAwKSBjb250aW51ZTtcblxuICAgICAgY29uc3QgaXNTZW50ZSA9IHAgPiAwO1xuICAgICAgY29uc3QgYWJzID0gaXNTZW50ZSA/IHAgOiAtcDtcbiAgICAgIGNvbnN0IHBzdFNxID0gaXNTZW50ZSA/IHNxIDogODAgLSBzcTtcbiAgICAgIGxldCB2YWwgPSBQSUVDRV9WQUxbYWJzXTtcblxuICAgICAgc3dpdGNoIChhYnMpIHtcbiAgICAgICAgY2FzZSBQOlxuICAgICAgICAgIHZhbCArPSBQU1RfUEFXTltwc3RTcV07XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIGNhc2UgSzpcbiAgICAgICAgICB2YWwgKz0gUFNUX0tJTkdbcHN0U3FdO1xuICAgICAgICAgIGJyZWFrO1xuICAgICAgICBjYXNlIEc6XG4gICAgICAgIGNhc2UgUFA6XG4gICAgICAgIGNhc2UgUEw6XG4gICAgICAgIGNhc2UgUE46XG4gICAgICAgIGNhc2UgUFM6XG4gICAgICAgICAgdmFsICs9IFBTVF9HT0xEW3BzdFNxXTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBTOlxuICAgICAgICAgIHZhbCArPSBQU1RfU0lMVkVSW3BzdFNxXTtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgY2FzZSBCOlxuICAgICAgICBjYXNlIFI6XG4gICAgICAgIGNhc2UgUEI6XG4gICAgICAgIGNhc2UgUFI6XG4gICAgICAgICAgdmFsICs9IFBTVF9NQUpPUltwc3RTcV07XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIGNhc2UgTjpcbiAgICAgICAgY2FzZSBMOiB7XG4gICAgICAgICAgY29uc3QgYWR2ID0gaXNTZW50ZSA/IDggLSAoKHNxIC8gOSkgfCAwKSA6IChzcSAvIDkpIHwgMDtcbiAgICAgICAgICB2YWwgKz0gYWR2ICogNjtcbiAgICAgICAgICBicmVhaztcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICBjb25zdCByID0gKHNxIC8gOSkgfCAwO1xuICAgICAgY29uc3QgYyA9IHNxICUgOTtcblxuICAgICAgaWYgKGlzU2VudGUpIHtcbiAgICAgICAgaWYgKGFicyA9PT0gRyB8fCBhYnMgPT09IFMpIHtcbiAgICAgICAgICBjb25zdCBkT3duID0gTWF0aC5tYXgoTWF0aC5hYnMociAtIHNrUiksIE1hdGguYWJzKGMgLSBza0MpKTtcbiAgICAgICAgICBpZiAoZE93biA8PSAyKSBzZW50ZUtpbmdEZWYgKz0gZE93biA9PT0gMSA/IDI0IDogMTI7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKGFicyAhPT0gSykge1xuICAgICAgICAgIGNvbnN0IGRFbmVteSA9IE1hdGguYWJzKHIgLSBna1IpICsgTWF0aC5hYnMoYyAtIGdrQyk7XG4gICAgICAgICAgaWYgKGRFbmVteSA8PSAzKSB7XG4gICAgICAgICAgICBjb25zdCB3ZWlnaHQgPSBhYnMgPj0gUEIgPyAyNCA6IGFicyA+PSBHID8gMTYgOiBhYnMgPj0gUyA/IDEyIDogNztcbiAgICAgICAgICAgIHNlbnRlQXR0YWNrT25Hb3RlICs9ICg0IC0gZEVuZW15KSAqIHdlaWdodDtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgICAgc2NvcmUgKz0gdmFsO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgaWYgKGFicyA9PT0gRyB8fCBhYnMgPT09IFMpIHtcbiAgICAgICAgICBjb25zdCBkT3duID0gTWF0aC5tYXgoTWF0aC5hYnMociAtIGdrUiksIE1hdGguYWJzKGMgLSBna0MpKTtcbiAgICAgICAgICBpZiAoZE93biA8PSAyKSBnb3RlS2luZ0RlZiArPSBkT3duID09PSAxID8gMjQgOiAxMjtcbiAgICAgICAgfVxuICAgICAgICBpZiAoYWJzICE9PSBLKSB7XG4gICAgICAgICAgY29uc3QgZEVuZW15ID0gTWF0aC5hYnMociAtIHNrUikgKyBNYXRoLmFicyhjIC0gc2tDKTtcbiAgICAgICAgICBpZiAoZEVuZW15IDw9IDMpIHtcbiAgICAgICAgICAgIGNvbnN0IHdlaWdodCA9IGFicyA+PSBQQiA/IDI0IDogYWJzID49IEcgPyAxNiA6IGFicyA+PSBTID8gMTIgOiA3O1xuICAgICAgICAgICAgZ290ZUF0dGFja09uU2VudGUgKz0gKDQgLSBkRW5lbXkpICogd2VpZ2h0O1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgICBzY29yZSAtPSB2YWw7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gSGFuZCBwaWVjZXMgJiBkcm9wIHRocmVhdFxuICAgIGxldCBzZW50ZUhhbmRQb3dlciA9IDA7XG4gICAgbGV0IGdvdGVIYW5kUG93ZXIgPSAwO1xuICAgIGZvciAobGV0IHB0ID0gUDsgcHQgPD0gUjsgcHQrKykge1xuICAgICAgY29uc3Qgc2MgPSB0aGlzLmhhbmRzW3B0XTtcbiAgICAgIGlmIChzYyA+IDApIHtcbiAgICAgICAgc2NvcmUgKz0gc2MgKiBIQU5EX1ZBTFtwdF07XG4gICAgICAgIGlmIChwdCA+PSBTKSBzZW50ZUhhbmRQb3dlciArPSBzYyAqIChwdCA+PSBCID8gMjAgOiAxMik7XG4gICAgICB9XG4gICAgICBjb25zdCBnYyA9IHRoaXMuaGFuZHNbOCArIHB0XTtcbiAgICAgIGlmIChnYyA+IDApIHtcbiAgICAgICAgc2NvcmUgLT0gZ2MgKiBIQU5EX1ZBTFtwdF07XG4gICAgICAgIGlmIChwdCA+PSBTKSBnb3RlSGFuZFBvd2VyICs9IGdjICogKHB0ID49IEIgPyAyMCA6IDEyKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBzY29yZSArPSBzZW50ZUtpbmdEZWYgLSBnb3RlS2luZ0RlZjtcbiAgICBzY29yZSArPSBzZW50ZUF0dGFja09uR290ZSAtIGdvdGVBdHRhY2tPblNlbnRlO1xuICAgIC8vIEV4dHJhIHRocmVhdCB3aGVuIGF0dGFja2VyIGhvbGRzIGhhbmQgcGllY2VzIGFnYWluc3QgYW4gdW5kZXItZGVmZW5kZWQga2luZ1xuICAgIGlmIChnb3RlS2luZ0RlZiA8IDI0ICYmIHNlbnRlSGFuZFBvd2VyID4gMCkgc2NvcmUgKz0gTWF0aC5taW4oODAsIHNlbnRlSGFuZFBvd2VyKTtcbiAgICBpZiAoc2VudGVLaW5nRGVmIDwgMjQgJiYgZ290ZUhhbmRQb3dlciA+IDApIHNjb3JlIC09IE1hdGgubWluKDgwLCBnb3RlSGFuZFBvd2VyKTtcblxuICAgIC8vIFNsaWdodCB0ZW1wbyBib251cyBmb3Igc2lkZSB0byBtb3ZlXG4gICAgc2NvcmUgKz0gdGhpcy50dXJuICogMTI7XG5cbiAgICByZXR1cm4gdGhpcy50dXJuID09PSAxID8gc2NvcmUgOiAtc2NvcmU7XG4gIH1cblxuICBoYXNOb25QYXduTWF0ZXJpYWwoc2lkZTogbnVtYmVyKTogYm9vbGVhbiB7XG4gICAgY29uc3QgZ3JpZCA9IHRoaXMuZ3JpZDtcbiAgICBmb3IgKGxldCBzcSA9IDA7IHNxIDwgODE7IHNxKyspIHtcbiAgICAgIGNvbnN0IHAgPSBncmlkW3NxXTtcbiAgICAgIGlmIChwID09PSAwIHx8IChwID4gMCA/IDEgOiAtMSkgIT09IHNpZGUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgYWJzID0gcCA+IDAgPyBwIDogLXA7XG4gICAgICBpZiAoYWJzICE9PSBLICYmIGFicyAhPT0gUCkgcmV0dXJuIHRydWU7XG4gICAgfVxuICAgIGNvbnN0IG9mZiA9IHNpZGUgPT09IDEgPyAwIDogODtcbiAgICBmb3IgKGxldCBwdCA9IEw7IHB0IDw9IFI7IHB0KyspIHtcbiAgICAgIGlmICh0aGlzLmhhbmRzW29mZiArIHB0XSA+IDApIHJldHVybiB0cnVlO1xuICAgIH1cbiAgICByZXR1cm4gZmFsc2U7XG4gIH1cbn1cblxuZXhwb3J0IGludGVyZmFjZSBEZWVwU2VhcmNoT3B0aW9ucyB7XG4gIG1heERlcHRoPzogbnVtYmVyO1xuICBtYXhOb2Rlcz86IG51bWJlcjtcbiAgbWF4VGltZU1zPzogbnVtYmVyO1xuICBtYXhBZHZpY2VDb3VudD86IG51bWJlcjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBEZWVwU2VhcmNoUHJvZ3Jlc3Mge1xuICBkb25lOiBib29sZWFuO1xuICBkZXB0aDogbnVtYmVyO1xuICBub2RlczogbnVtYmVyO1xuICBiZXN0TW92ZTogTW92ZSB8IG51bGw7XG4gIGFkdmljZU1vdmVzOiBBZHZpY2VNb3ZlW107XG4gIGJlc3RTY29yZTogbnVtYmVyO1xuICBpc01hdGU6IGJvb2xlYW47XG59XG5cbmludGVyZmFjZSBSb290RW50cnkge1xuICBwYWNrZWQ6IG51bWJlcjtcbiAgbW92ZTogTW92ZTtcbiAgbm90YXRpb246IHN0cmluZztcbiAgc2NvcmU6IG51bWJlcjtcbn1cblxuZXhwb3J0IGNsYXNzIERlZXBTZWFyY2hTZXNzaW9uIHtcbiAgcHJpdmF0ZSBmYiA9IG5ldyBGYXN0Qm9hcmQoKTtcbiAgcHJpdmF0ZSByb290U3RhdGU6IEJvYXJkU3RhdGU7XG4gIHByaXZhdGUgcm9vdE1vdmVzOiBSb290RW50cnlbXSA9IFtdO1xuICBwcml2YXRlIG1heERlcHRoOiBudW1iZXI7XG4gIHByaXZhdGUgbWF4Tm9kZXM6IG51bWJlcjtcbiAgcHJpdmF0ZSBtYXhUaW1lTXM6IG51bWJlcjtcbiAgcHJpdmF0ZSBtYXhBZHZpY2VDb3VudDogbnVtYmVyO1xuXG4gIC8vIFRyYW5zcG9zaXRpb24gdGFibGVcbiAgcHJpdmF0ZSB0dEtleUhpID0gbmV3IEludDMyQXJyYXkoVFRfU0laRSk7XG4gIHByaXZhdGUgdHRLZXlMbyA9IG5ldyBJbnQzMkFycmF5KFRUX1NJWkUpO1xuICBwcml2YXRlIHR0RGVwdGggPSBuZXcgSW50OEFycmF5KFRUX1NJWkUpO1xuICBwcml2YXRlIHR0RmxhZyA9IG5ldyBVaW50OEFycmF5KFRUX1NJWkUpO1xuICBwcml2YXRlIHR0U2NvcmUgPSBuZXcgSW50MzJBcnJheShUVF9TSVpFKTtcbiAgcHJpdmF0ZSB0dE1vdmUgPSBuZXcgSW50MzJBcnJheShUVF9TSVpFKTtcblxuICAvLyBNb3ZlIGJ1ZmZlcnMgJiBvcmRlcmluZyBoZXVyaXN0aWNzXG4gIHByaXZhdGUgbW92ZUJ1ZiA9IG5ldyBJbnQzMkFycmF5KE1BWF9QTFkgKiA1MTIpO1xuICBwcml2YXRlIHNjb3JlQnVmID0gbmV3IEludDMyQXJyYXkoTUFYX1BMWSAqIDUxMik7XG4gIHByaXZhdGUga2lsbGVyMSA9IG5ldyBJbnQzMkFycmF5KE1BWF9QTFkpO1xuICBwcml2YXRlIGtpbGxlcjIgPSBuZXcgSW50MzJBcnJheShNQVhfUExZKTtcbiAgcHJpdmF0ZSBoaXN0b3J5ID0gbmV3IEludDMyQXJyYXkoMTYgKiA4MSk7XG5cbiAgLy8gSXRlcmF0aXZlIGRlZXBlbmluZyBzdGF0ZVxuICBwcml2YXRlIGN1cnJlbnREZXB0aCA9IDE7XG4gIHByaXZhdGUgcm9vdElkeCA9IDA7XG4gIHByaXZhdGUgcm9vdEFscGhhID0gLUluZmluaXR5O1xuICBwcml2YXRlIHJvb3RCZXN0U2NvcmUgPSAtSW5maW5pdHk7XG4gIHByaXZhdGUgY29tcGxldGVkRGVwdGggPSAwO1xuICBwcml2YXRlIHRvdGFsTm9kZXMgPSAwO1xuICBwcml2YXRlIHN0YXJ0V2FsbE1zID0gMDtcbiAgcHJpdmF0ZSBkb25lID0gZmFsc2U7XG4gIHByaXZhdGUgY2FuY2VsbGVkID0gZmFsc2U7XG5cbiAgLy8gUGVyLXNsaWNlIGxpbWl0c1xuICBwcml2YXRlIHNsaWNlRGVhZGxpbmUgPSAwO1xuICBwcml2YXRlIHNsaWNlTm9kZUxpbWl0ID0gMDtcbiAgcHJpdmF0ZSBzbGljZUFib3J0ZWQgPSBmYWxzZTtcblxuICAvLyBMYXRlc3QgY29tcGxldGVkL2Jlc3QgcmVzdWx0c1xuICBwcml2YXRlIGxhdGVzdEFkdmljZTogQWR2aWNlTW92ZVtdID0gW107XG4gIHByaXZhdGUgbGF0ZXN0QmVzdFNjb3JlID0gMDtcblxuICBjb25zdHJ1Y3RvcihzdGF0ZTogQm9hcmRTdGF0ZSwgc2lkZTogU2lkZSwgb3B0aW9uczogRGVlcFNlYXJjaE9wdGlvbnMgPSB7fSkge1xuICAgIHRoaXMucm9vdFN0YXRlID0gc3RhdGU7XG4gICAgdGhpcy5tYXhEZXB0aCA9IG9wdGlvbnMubWF4RGVwdGggPz8gNjtcbiAgICB0aGlzLm1heE5vZGVzID0gb3B0aW9ucy5tYXhOb2RlcyA/PyAyNDAwMDA7XG4gICAgdGhpcy5tYXhUaW1lTXMgPSBvcHRpb25zLm1heFRpbWVNcyA/PyAyODAwO1xuICAgIHRoaXMubWF4QWR2aWNlQ291bnQgPSBvcHRpb25zLm1heEFkdmljZUNvdW50ID8/IDM7XG5cbiAgICB0aGlzLmZiLmxvYWRGcm9tKHN0YXRlKTtcbiAgICB0aGlzLnN0YXJ0V2FsbE1zID0gcGVyZm9ybWFuY2Uubm93KCk7XG5cbiAgICBpZiAoc3RhdGUudHVybiAhPT0gc2lkZSkge1xuICAgICAgdGhpcy5kb25lID0gdHJ1ZTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBCdWlsZCBleGFjdCBsZWdhbCByb290IG1vdmVzIHVzaW5nIHJ1bGVzLnRzIHNvIGV2ZXJ5IHJldHVybmVkIE1vdmUgaXMgMTAwJSBydWxlcy12ZXJpZmllZFxuICAgIGNvbnN0IGxlZ2FsTW92ZXMgPSBnZXRBbGxMZWdhbE1vdmVzKHN0YXRlKTtcbiAgICBpZiAobGVnYWxNb3Zlcy5sZW5ndGggPT09IDApIHtcbiAgICAgIHRoaXMuZG9uZSA9IHRydWU7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgZm9yIChjb25zdCBtIG9mIGxlZ2FsTW92ZXMpIHtcbiAgICAgIGxldCBwYWNrZWQgPSAwO1xuICAgICAgaWYgKG0ua2luZCA9PT0gJ2Ryb3AnKSB7XG4gICAgICAgIHBhY2tlZCA9IGVuY29kZURyb3BNb3ZlKEJBU0VfVFlQRV9UT19DT0RFW20ucGllY2VUeXBlXSwgbS50b1IgKiA5ICsgbS50b0MpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY29uc3QgZnJvbVNxID0gbS5mcm9tUiAqIDkgKyBtLmZyb21DO1xuICAgICAgICBjb25zdCB0b1NxID0gbS50b1IgKiA5ICsgbS50b0M7XG4gICAgICAgIGNvbnN0IG1vdmVkQWJzID1cbiAgICAgICAgICBCQVNFX1RZUEVfVE9fQ09ERVttLnBpZWNlLnR5cGVdICsgKG0ucGllY2UucHJvbW90ZWQgPyA4IDogMCk7XG4gICAgICAgIGNvbnN0IGNhcEFicyA9IG0uY2FwdHVyZWRcbiAgICAgICAgICA/IEJBU0VfVFlQRV9UT19DT0RFW20uY2FwdHVyZWQudHlwZV0gKyAobS5jYXB0dXJlZC5wcm9tb3RlZCA/IDggOiAwKVxuICAgICAgICAgIDogMDtcbiAgICAgICAgcGFja2VkID0gZW5jb2RlQm9hcmRNb3ZlKGZyb21TcSwgdG9TcSwgbS5wcm9tb3RlID8gMSA6IDAsIGNhcEFicywgbW92ZWRBYnMpO1xuICAgICAgfVxuICAgICAgdGhpcy5yb290TW92ZXMucHVzaCh7XG4gICAgICAgIHBhY2tlZCxcbiAgICAgICAgbW92ZTogbSxcbiAgICAgICAgbm90YXRpb246IGZvcm1hdE1vdmVOb3RhdGlvbihtLCBzdGF0ZSksXG4gICAgICAgIHNjb3JlOiAtSW5maW5pdHksXG4gICAgICB9KTtcbiAgICB9XG5cbiAgICAvLyBJbml0aWFsIG9yZGVyaW5nIG9mIHJvb3QgbW92ZXMgKGNhcHR1cmVzLCBwcm9tb3Rpb25zLCBhdHRhY2tzIG5lYXIgZW5lbXkga2luZylcbiAgICBjb25zdCBlbmVteUtpbmdTcSA9IHNpZGUgPT09ICdzZW50ZScgPyB0aGlzLmZiLmdvdGVLaW5nIDogdGhpcy5mYi5zZW50ZUtpbmc7XG4gICAgY29uc3QgZWtSID0gZW5lbXlLaW5nU3EgPj0gMCA/IChlbmVteUtpbmdTcSAvIDkpIHwgMCA6IDA7XG4gICAgY29uc3QgZWtDID0gZW5lbXlLaW5nU3EgPj0gMCA/IGVuZW15S2luZ1NxICUgOSA6IDQ7XG4gICAgdGhpcy5yb290TW92ZXMuc29ydCgoYSwgYikgPT4ge1xuICAgICAgcmV0dXJuIHRoaXMuc2NvcmVNb3ZlUXVpY2soYi5wYWNrZWQsIGVrUiwgZWtDKSAtIHRoaXMuc2NvcmVNb3ZlUXVpY2soYS5wYWNrZWQsIGVrUiwgZWtDKTtcbiAgICB9KTtcblxuICAgIGlmICh0aGlzLnJvb3RNb3Zlcy5sZW5ndGggPT09IDEpIHtcbiAgICAgIHRoaXMubGF0ZXN0QmVzdFNjb3JlID0gMDtcbiAgICAgIHRoaXMubGF0ZXN0QWR2aWNlID0gW1xuICAgICAgICB7XG4gICAgICAgICAgbW92ZTogdGhpcy5yb290TW92ZXNbMF0ubW92ZSxcbiAgICAgICAgICBzY29yZTogMCxcbiAgICAgICAgICByYW5rOiAxLFxuICAgICAgICAgIG5vdGF0aW9uOiB0aGlzLnJvb3RNb3Zlc1swXS5ub3RhdGlvbixcbiAgICAgICAgICBpc01hdGU6IGZhbHNlLFxuICAgICAgICAgIHJlYXNvbjogZXhwbGFpblJlY29tbWVuZGVkTW92ZShzdGF0ZSwgdGhpcy5yb290TW92ZXNbMF0ubW92ZSwgMCwgZmFsc2UpLFxuICAgICAgICB9LFxuICAgICAgXTtcbiAgICAgIHRoaXMuY29tcGxldGVkRGVwdGggPSAxO1xuICAgICAgdGhpcy5kb25lID0gdHJ1ZTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgY2FuY2VsKCk6IHZvaWQge1xuICAgIHRoaXMuY2FuY2VsbGVkID0gdHJ1ZTtcbiAgICB0aGlzLmRvbmUgPSB0cnVlO1xuICB9XG5cbiAgcHVibGljIGlzRG9uZSgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5kb25lO1xuICB9XG5cbiAgcHJpdmF0ZSBzY29yZU1vdmVRdWljayhwYWNrZWQ6IG51bWJlciwgZWtSOiBudW1iZXIsIGVrQzogbnVtYmVyKTogbnVtYmVyIHtcbiAgICBsZXQgcyA9IDA7XG4gICAgY29uc3QgY2FwQWJzID0gKHBhY2tlZCA+PiAxNSkgJiAweDFmO1xuICAgIGNvbnN0IG1vdmVkQWJzID0gKHBhY2tlZCA+PiAyMCkgJiAweGY7XG4gICAgY29uc3QgcHJvbW90ZSA9IChwYWNrZWQgPj4gMTQpICYgMTtcbiAgICBjb25zdCB0b1NxID0gcGFja2VkICYgMHg3ZjtcbiAgICBpZiAoY2FwQWJzID4gMCkgcyArPSBQSUVDRV9WQUxbY2FwQWJzXSAqIDE2IC0gUElFQ0VfVkFMW21vdmVkQWJzXSArIDIwMDAwO1xuICAgIGlmIChwcm9tb3RlKSBzICs9IDgwMDA7XG4gICAgY29uc3QgZGlzdCA9IE1hdGguYWJzKCgodG9TcSAvIDkpIHwgMCkgLSBla1IpICsgTWF0aC5hYnMoKHRvU3EgJSA5KSAtIGVrQyk7XG4gICAgaWYgKGRpc3QgPD0gMikgcyArPSAoMyAtIGRpc3QpICogNjAwO1xuICAgIHJldHVybiBzO1xuICB9XG5cbiAgLyoqIEFkdmFuY2Ugc2VhcmNoIGJ5IG9uZSBjb29wZXJhdGl2ZSB0aW1lL25vZGUgc2xpY2UuICovXG4gIHB1YmxpYyBzdGVwQ2h1bmsodGltZUJ1ZGdldE1zID0gMTQsIG5vZGVCdWRnZXQgPSA3NTAwKTogRGVlcFNlYXJjaFByb2dyZXNzIHtcbiAgICBpZiAodGhpcy5kb25lIHx8IHRoaXMuY2FuY2VsbGVkKSB7XG4gICAgICByZXR1cm4gdGhpcy5idWlsZFByb2dyZXNzKCk7XG4gICAgfVxuXG4gICAgY29uc3Qgbm93ID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gICAgdGhpcy5zbGljZURlYWRsaW5lID0gbm93ICsgdGltZUJ1ZGdldE1zO1xuICAgIHRoaXMuc2xpY2VOb2RlTGltaXQgPSB0aGlzLnRvdGFsTm9kZXMgKyBub2RlQnVkZ2V0O1xuICAgIHRoaXMuc2xpY2VBYm9ydGVkID0gZmFsc2U7XG5cbiAgICB3aGlsZSAoIXRoaXMuZG9uZSAmJiAhdGhpcy5jYW5jZWxsZWQpIHtcbiAgICAgIGlmICh0aGlzLmN1cnJlbnREZXB0aCA+IHRoaXMubWF4RGVwdGgpIHtcbiAgICAgICAgdGhpcy5kb25lID0gdHJ1ZTtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG5cbiAgICAgIC8vIEluaXRpYWxpemUgbmV3IGRlcHRoIGl0ZXJhdGlvblxuICAgICAgaWYgKHRoaXMucm9vdElkeCA9PT0gMCkge1xuICAgICAgICB0aGlzLnJvb3RBbHBoYSA9IC1NQVRFX1NDT1JFICogMjtcbiAgICAgICAgdGhpcy5yb290QmVzdFNjb3JlID0gLU1BVEVfU0NPUkUgKiAyO1xuICAgICAgfVxuXG4gICAgICAvLyBTZWFyY2ggcmVtYWluaW5nIHJvb3QgbW92ZXMgYXQgY3VycmVudERlcHRoXG4gICAgICB3aGlsZSAodGhpcy5yb290SWR4IDwgdGhpcy5yb290TW92ZXMubGVuZ3RoKSB7XG4gICAgICAgIGNvbnN0IGVudHJ5ID0gdGhpcy5yb290TW92ZXNbdGhpcy5yb290SWR4XTtcbiAgICAgICAgdGhpcy5mYi5tYWtlTW92ZShlbnRyeS5wYWNrZWQpO1xuXG4gICAgICAgIGxldCB2YWw6IG51bWJlcjtcbiAgICAgICAgY29uc3QgZGVwdGhMZWZ0ID0gdGhpcy5jdXJyZW50RGVwdGggLSAxO1xuICAgICAgICBpZiAodGhpcy5yb290SWR4ID09PSAwIHx8IHRoaXMuY3VycmVudERlcHRoIDw9IDIpIHtcbiAgICAgICAgICB2YWwgPSAtdGhpcy5uZWdhbWF4KGRlcHRoTGVmdCwgLU1BVEVfU0NPUkUgKiAyLCAtdGhpcy5yb290QWxwaGEsIDEsIHRydWUpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIC8vIFByaW5jaXBhbCBWYXJpYXRpb24gU2VhcmNoIChudWxsIHdpbmRvdylcbiAgICAgICAgICB2YWwgPSAtdGhpcy5uZWdhbWF4KGRlcHRoTGVmdCwgLSh0aGlzLnJvb3RBbHBoYSArIDEpLCAtdGhpcy5yb290QWxwaGEsIDEsIHRydWUpO1xuICAgICAgICAgIGlmICghdGhpcy5zbGljZUFib3J0ZWQgJiYgdmFsID4gdGhpcy5yb290QWxwaGEpIHtcbiAgICAgICAgICAgIHZhbCA9IC10aGlzLm5lZ2FtYXgoZGVwdGhMZWZ0LCAtTUFURV9TQ09SRSAqIDIsIC10aGlzLnJvb3RBbHBoYSwgMSwgdHJ1ZSk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgdGhpcy5mYi51bm1ha2VNb3ZlKGVudHJ5LnBhY2tlZCk7XG5cbiAgICAgICAgaWYgKHRoaXMuc2xpY2VBYm9ydGVkKSB7XG4gICAgICAgICAgLy8gQ2hlY2sgaWYgb3ZlcmFsbCBidWRnZXQgZXhoYXVzdGVkXG4gICAgICAgICAgaWYgKFxuICAgICAgICAgICAgdGhpcy5jb21wbGV0ZWREZXB0aCA+PSAyICYmXG4gICAgICAgICAgICAodGhpcy50b3RhbE5vZGVzID49IHRoaXMubWF4Tm9kZXMgfHwgcGVyZm9ybWFuY2Uubm93KCkgLSB0aGlzLnN0YXJ0V2FsbE1zID49IHRoaXMubWF4VGltZU1zKVxuICAgICAgICAgICkge1xuICAgICAgICAgICAgdGhpcy5kb25lID0gdHJ1ZTtcbiAgICAgICAgICB9XG4gICAgICAgICAgcmV0dXJuIHRoaXMuYnVpbGRQcm9ncmVzcygpO1xuICAgICAgICB9XG5cbiAgICAgICAgZW50cnkuc2NvcmUgPSB2YWw7XG4gICAgICAgIGlmICh2YWwgPiB0aGlzLnJvb3RCZXN0U2NvcmUpIHtcbiAgICAgICAgICB0aGlzLnJvb3RCZXN0U2NvcmUgPSB2YWw7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKHZhbCA+IHRoaXMucm9vdEFscGhhKSB7XG4gICAgICAgICAgdGhpcy5yb290QWxwaGEgPSB2YWw7XG4gICAgICAgIH1cblxuICAgICAgICB0aGlzLnJvb3RJZHgrKztcblxuICAgICAgICAvLyBJbW1lZGlhdGUgZm9yY2VkIG1hdGUgZm91bmQgYXQgcm9vdCBcdTIwMTQgbm8gbmVlZCB0byBzZWFyY2ggZGVlcGVyIVxuICAgICAgICBpZiAodmFsID49IE1BVEVfVEhSRVNIT0xEICYmIHRoaXMucm9vdElkeCA+PSAxKSB7XG4gICAgICAgICAgLy8gRmluaXNoIHJlbWFpbmluZyBtb3ZlcyBhdCB0aGlzIGRlcHRoIG9ubHkgaWYgZGVwdGggPT09IDEgKHRvIGZpbmQgbWF0ZS1pbi0xKSwgZWxzZSBzdG9wXG4gICAgICAgICAgaWYgKHRoaXMuY3VycmVudERlcHRoID49IDIpIHtcbiAgICAgICAgICAgIHRoaXMuY29tcGxldGVkRGVwdGggPSB0aGlzLmN1cnJlbnREZXB0aDtcbiAgICAgICAgICAgIHRoaXMuZmluYWxpemVEZXB0aFJlc3VsdHModGhpcy5yb290SWR4KTtcbiAgICAgICAgICAgIHRoaXMuZG9uZSA9IHRydWU7XG4gICAgICAgICAgICByZXR1cm4gdGhpcy5idWlsZFByb2dyZXNzKCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG5cbiAgICAgICAgLy8gWWllbGQgYmFjayB0byBVSSBpZiBzbGljZSBidWRnZXQgcmVhY2hlZFxuICAgICAgICBpZiAodGhpcy50b3RhbE5vZGVzID49IHRoaXMuc2xpY2VOb2RlTGltaXQgfHwgcGVyZm9ybWFuY2Uubm93KCkgPj0gdGhpcy5zbGljZURlYWRsaW5lKSB7XG4gICAgICAgICAgLy8gVXBkYXRlIHBhcnRpYWwgYWR2aWNlIGlmIGRlcHRoID49IDIgYW5kIHdlIGZvdW5kIGEgYmV0dGVyIG1vdmVcbiAgICAgICAgICBpZiAodGhpcy5jb21wbGV0ZWREZXB0aCA+PSAyICYmIHRoaXMudG90YWxOb2RlcyA+PSB0aGlzLm1heE5vZGVzKSB7XG4gICAgICAgICAgICB0aGlzLmRvbmUgPSB0cnVlO1xuICAgICAgICAgIH1cbiAgICAgICAgICByZXR1cm4gdGhpcy5idWlsZFByb2dyZXNzKCk7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgLy8gRmluaXNoZWQgYWxsIHJvb3QgbW92ZXMgZm9yIGBjdXJyZW50RGVwdGhgIVxuICAgICAgdGhpcy5jb21wbGV0ZWREZXB0aCA9IHRoaXMuY3VycmVudERlcHRoO1xuICAgICAgdGhpcy5maW5hbGl6ZURlcHRoUmVzdWx0cyh0aGlzLnJvb3RNb3Zlcy5sZW5ndGgpO1xuXG4gICAgICAvLyBTdG9wIGVhcmx5IGlmIGZvcmNlZCBtYXRlIGZvdW5kIG9yIG92ZXJhbGwgYnVkZ2V0IHJlYWNoZWRcbiAgICAgIGlmIChcbiAgICAgICAgTWF0aC5hYnModGhpcy5sYXRlc3RCZXN0U2NvcmUpID49IE1BVEVfVEhSRVNIT0xEIHx8XG4gICAgICAgIHRoaXMuY3VycmVudERlcHRoID49IHRoaXMubWF4RGVwdGggfHxcbiAgICAgICAgdGhpcy50b3RhbE5vZGVzID49IHRoaXMubWF4Tm9kZXMgfHxcbiAgICAgICAgcGVyZm9ybWFuY2Uubm93KCkgLSB0aGlzLnN0YXJ0V2FsbE1zID49IHRoaXMubWF4VGltZU1zXG4gICAgICApIHtcbiAgICAgICAgdGhpcy5kb25lID0gdHJ1ZTtcbiAgICAgICAgYnJlYWs7XG4gICAgICB9XG5cbiAgICAgIC8vIEFkdmFuY2UgdG8gbmV4dCBkZXB0aFxuICAgICAgdGhpcy5jdXJyZW50RGVwdGgrKztcbiAgICAgIHRoaXMucm9vdElkeCA9IDA7XG5cbiAgICAgIC8vIFlpZWxkIGJldHdlZW4gZGVwdGhzIGlmIHNsaWNlIHRpbWUgdXNlZFxuICAgICAgaWYgKHRoaXMudG90YWxOb2RlcyA+PSB0aGlzLnNsaWNlTm9kZUxpbWl0IHx8IHBlcmZvcm1hbmNlLm5vdygpID49IHRoaXMuc2xpY2VEZWFkbGluZSkge1xuICAgICAgICBicmVhaztcbiAgICAgIH1cbiAgICB9XG5cbiAgICByZXR1cm4gdGhpcy5idWlsZFByb2dyZXNzKCk7XG4gIH1cblxuICBwcml2YXRlIGZpbmFsaXplRGVwdGhSZXN1bHRzKGV2YWx1YXRlZENvdW50OiBudW1iZXIpOiB2b2lkIHtcbiAgICAvLyBTb3J0IGV2YWx1YXRlZCByb290IG1vdmVzIGRlc2NlbmRpbmcgYnkgc2NvcmUgc28gbmV4dCBkZXB0aCBzZWFyY2hlcyBiZXN0IG1vdmUgZmlyc3RcbiAgICBjb25zdCBzbGljZSA9IHRoaXMucm9vdE1vdmVzLnNsaWNlKDAsIGV2YWx1YXRlZENvdW50KTtcbiAgICBzbGljZS5zb3J0KChhLCBiKSA9PiBiLnNjb3JlIC0gYS5zY29yZSk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzbGljZS5sZW5ndGg7IGkrKykge1xuICAgICAgdGhpcy5yb290TW92ZXNbaV0gPSBzbGljZVtpXTtcbiAgICB9XG5cbiAgICBjb25zdCBiZXN0ID0gdGhpcy5yb290TW92ZXNbMF07XG4gICAgaWYgKCFiZXN0KSByZXR1cm47XG4gICAgdGhpcy5sYXRlc3RCZXN0U2NvcmUgPSBiZXN0LnNjb3JlO1xuXG4gICAgY29uc3QgY2hvc2VuOiBBZHZpY2VNb3ZlW10gPSBbXTtcbiAgICBjb25zdCB1c2VkVGFyZ2V0cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICAgIGNvbnN0IGJlc3RTY29yZSA9IGJlc3Quc2NvcmU7XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGV2YWx1YXRlZENvdW50ICYmIGNob3Nlbi5sZW5ndGggPCB0aGlzLm1heEFkdmljZUNvdW50OyBpKyspIHtcbiAgICAgIGNvbnN0IHIgPSB0aGlzLnJvb3RNb3Zlc1tpXTtcbiAgICAgIGlmIChjaG9zZW4ubGVuZ3RoID4gMCAmJiBiZXN0U2NvcmUgLSByLnNjb3JlID4gOTUpIGJyZWFrO1xuICAgICAgY29uc3Qga2V5ID0gYCR7ci5tb3ZlLnRvUn0sJHtyLm1vdmUudG9DfWA7XG4gICAgICBpZiAodXNlZFRhcmdldHMuaGFzKGtleSkpIGNvbnRpbnVlO1xuICAgICAgdXNlZFRhcmdldHMuYWRkKGtleSk7XG4gICAgICBjb25zdCBpc01hdGUgPSByLnNjb3JlID49IE1BVEVfVEhSRVNIT0xEO1xuICAgICAgY2hvc2VuLnB1c2goe1xuICAgICAgICBtb3ZlOiByLm1vdmUsXG4gICAgICAgIHNjb3JlOiByLnNjb3JlLFxuICAgICAgICByYW5rOiBjaG9zZW4ubGVuZ3RoICsgMSxcbiAgICAgICAgbm90YXRpb246IHIubm90YXRpb24sXG4gICAgICAgIGlzTWF0ZSxcbiAgICAgICAgcmVhc29uOiBleHBsYWluUmVjb21tZW5kZWRNb3ZlKHRoaXMucm9vdFN0YXRlLCByLm1vdmUsIHIuc2NvcmUsIGlzTWF0ZSksXG4gICAgICB9KTtcbiAgICB9XG5cbiAgICB0aGlzLmxhdGVzdEFkdmljZSA9IGNob3NlbjtcbiAgfVxuXG4gIHByaXZhdGUgYnVpbGRQcm9ncmVzcygpOiBEZWVwU2VhcmNoUHJvZ3Jlc3Mge1xuICAgIHJldHVybiB7XG4gICAgICBkb25lOiB0aGlzLmRvbmUsXG4gICAgICBkZXB0aDogdGhpcy5jb21wbGV0ZWREZXB0aCxcbiAgICAgIG5vZGVzOiB0aGlzLnRvdGFsTm9kZXMsXG4gICAgICBiZXN0TW92ZTogdGhpcy5sYXRlc3RBZHZpY2VbMF0/Lm1vdmUgPz8gdGhpcy5yb290TW92ZXNbMF0/Lm1vdmUgPz8gbnVsbCxcbiAgICAgIGFkdmljZU1vdmVzOiB0aGlzLmxhdGVzdEFkdmljZSxcbiAgICAgIGJlc3RTY29yZTogdGhpcy5sYXRlc3RCZXN0U2NvcmUsXG4gICAgICBpc01hdGU6IHRoaXMubGF0ZXN0QmVzdFNjb3JlID49IE1BVEVfVEhSRVNIT0xELFxuICAgIH07XG4gIH1cblxuICBwcml2YXRlIGNoZWNrQWJvcnQoKTogYm9vbGVhbiB7XG4gICAgaWYgKCh0aGlzLnRvdGFsTm9kZXMgJiAyNTUpID09PSAwKSB7XG4gICAgICBpZiAoXG4gICAgICAgIHRoaXMuY2FuY2VsbGVkIHx8XG4gICAgICAgIHRoaXMudG90YWxOb2RlcyA+PSB0aGlzLnNsaWNlTm9kZUxpbWl0IHx8XG4gICAgICAgIHBlcmZvcm1hbmNlLm5vdygpID49IHRoaXMuc2xpY2VEZWFkbGluZVxuICAgICAgKSB7XG4gICAgICAgIHRoaXMuc2xpY2VBYm9ydGVkID0gdHJ1ZTtcbiAgICAgICAgcmV0dXJuIHRydWU7XG4gICAgICB9XG4gICAgfVxuICAgIHJldHVybiB0aGlzLnNsaWNlQWJvcnRlZDtcbiAgfVxuXG4gIHByaXZhdGUgbmVnYW1heChcbiAgICBkZXB0aDogbnVtYmVyLFxuICAgIGFscGhhOiBudW1iZXIsXG4gICAgYmV0YTogbnVtYmVyLFxuICAgIHBseTogbnVtYmVyLFxuICAgIGFsbG93TnVsbDogYm9vbGVhbixcbiAgKTogbnVtYmVyIHtcbiAgICB0aGlzLnRvdGFsTm9kZXMrKztcbiAgICBpZiAodGhpcy5jaGVja0Fib3J0KCkpIHJldHVybiAwO1xuXG4gICAgaWYgKHBseSA+PSBNQVhfUExZIC0gMSkge1xuICAgICAgcmV0dXJuIHRoaXMuZmIuZXZhbHVhdGUoKTtcbiAgICB9XG5cbiAgICBjb25zdCBzaWRlID0gdGhpcy5mYi50dXJuO1xuICAgIGNvbnN0IGluQ2hlY2sgPSB0aGlzLmZiLmlzSW5DaGVjayhzaWRlKTtcblxuICAgIC8vIENoZWNrIGV4dGVuc2lvbjogbmV2ZXIgZW50ZXIgcXVpZXNjZW5jZSB3aGlsZSBpbiBjaGVja1xuICAgIGlmIChpbkNoZWNrICYmIHBseSA8IE1BWF9QTFkgLSA4KSB7XG4gICAgICBkZXB0aCsrO1xuICAgIH1cblxuICAgIGlmIChkZXB0aCA8PSAwKSB7XG4gICAgICByZXR1cm4gdGhpcy5xdWllc2NlbmNlKGFscGhhLCBiZXRhLCBwbHksIDQpO1xuICAgIH1cblxuICAgIC8vIFRyYW5zcG9zaXRpb24gVGFibGUgbG9va3VwXG4gICAgY29uc3QgdHRJZHggPSB0aGlzLmZiLmhhc2hMbyAmIFRUX01BU0s7XG4gICAgbGV0IHR0QmVzdE1vdmUgPSAwO1xuICAgIGlmIChcbiAgICAgIHRoaXMudHRGbGFnW3R0SWR4XSAhPT0gMCAmJlxuICAgICAgdGhpcy50dEtleUhpW3R0SWR4XSA9PT0gdGhpcy5mYi5oYXNoSGkgJiZcbiAgICAgIHRoaXMudHRLZXlMb1t0dElkeF0gPT09IHRoaXMuZmIuaGFzaExvXG4gICAgKSB7XG4gICAgICB0dEJlc3RNb3ZlID0gdGhpcy50dE1vdmVbdHRJZHhdO1xuICAgICAgaWYgKHRoaXMudHREZXB0aFt0dElkeF0gPj0gZGVwdGgpIHtcbiAgICAgICAgbGV0IHR0U2NvcmUgPSB0aGlzLnR0U2NvcmVbdHRJZHhdO1xuICAgICAgICBpZiAodHRTY29yZSA+IE1BVEVfVEhSRVNIT0xEKSB0dFNjb3JlIC09IHBseTtcbiAgICAgICAgZWxzZSBpZiAodHRTY29yZSA8IC1NQVRFX1RIUkVTSE9MRCkgdHRTY29yZSArPSBwbHk7XG5cbiAgICAgICAgY29uc3QgZmxhZyA9IHRoaXMudHRGbGFnW3R0SWR4XTtcbiAgICAgICAgaWYgKGZsYWcgPT09IFRUX0VYQUNUKSByZXR1cm4gdHRTY29yZTtcbiAgICAgICAgaWYgKGZsYWcgPT09IFRUX0JFVEEgJiYgdHRTY29yZSA+PSBiZXRhKSByZXR1cm4gdHRTY29yZTtcbiAgICAgICAgaWYgKGZsYWcgPT09IFRUX0FMUEhBICYmIHR0U2NvcmUgPD0gYWxwaGEpIHJldHVybiB0dFNjb3JlO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIE51bGwtTW92ZSBQcnVuaW5nIChza2lwIGluIGNoZWNrLCBsb3cgZGVwdGgsIG9yIGxvdyBtYXRlcmlhbClcbiAgICBpZiAoXG4gICAgICBhbGxvd051bGwgJiZcbiAgICAgICFpbkNoZWNrICYmXG4gICAgICBkZXB0aCA+PSAzICYmXG4gICAgICBiZXRhIDwgTUFURV9USFJFU0hPTEQgJiZcbiAgICAgIHRoaXMuZmIuaGFzTm9uUGF3bk1hdGVyaWFsKHNpZGUpXG4gICAgKSB7XG4gICAgICB0aGlzLmZiLm1ha2VOdWxsTW92ZSgpO1xuICAgICAgY29uc3QgbnVsbFNjb3JlID0gLXRoaXMubmVnYW1heChkZXB0aCAtIDEgLSAyLCAtYmV0YSwgLWJldGEgKyAxLCBwbHkgKyAxLCBmYWxzZSk7XG4gICAgICB0aGlzLmZiLm1ha2VOdWxsTW92ZSgpO1xuICAgICAgaWYgKHRoaXMuc2xpY2VBYm9ydGVkKSByZXR1cm4gMDtcbiAgICAgIGlmIChudWxsU2NvcmUgPj0gYmV0YSAmJiBudWxsU2NvcmUgPCBNQVRFX1RIUkVTSE9MRCkge1xuICAgICAgICByZXR1cm4gYmV0YTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBjb25zdCBidWZTdGFydCA9IHBseSAqIDUxMjtcbiAgICBjb25zdCBidWZFbmQgPSB0aGlzLmZiLmdlbmVyYXRlUHNldWRvTW92ZXModGhpcy5tb3ZlQnVmLCBidWZTdGFydCwgZmFsc2UpO1xuICAgIGNvbnN0IGNvdW50ID0gYnVmRW5kIC0gYnVmU3RhcnQ7XG5cbiAgICAvLyBTY29yZSBtb3ZlcyBmb3IgaW5jcmVtZW50YWwgc2VsZWN0aW9uIHNvcnRcbiAgICBjb25zdCBrMSA9IHRoaXMua2lsbGVyMVtwbHldO1xuICAgIGNvbnN0IGsyID0gdGhpcy5raWxsZXIyW3BseV07XG4gICAgY29uc3QgZW5lbXlLaW5nU3EgPSBzaWRlID09PSAxID8gdGhpcy5mYi5nb3RlS2luZyA6IHRoaXMuZmIuc2VudGVLaW5nO1xuICAgIGNvbnN0IGVrUiA9IGVuZW15S2luZ1NxID49IDAgPyAoZW5lbXlLaW5nU3EgLyA5KSB8IDAgOiAwO1xuICAgIGNvbnN0IGVrQyA9IGVuZW15S2luZ1NxID49IDAgPyBlbmVteUtpbmdTcSAlIDkgOiA0O1xuXG4gICAgZm9yIChsZXQgaSA9IGJ1ZlN0YXJ0OyBpIDwgYnVmRW5kOyBpKyspIHtcbiAgICAgIGNvbnN0IG0gPSB0aGlzLm1vdmVCdWZbaV07XG4gICAgICBsZXQgcyA9IDA7XG4gICAgICBpZiAobSA9PT0gdHRCZXN0TW92ZSkge1xuICAgICAgICBzID0gMTAwMDAwMDtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGNvbnN0IGNhcEFicyA9IChtID4+IDE1KSAmIDB4MWY7XG4gICAgICAgIGNvbnN0IG1vdmVkQWJzID0gKG0gPj4gMjApICYgMHhmO1xuICAgICAgICBjb25zdCBwcm9tb3RlID0gKG0gPj4gMTQpICYgMTtcbiAgICAgICAgaWYgKGNhcEFicyA+IDApIHtcbiAgICAgICAgICBzID0gMTAwMDAwICsgUElFQ0VfVkFMW2NhcEFic10gKiAxNiAtIFBJRUNFX1ZBTFttb3ZlZEFic107XG4gICAgICAgIH1cbiAgICAgICAgaWYgKHByb21vdGUpIHMgKz0gMzAwMDA7XG4gICAgICAgIGlmIChzID09PSAwKSB7XG4gICAgICAgICAgaWYgKG0gPT09IGsxKSBzID0gMjUwMDA7XG4gICAgICAgICAgZWxzZSBpZiAobSA9PT0gazIpIHMgPSAyNDAwMDtcbiAgICAgICAgICBlbHNlIHtcbiAgICAgICAgICAgIGNvbnN0IHRvU3EgPSBtICYgMHg3ZjtcbiAgICAgICAgICAgIHMgPSB0aGlzLmhpc3RvcnlbbW92ZWRBYnMgKiA4MSArIHRvU3FdO1xuICAgICAgICAgICAgY29uc3QgZGlzdCA9IE1hdGguYWJzKCgodG9TcSAvIDkpIHwgMCkgLSBla1IpICsgTWF0aC5hYnMoKHRvU3EgJSA5KSAtIGVrQyk7XG4gICAgICAgICAgICBpZiAoZGlzdCA8PSAyKSBzICs9ICgzIC0gZGlzdCkgKiAyMDA7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgICB0aGlzLnNjb3JlQnVmW2ldID0gcztcbiAgICB9XG5cbiAgICBjb25zdCBvcmlnQWxwaGEgPSBhbHBoYTtcbiAgICBsZXQgYmVzdFNjb3JlID0gLU1BVEVfU0NPUkUgKiAyO1xuICAgIGxldCBiZXN0TW92ZSA9IDA7XG4gICAgbGV0IGxlZ2FsQ291bnQgPSAwO1xuXG4gICAgZm9yIChsZXQgaSA9IGJ1ZlN0YXJ0OyBpIDwgYnVmRW5kOyBpKyspIHtcbiAgICAgIC8vIFBpY2sgaGlnaGVzdC1zY29yZWQgbW92ZSByZW1haW5pbmdcbiAgICAgIGxldCBiZXN0SiA9IGk7XG4gICAgICBsZXQgYmVzdFMgPSB0aGlzLnNjb3JlQnVmW2ldO1xuICAgICAgZm9yIChsZXQgaiA9IGkgKyAxOyBqIDwgYnVmRW5kOyBqKyspIHtcbiAgICAgICAgaWYgKHRoaXMuc2NvcmVCdWZbal0gPiBiZXN0Uykge1xuICAgICAgICAgIGJlc3RTID0gdGhpcy5zY29yZUJ1ZltqXTtcbiAgICAgICAgICBiZXN0SiA9IGo7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICAgIGlmIChiZXN0SiAhPT0gaSkge1xuICAgICAgICBjb25zdCB0bXBNID0gdGhpcy5tb3ZlQnVmW2ldO1xuICAgICAgICB0aGlzLm1vdmVCdWZbaV0gPSB0aGlzLm1vdmVCdWZbYmVzdEpdO1xuICAgICAgICB0aGlzLm1vdmVCdWZbYmVzdEpdID0gdG1wTTtcbiAgICAgICAgdGhpcy5zY29yZUJ1ZltiZXN0Sl0gPSB0aGlzLnNjb3JlQnVmW2ldO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBtb3ZlID0gdGhpcy5tb3ZlQnVmW2ldO1xuICAgICAgdGhpcy5mYi5tYWtlTW92ZShtb3ZlKTtcblxuICAgICAgLy8gTGVnYWxpdHkgY2hlY2s6IGRpZCB3ZSBsZWF2ZSBvdXIgb3duIGtpbmcgaW4gY2hlY2s/XG4gICAgICBpZiAodGhpcy5mYi5pc0luQ2hlY2soc2lkZSkpIHtcbiAgICAgICAgdGhpcy5mYi51bm1ha2VNb3ZlKG1vdmUpO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgLy8gVWNoaWZ1enVtZSBjaGVjazogcGF3biBkcm9wIGRpcmVjdGx5IGluIGZyb250IG9mIGVuZW15IGtpbmcgY2F1c2luZyBtYXRlXG4gICAgICBjb25zdCBmcm9tUmF3ID0gKG1vdmUgPj4gNykgJiAweDdmO1xuICAgICAgaWYgKGZyb21SYXcgPT09IERST1BfQkFTRSArIFApIHtcbiAgICAgICAgY29uc3QgdG9TcSA9IG1vdmUgJiAweDdmO1xuICAgICAgICBjb25zdCBleHBlY3RlZFNxID0gZW5lbXlLaW5nU3EgKyAoc2lkZSA9PT0gMSA/IDkgOiAtOSk7XG4gICAgICAgIGlmICh0b1NxID09PSBleHBlY3RlZFNxICYmIHRoaXMuZmIuaXNJbkNoZWNrKC1zaWRlKSkge1xuICAgICAgICAgIGlmICghdGhpcy5mYi5oYXNBbnlMZWdhbE1vdmUodGhpcy5tb3ZlQnVmLCAocGx5ICsgMSkgKiA1MTIpKSB7XG4gICAgICAgICAgICB0aGlzLmZiLnVubWFrZU1vdmUobW92ZSk7XG4gICAgICAgICAgICBjb250aW51ZTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgbGVnYWxDb3VudCsrO1xuXG4gICAgICBjb25zdCBpc1F1aWV0ID0gKChtb3ZlID4+IDE1KSAmIDB4MWYpID09PSAwICYmICgobW92ZSA+PiAxNCkgJiAxKSA9PT0gMDtcbiAgICAgIGxldCBzY29yZTogbnVtYmVyO1xuXG4gICAgICBpZiAobGVnYWxDb3VudCA9PT0gMSkge1xuICAgICAgICBzY29yZSA9IC10aGlzLm5lZ2FtYXgoZGVwdGggLSAxLCAtYmV0YSwgLWFscGhhLCBwbHkgKyAxLCB0cnVlKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIC8vIExhdGUgTW92ZSBSZWR1Y3Rpb25zIChMTVIpIGZvciBsYXRlIHF1aWV0IG1vdmVzXG4gICAgICAgIGxldCByZWR1Y3Rpb24gPSAwO1xuICAgICAgICBpZiAoZGVwdGggPj0gMyAmJiBsZWdhbENvdW50ID49IDUgJiYgaXNRdWlldCAmJiAhaW5DaGVjaykge1xuICAgICAgICAgIHJlZHVjdGlvbiA9IGxlZ2FsQ291bnQgPj0gMTQgJiYgZGVwdGggPj0gNCA/IDIgOiAxO1xuICAgICAgICB9XG4gICAgICAgIHNjb3JlID0gLXRoaXMubmVnYW1heChkZXB0aCAtIDEgLSByZWR1Y3Rpb24sIC0oYWxwaGEgKyAxKSwgLWFscGhhLCBwbHkgKyAxLCB0cnVlKTtcbiAgICAgICAgaWYgKCF0aGlzLnNsaWNlQWJvcnRlZCAmJiBzY29yZSA+IGFscGhhICYmIHJlZHVjdGlvbiA+IDApIHtcbiAgICAgICAgICBzY29yZSA9IC10aGlzLm5lZ2FtYXgoZGVwdGggLSAxLCAtKGFscGhhICsgMSksIC1hbHBoYSwgcGx5ICsgMSwgdHJ1ZSk7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKCF0aGlzLnNsaWNlQWJvcnRlZCAmJiBzY29yZSA+IGFscGhhICYmIHNjb3JlIDwgYmV0YSkge1xuICAgICAgICAgIHNjb3JlID0gLXRoaXMubmVnYW1heChkZXB0aCAtIDEsIC1iZXRhLCAtYWxwaGEsIHBseSArIDEsIHRydWUpO1xuICAgICAgICB9XG4gICAgICB9XG5cbiAgICAgIHRoaXMuZmIudW5tYWtlTW92ZShtb3ZlKTtcbiAgICAgIGlmICh0aGlzLnNsaWNlQWJvcnRlZCkgcmV0dXJuIDA7XG5cbiAgICAgIGlmIChzY29yZSA+IGJlc3RTY29yZSkge1xuICAgICAgICBiZXN0U2NvcmUgPSBzY29yZTtcbiAgICAgICAgYmVzdE1vdmUgPSBtb3ZlO1xuICAgICAgfVxuICAgICAgaWYgKHNjb3JlID4gYWxwaGEpIHtcbiAgICAgICAgYWxwaGEgPSBzY29yZTtcbiAgICAgICAgaWYgKGFscGhhID49IGJldGEpIHtcbiAgICAgICAgICBpZiAoaXNRdWlldCkge1xuICAgICAgICAgICAgaWYgKHRoaXMua2lsbGVyMVtwbHldICE9PSBtb3ZlKSB7XG4gICAgICAgICAgICAgIHRoaXMua2lsbGVyMltwbHldID0gdGhpcy5raWxsZXIxW3BseV07XG4gICAgICAgICAgICAgIHRoaXMua2lsbGVyMVtwbHldID0gbW92ZTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGNvbnN0IG1vdmVkQWJzID0gKG1vdmUgPj4gMjApICYgMHhmO1xuICAgICAgICAgICAgY29uc3QgdG9TcSA9IG1vdmUgJiAweDdmO1xuICAgICAgICAgICAgY29uc3QgaElkeCA9IG1vdmVkQWJzICogODEgKyB0b1NxO1xuICAgICAgICAgICAgdGhpcy5oaXN0b3J5W2hJZHhdID0gTWF0aC5taW4oMjAwMDAsIHRoaXMuaGlzdG9yeVtoSWR4XSArIGRlcHRoICogZGVwdGgpO1xuICAgICAgICAgIH1cbiAgICAgICAgICBicmVhaztcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIGlmIChsZWdhbENvdW50ID09PSAwKSB7XG4gICAgICAvLyBDaGVja21hdGVkIChwcmVmZXIgZmFzdGVyIG1hdGVzKVxuICAgICAgcmV0dXJuIC1NQVRFX1NDT1JFICsgcGx5O1xuICAgIH1cblxuICAgIC8vIFN0b3JlIGluIFRyYW5zcG9zaXRpb24gVGFibGVcbiAgICBsZXQgc3RvcmVTY29yZSA9IGJlc3RTY29yZTtcbiAgICBpZiAoc3RvcmVTY29yZSA+IE1BVEVfVEhSRVNIT0xEKSBzdG9yZVNjb3JlICs9IHBseTtcbiAgICBlbHNlIGlmIChzdG9yZVNjb3JlIDwgLU1BVEVfVEhSRVNIT0xEKSBzdG9yZVNjb3JlIC09IHBseTtcblxuICAgIHRoaXMudHRLZXlIaVt0dElkeF0gPSB0aGlzLmZiLmhhc2hIaTtcbiAgICB0aGlzLnR0S2V5TG9bdHRJZHhdID0gdGhpcy5mYi5oYXNoTG87XG4gICAgdGhpcy50dERlcHRoW3R0SWR4XSA9IGRlcHRoO1xuICAgIHRoaXMudHRTY29yZVt0dElkeF0gPSBzdG9yZVNjb3JlO1xuICAgIHRoaXMudHRNb3ZlW3R0SWR4XSA9IGJlc3RNb3ZlO1xuICAgIHRoaXMudHRGbGFnW3R0SWR4XSA9XG4gICAgICBiZXN0U2NvcmUgPD0gb3JpZ0FscGhhID8gVFRfQUxQSEEgOiBiZXN0U2NvcmUgPj0gYmV0YSA/IFRUX0JFVEEgOiBUVF9FWEFDVDtcblxuICAgIHJldHVybiBiZXN0U2NvcmU7XG4gIH1cblxuICBwcml2YXRlIHF1aWVzY2VuY2UoYWxwaGE6IG51bWJlciwgYmV0YTogbnVtYmVyLCBwbHk6IG51bWJlciwgcURlcHRoOiBudW1iZXIpOiBudW1iZXIge1xuICAgIHRoaXMudG90YWxOb2RlcysrO1xuICAgIGlmICh0aGlzLmNoZWNrQWJvcnQoKSkgcmV0dXJuIDA7XG5cbiAgICBjb25zdCBzdGFuZFBhdCA9IHRoaXMuZmIuZXZhbHVhdGUoKTtcbiAgICBpZiAoc3RhbmRQYXQgPj0gYmV0YSkgcmV0dXJuIGJldGE7XG4gICAgaWYgKHN0YW5kUGF0ID4gYWxwaGEpIGFscGhhID0gc3RhbmRQYXQ7XG5cbiAgICBpZiAocURlcHRoIDw9IDAgfHwgcGx5ID49IE1BWF9QTFkgLSAxKSByZXR1cm4gYWxwaGE7XG5cbiAgICBjb25zdCBzaWRlID0gdGhpcy5mYi50dXJuO1xuICAgIGNvbnN0IGJ1ZlN0YXJ0ID0gcGx5ICogNTEyO1xuICAgIGNvbnN0IGJ1ZkVuZCA9IHRoaXMuZmIuZ2VuZXJhdGVQc2V1ZG9Nb3Zlcyh0aGlzLm1vdmVCdWYsIGJ1ZlN0YXJ0LCB0cnVlKTtcblxuICAgIGZvciAobGV0IGkgPSBidWZTdGFydDsgaSA8IGJ1ZkVuZDsgaSsrKSB7XG4gICAgICBjb25zdCBtID0gdGhpcy5tb3ZlQnVmW2ldO1xuICAgICAgY29uc3QgY2FwQWJzID0gKG0gPj4gMTUpICYgMHgxZjtcbiAgICAgIGNvbnN0IG1vdmVkQWJzID0gKG0gPj4gMjApICYgMHhmO1xuICAgICAgY29uc3QgcHJvbW90ZSA9IChtID4+IDE0KSAmIDE7XG4gICAgICB0aGlzLnNjb3JlQnVmW2ldID0gUElFQ0VfVkFMW2NhcEFic10gKiAxNiAtIFBJRUNFX1ZBTFttb3ZlZEFic10gKyAocHJvbW90ZSA/IDUwMDAgOiAwKTtcbiAgICB9XG5cbiAgICBmb3IgKGxldCBpID0gYnVmU3RhcnQ7IGkgPCBidWZFbmQ7IGkrKykge1xuICAgICAgbGV0IGJlc3RKID0gaTtcbiAgICAgIGxldCBiZXN0UyA9IHRoaXMuc2NvcmVCdWZbaV07XG4gICAgICBmb3IgKGxldCBqID0gaSArIDE7IGogPCBidWZFbmQ7IGorKykge1xuICAgICAgICBpZiAodGhpcy5zY29yZUJ1ZltqXSA+IGJlc3RTKSB7XG4gICAgICAgICAgYmVzdFMgPSB0aGlzLnNjb3JlQnVmW2pdO1xuICAgICAgICAgIGJlc3RKID0gajtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgaWYgKGJlc3RKICE9PSBpKSB7XG4gICAgICAgIGNvbnN0IHRtcE0gPSB0aGlzLm1vdmVCdWZbaV07XG4gICAgICAgIHRoaXMubW92ZUJ1ZltpXSA9IHRoaXMubW92ZUJ1ZltiZXN0Sl07XG4gICAgICAgIHRoaXMubW92ZUJ1ZltiZXN0Sl0gPSB0bXBNO1xuICAgICAgICB0aGlzLnNjb3JlQnVmW2Jlc3RKXSA9IHRoaXMuc2NvcmVCdWZbaV07XG4gICAgICB9XG5cbiAgICAgIGNvbnN0IG1vdmUgPSB0aGlzLm1vdmVCdWZbaV07XG4gICAgICAvLyBEZWx0YSBwcnVuaW5nOiBza2lwIGhvcGVsZXNzIGNhcHR1cmVzIGZhciBiZWxvdyBhbHBoYVxuICAgICAgY29uc3QgY2FwQWJzID0gKG1vdmUgPj4gMTUpICYgMHgxZjtcbiAgICAgIGNvbnN0IHByb21vdGUgPSAobW92ZSA+PiAxNCkgJiAxO1xuICAgICAgaWYgKHN0YW5kUGF0ICsgUElFQ0VfVkFMW2NhcEFic10gKyAocHJvbW90ZSA/IDQ1MCA6IDApICsgMTgwIDwgYWxwaGEpIHtcbiAgICAgICAgY29udGludWU7XG4gICAgICB9XG5cbiAgICAgIHRoaXMuZmIubWFrZU1vdmUobW92ZSk7XG4gICAgICBpZiAodGhpcy5mYi5pc0luQ2hlY2soc2lkZSkpIHtcbiAgICAgICAgdGhpcy5mYi51bm1ha2VNb3ZlKG1vdmUpO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgY29uc3Qgc2NvcmUgPSAtdGhpcy5xdWllc2NlbmNlKC1iZXRhLCAtYWxwaGEsIHBseSArIDEsIHFEZXB0aCAtIDEpO1xuICAgICAgdGhpcy5mYi51bm1ha2VNb3ZlKG1vdmUpO1xuICAgICAgaWYgKHRoaXMuc2xpY2VBYm9ydGVkKSByZXR1cm4gMDtcblxuICAgICAgaWYgKHNjb3JlID49IGJldGEpIHJldHVybiBiZXRhO1xuICAgICAgaWYgKHNjb3JlID4gYWxwaGEpIGFscGhhID0gc2NvcmU7XG4gICAgfVxuXG4gICAgcmV0dXJuIGFscGhhO1xuICB9XG59XG5cbi8qKiBGb3JtYXQgZXZhbHVhdGlvbiBzY29yZSBpbnRvIGludHVpdGl2ZSBKYXBhbmVzZSBTaG9naSBhZHZhbnRhZ2UgdGV4dC4gKi9cbmV4cG9ydCBmdW5jdGlvbiBmb3JtYXRFdmFsTGFiZWwoc2NvcmU6IG51bWJlciwgaXNNYXRlOiBib29sZWFuKTogc3RyaW5nIHtcbiAgaWYgKGlzTWF0ZSB8fCBzY29yZSA+PSBNQVRFX1RIUkVTSE9MRCkgcmV0dXJuICdcdThBNzBcdTMwN0ZcdTMwNDJcdTMwOEFcdUZGMDEnO1xuICBpZiAoc2NvcmUgPD0gLU1BVEVfVEhSRVNIT0xEKSByZXR1cm4gJ1x1ODhBQlx1OEE3MFx1MzA3Rlx1OEI2Nlx1NjIxMic7XG4gIGlmIChzY29yZSA+PSAxMjAwKSByZXR1cm4gYFx1NTJERFx1NTJFMiAoKyR7c2NvcmV9KWA7XG4gIGlmIChzY29yZSA+PSA1NTApIHJldHVybiBgXHU1MTJBXHU1MkUyICgrJHtzY29yZX0pYDtcbiAgaWYgKHNjb3JlID49IDE4MCkgcmV0dXJuIGBcdTY3MDlcdTUyMjkgKCske3Njb3JlfSlgO1xuICBpZiAoc2NvcmUgPiAtMTgwKSByZXR1cm4gYFx1NEU5Mlx1ODlEMiAoJHtzY29yZSA+PSAwID8gJysnIDogJyd9JHtzY29yZX0pYDtcbiAgaWYgKHNjb3JlID4gLTU1MCkgcmV0dXJuIGBcdTMwODRcdTMwODRcdTRFMERcdTUyMjkgKCR7c2NvcmV9KWA7XG4gIGlmIChzY29yZSA+IC0xMjAwKSByZXR1cm4gYFx1NEUwRFx1NTIyOSAoJHtzY29yZX0pYDtcbiAgcmV0dXJuIGBcdTUyQTNcdTUyRTIgKCR7c2NvcmV9KWA7XG59XG4iLCAiaW1wb3J0IHsgU291bmRNYW5hZ2VyIH0gZnJvbSAnLi9hdWRpbyc7XG5pbXBvcnQgeyBsb2FkU2F2ZURhdGEsIHBlcnNpc3RTYXZlRGF0YSB9IGZyb20gJy4vcGxhdGZvcm0nO1xuaW1wb3J0IHsgTW92ZUFuaW1hdGlvbiwgU2hvZ2lSZW5kZXJlciB9IGZyb20gJy4vcmVuZGVyZXInO1xuaW1wb3J0IHsgY2hvb3NlQ3B1TW92ZSwgY29tcHV0ZUFkdmljZU1vdmVzIH0gZnJvbSAnLi9zaG9naS9haSc7XG5pbXBvcnQgeyBEZWVwU2VhcmNoU2Vzc2lvbiwgZm9ybWF0RXZhbExhYmVsIH0gZnJvbSAnLi9zaG9naS9kZWVwQWknO1xuaW1wb3J0IHtcbiAgYXBwbHlNb3ZlLFxuICBjcmVhdGVJbml0aWFsU3RhdGUsXG4gIGZvcm1hdE1vdmVOb3RhdGlvbixcbiAgZ2V0TGVnYWxEcm9wc0ZvclBpZWNlLFxuICBnZXRMZWdhbE1vdmVzRm9yU3F1YXJlLFxuICBpc0NoZWNrbWF0ZSxcbiAgaXNJbkNoZWNrLFxuICBvcHBvbmVudCxcbiAgUElFQ0VfRlVMTF9OQU1FLFxuICBQSUVDRV9LQU5KSSxcbn0gZnJvbSAnLi9zaG9naS9ydWxlcyc7XG5pbXBvcnQge1xuICBBZHZpY2VNb3ZlLFxuICBCb2FyZE1vdmUsXG4gIEJvYXJkU3RhdGUsXG4gIERpZmZpY3VsdHksXG4gIEdhbWVIYW5kbGUsXG4gIEdhbWVIYW5kbGVTdGF0ZSxcbiAgR2FtZU1vZGUsXG4gIEhhbmRQaWVjZVR5cGUsXG4gIEhpc3RvcnlFbnRyeSxcbiAgTW92ZSxcbiAgU2F2ZURhdGEsXG4gIFNjcmVlbk1vZGUsXG4gIFNpZGUsXG59IGZyb20gJy4vdHlwZXMnO1xuXG5jb25zdCBESUZGX0xBQkVMUzogUmVjb3JkPERpZmZpY3VsdHksIHN0cmluZz4gPSB7XG4gIGVhc3k6ICdcdTMwQTRcdTMwRkNcdTMwQjhcdTMwRkMnLFxuICBub3JtYWw6ICdcdTMwQ0VcdTMwRkNcdTMwREVcdTMwRUInLFxuICBoYXJkOiAnXHUzMENGXHUzMEZDXHUzMEM5Jyxcbn07XG5cbmZ1bmN0aW9uIHNpZGVMYWJlbChzaWRlOiBTaWRlKTogc3RyaW5nIHtcbiAgcmV0dXJuIHNpZGUgPT09ICdzZW50ZScgPyAnXHU1MTQ4XHU2MjRCJyA6ICdcdTVGOENcdTYyNEInO1xufVxuXG5jbGFzcyBTaG9naUdhbWUge1xuICBwcml2YXRlIHJlbmRlcmVyOiBTaG9naVJlbmRlcmVyO1xuICBwcml2YXRlIHNvdW5kID0gbmV3IFNvdW5kTWFuYWdlcigpO1xuICBwcml2YXRlIHNhdmVEYXRhOiBTYXZlRGF0YSA9IHtcbiAgICB3aW5zOiB7IGVhc3k6IDAsIG5vcm1hbDogMCwgaGFyZDogMCB9LFxuICAgIGxvc3NlczogeyBlYXN5OiAwLCBub3JtYWw6IDAsIGhhcmQ6IDAgfSxcbiAgICBtdXRlZDogZmFsc2UsXG4gICAgZGlmZmljdWx0eTogJ25vcm1hbCcsXG4gICAgcGxheWVyU2lkZTogJ3NlbnRlJyxcbiAgICBhdXRvTW92ZTogZmFsc2UsXG4gIH07XG5cbiAgcHJpdmF0ZSBzY3JlZW46IFNjcmVlbk1vZGUgPSAndGl0bGUnO1xuICBwcml2YXRlIGdhbWVNb2RlOiBHYW1lTW9kZSA9ICdjcHUnO1xuICBwcml2YXRlIGRpZmZpY3VsdHk6IERpZmZpY3VsdHkgPSAnbm9ybWFsJztcbiAgcHJpdmF0ZSBwbGF5ZXJTaWRlOiBTaWRlID0gJ3NlbnRlJztcbiAgcHJpdmF0ZSBoaXN0b3J5OiBIaXN0b3J5RW50cnlbXSA9IFtdO1xuICBwcml2YXRlIGhpc3RvcnlJbmRleCA9IDA7XG5cbiAgcHJpdmF0ZSBzZWxlY3RlZFNxdWFyZTogeyByOiBudW1iZXI7IGM6IG51bWJlciB9IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgc2VsZWN0ZWRIYW5kOiB7IHNpZGU6IFNpZGU7IHBpZWNlVHlwZTogSGFuZFBpZWNlVHlwZSB9IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbGVnYWxNb3Zlc0ZvclNlbGVjdGlvbjogTW92ZVtdID0gW107XG4gIHByaXZhdGUgcGVuZGluZ1Byb21vdGlvbk1vdmVzOiB7IHByb21vdGU6IEJvYXJkTW92ZTsgdW5wcm9tb3RlOiBCb2FyZE1vdmUgfSB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgYWR2aWNlQWN0aXZlID0gZmFsc2U7XG4gIHByaXZhdGUgYWR2aWNlTW92ZXM6IEFkdmljZU1vdmVbXSA9IFtdO1xuXG4gIC8vIFN0cmF0ZWd5IE1vZGUgKFx1NjUzQlx1NzU2NVx1MzBFMlx1MzBGQ1x1MzBDOSkgZGVlcC1zZWFyY2ggJiBhdXRvLW1vdmUgc3RhdGVcbiAgcHJpdmF0ZSBhdXRvTW92ZSA9IGZhbHNlO1xuICBwcml2YXRlIGRlZXBTZWFyY2g6IERlZXBTZWFyY2hTZXNzaW9uIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgZGVlcFNlYXJjaGluZyA9IGZhbHNlO1xuICBwcml2YXRlIHNlYXJjaERlcHRoID0gMDtcbiAgcHJpdmF0ZSBzZWFyY2hOb2RlcyA9IDA7XG4gIHByaXZhdGUgZXZhbFNjb3JlID0gMDtcbiAgcHJpdmF0ZSBpc01hdGVFdmFsID0gZmFsc2U7XG4gIHByaXZhdGUgc2hvdWxkQXV0b0V4ZWN1dGUgPSBmYWxzZTtcblxuICBwcml2YXRlIHdpbm5lcjogU2lkZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlc3VsdFJlYXNvbiA9ICcnO1xuICBwcml2YXRlIGNwdVRoaW5raW5nID0gZmFsc2U7XG4gIHByaXZhdGUgY3B1RGVsYXlSZW1haW5pbmcgPSAwO1xuXG4gIC8vIFJlcGxheSAvIEF1dG8tcGxheSBzdGF0ZVxuICBwcml2YXRlIHJlcGxheUF1dG9QbGF5aW5nID0gZmFsc2U7XG4gIHByaXZhdGUgcmVwbGF5VGltZXIgPSAwO1xuICBwcml2YXRlIHJlcGxheVNwZWVkID0gMTsgLy8gMXggPSAwLjg1cyBwZXIgbW92ZSwgMnggPSAwLjQycyBwZXIgbW92ZVxuXG4gIC8vIEFuaW1hdGlvbiAmIGxvb3Agc3RhdGVcbiAgcHJpdmF0ZSBhbmltYXRpb246IE1vdmVBbmltYXRpb24gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBlbGFwc2VkVGltZSA9IDA7XG4gIHByaXZhdGUgcGF1c2VkID0gZmFsc2U7XG4gIHByaXZhdGUgbGFzdEZyYW1lTXMgPSAwO1xuICBwcml2YXRlIGN1cnNvcjogeyByOiBudW1iZXI7IGM6IG51bWJlciB9IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbGFzdEdhbWVwYWRQb2xsID0gMDtcblxuICAvLyBET00gcmVmZXJlbmNlc1xuICBwcml2YXRlIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgdGl0bGVPdmVybGF5OiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSB0b3BIdWQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIHBsYXlCYXI6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIHJlcGxheUJhcjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgYWR2aWNlUGFuZWw6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFkdmljZVBhbmVsVGl0bGU6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFkdmljZVBhbmVsU3RhdHVzOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBhZHZpY2VDb250ZW50OiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBhZHZpY2VNb3ZlVGV4dDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgYWR2aWNlRXZhbFRleHQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFkdmljZVJlYXNvblRleHQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFkdmljZUFsdFRleHQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGFkdmljZUVtcHR5OiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBhZHZpY2VFbXB0eVRleHQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGJ0bkFkdmljZVBhbmVsVG9nZ2xlOiBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSB0dXJuUGlsbDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgbW92ZUNvdW50VGV4dDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgbGFzdEtpZnVUZXh0OiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBjaGVja1BpbGw6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGRpZmZQaWxsOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSByZWNvcmRMaW5lOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBidG5NdXRlOiBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSBidG5VbmRvOiBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSBidG5SZWRvOiBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSBidG5BZHZpY2U6IEhUTUxCdXR0b25FbGVtZW50O1xuICBwcml2YXRlIGJ0bkF1dG9Nb3ZlOiBIVE1MQnV0dG9uRWxlbWVudDtcbiAgcHJpdmF0ZSBidG5Nb2RlU3RyYXRlZ3k6IEhUTUxCdXR0b25FbGVtZW50O1xuICBwcml2YXRlIHByb21vdGVNb2RhbDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcHJvbW90ZURlc2M6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIHByb21vdGVZZXNLYW5qaTogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcHJvbW90ZU5vS2Fuamk6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIHJlc3VsdE1vZGFsOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSByZXN1bHRUaXRsZTogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcmVzdWx0RGVzYzogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcmVwbGF5U2xpZGVyOiBIVE1MSW5wdXRFbGVtZW50O1xuICBwcml2YXRlIHJlcGxheVN0YXR1czogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgYnRuUmVwbGF5QXV0bzogSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gIHByaXZhdGUgYnRuUmVwbGF5U3BlZWQ6IEhUTUxCdXR0b25FbGVtZW50O1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuY2FudmFzID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dhbWUtY2FudmFzJykgYXMgSFRNTENhbnZhc0VsZW1lbnQ7XG4gICAgdGhpcy50aXRsZU92ZXJsYXkgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGl0bGUtb3ZlcmxheScpITtcbiAgICB0aGlzLnRvcEh1ZCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0b3AtaHVkJykhO1xuICAgIHRoaXMucGxheUJhciA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwbGF5LWJhcicpITtcbiAgICB0aGlzLnJlcGxheUJhciA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdyZXBsYXktYmFyJykhO1xuICAgIHRoaXMuYWR2aWNlUGFuZWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYWR2aWNlLXBhbmVsJykhO1xuICAgIHRoaXMuYWR2aWNlUGFuZWxUaXRsZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtcGFuZWwtdGl0bGUnKSE7XG4gICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtcGFuZWwtc3RhdHVzJykhO1xuICAgIHRoaXMuYWR2aWNlQ29udGVudCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtY29udGVudCcpITtcbiAgICB0aGlzLmFkdmljZU1vdmVUZXh0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FkdmljZS1tb3ZlLXRleHQnKSE7XG4gICAgdGhpcy5hZHZpY2VFdmFsVGV4dCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtZXZhbC10ZXh0JykhO1xuICAgIHRoaXMuYWR2aWNlUmVhc29uVGV4dCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtcmVhc29uLXRleHQnKSE7XG4gICAgdGhpcy5hZHZpY2VBbHRUZXh0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FkdmljZS1hbHQtdGV4dCcpITtcbiAgICB0aGlzLmFkdmljZUVtcHR5ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FkdmljZS1lbXB0eScpITtcbiAgICB0aGlzLmFkdmljZUVtcHR5VGV4dCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdhZHZpY2UtZW1wdHktdGV4dCcpITtcbiAgICB0aGlzLmJ0bkFkdmljZVBhbmVsVG9nZ2xlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1hZHZpY2UtcGFuZWwtdG9nZ2xlJykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgdGhpcy50dXJuUGlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd0dXJuLXBpbGwnKSE7XG4gICAgdGhpcy5tb3ZlQ291bnRUZXh0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21vdmUtY291bnQtdGV4dCcpITtcbiAgICB0aGlzLmxhc3RLaWZ1VGV4dCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsYXN0LWtpZnUtdGV4dCcpITtcbiAgICB0aGlzLmNoZWNrUGlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdjaGVjay1waWxsJykhO1xuICAgIHRoaXMuZGlmZlBpbGwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZGlmZi1waWxsJykhO1xuICAgIHRoaXMucmVjb3JkTGluZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdyZWNvcmQtbGluZScpITtcbiAgICB0aGlzLmJ0bk11dGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW11dGUnKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgICB0aGlzLmJ0blVuZG8gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXVuZG8nKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgICB0aGlzLmJ0blJlZG8gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlZG8nKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgICB0aGlzLmJ0bkFkdmljZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tYWR2aWNlJykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgdGhpcy5idG5BdXRvTW92ZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tYXV0by1tb3ZlJykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgdGhpcy5idG5Nb2RlU3RyYXRlZ3kgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW1vZGUtc3RyYXRlZ3knKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgICB0aGlzLnByb21vdGVNb2RhbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwcm9tb3RlLW1vZGFsJykhO1xuICAgIHRoaXMucHJvbW90ZURlc2MgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJvbW90ZS1kZXNjJykhO1xuICAgIHRoaXMucHJvbW90ZVllc0thbmppID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Byb21vdGUteWVzLWthbmppJykhO1xuICAgIHRoaXMucHJvbW90ZU5vS2FuamkgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJvbW90ZS1uby1rYW5qaScpITtcbiAgICB0aGlzLnJlc3VsdE1vZGFsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlc3VsdC1tb2RhbCcpITtcbiAgICB0aGlzLnJlc3VsdFRpdGxlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jlc3VsdC10aXRsZScpITtcbiAgICB0aGlzLnJlc3VsdERlc2MgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVzdWx0LWRlc2MnKSE7XG4gICAgdGhpcy5yZXBsYXlTbGlkZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVwbGF5LXNsaWRlcicpIGFzIEhUTUxJbnB1dEVsZW1lbnQ7XG4gICAgdGhpcy5yZXBsYXlTdGF0dXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmVwbGF5LXN0YXR1cycpITtcbiAgICB0aGlzLmJ0blJlcGxheUF1dG8gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlcGxheS1hdXRvJykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgdGhpcy5idG5SZXBsYXlTcGVlZCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmVwbGF5LXNwZWVkJykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG5cbiAgICB0aGlzLnJlbmRlcmVyID0gbmV3IFNob2dpUmVuZGVyZXIodGhpcy5jYW52YXMpO1xuICAgIHRoaXMucmVzZXRCb2FyZEhpc3RvcnkoKTtcblxuICAgIHRoaXMuYmluZEV2ZW50cygpO1xuICAgIHRoaXMuaGFuZGxlUmVzaXplKCk7XG4gICAgdGhpcy51cGRhdGVTZWxlY3Rpb25CdXR0b25zKCk7XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgICB0aGlzLnJlZ2lzdGVyV2luZG93SGFuZGxlKCk7XG5cbiAgICAvLyBIeWRyYXRlIHNhdmVkIHJlY29yZCAmIHByZWZlcmVuY2VzIGFzeW5jaHJvbm91c2x5IHdpdGhvdXQgYmxvY2tpbmcgc3RhcnR1cFxuICAgIGxvYWRTYXZlRGF0YSgpLnRoZW4oKGRhdGEpID0+IHtcbiAgICAgIHRoaXMuc2F2ZURhdGEgPSBkYXRhO1xuICAgICAgdGhpcy5kaWZmaWN1bHR5ID0gZGF0YS5kaWZmaWN1bHR5O1xuICAgICAgdGhpcy5wbGF5ZXJTaWRlID0gZGF0YS5wbGF5ZXJTaWRlID09PSAnZ290ZScgPyAnZ290ZScgOiAnc2VudGUnO1xuICAgICAgdGhpcy5hdXRvTW92ZSA9IEJvb2xlYW4oZGF0YS5hdXRvTW92ZSk7XG4gICAgICB0aGlzLnNvdW5kLnNldE11dGVkKGRhdGEubXV0ZWQpO1xuICAgICAgdGhpcy5yZW5kZXJlci5zZXRGbGlwcGVkKHRoaXMucGxheWVyU2lkZSA9PT0gJ2dvdGUnKTtcbiAgICAgIHRoaXMudXBkYXRlU2VsZWN0aW9uQnV0dG9ucygpO1xuICAgICAgdGhpcy5zeW5jVUkoKTtcbiAgICB9KTtcblxuICAgIHRoaXMubGFzdEZyYW1lTXMgPSBwZXJmb3JtYW5jZS5ub3coKTtcbiAgICByZXF1ZXN0QW5pbWF0aW9uRnJhbWUodGhpcy5sb29wKTtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0IGN1cnJlbnRTdGF0ZSgpOiBCb2FyZFN0YXRlIHtcbiAgICByZXR1cm4gdGhpcy5oaXN0b3J5W3RoaXMuaGlzdG9yeUluZGV4XS5zdGF0ZTtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0IGNwdVNpZGUoKTogU2lkZSB7XG4gICAgcmV0dXJuIG9wcG9uZW50KHRoaXMucGxheWVyU2lkZSk7XG4gIH1cblxuICBwcml2YXRlIGdldCBtaW5VbmRvSW5kZXgoKTogbnVtYmVyIHtcbiAgICAvLyBJbiBDUFUgbW9kZSB3aGVuIHBsYXlpbmcgYXMgR290ZSwgbW92ZSAwIGlzIENQVSdzIG9wZW5pbmcgdHVybiwgc28gbW92ZSAxIGlzIHBsYXllcidzIGVhcmxpZXN0IHR1cm5cbiAgICByZXR1cm4gdGhpcy5nYW1lTW9kZSA9PT0gJ2NwdScgJiYgdGhpcy5wbGF5ZXJTaWRlID09PSAnZ290ZScgPyAxIDogMDtcbiAgfVxuXG4gIHByaXZhdGUgY2FuY2VsRGVlcFNlYXJjaCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5kZWVwU2VhcmNoKSB7XG4gICAgICB0aGlzLmRlZXBTZWFyY2guY2FuY2VsKCk7XG4gICAgICB0aGlzLmRlZXBTZWFyY2ggPSBudWxsO1xuICAgIH1cbiAgICB0aGlzLmRlZXBTZWFyY2hpbmcgPSBmYWxzZTtcbiAgICB0aGlzLnNob3VsZEF1dG9FeGVjdXRlID0gZmFsc2U7XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0RGVlcFNlYXJjaChhbGxvd0F1dG9FeGVjdXRlOiBib29sZWFuKTogdm9pZCB7XG4gICAgdGhpcy5jYW5jZWxEZWVwU2VhcmNoKCk7XG4gICAgaWYgKFxuICAgICAgdGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJyB8fFxuICAgICAgdGhpcy5nYW1lTW9kZSAhPT0gJ3N0cmF0ZWd5JyB8fFxuICAgICAgdGhpcy5jdXJyZW50U3RhdGUudHVybiAhPT0gdGhpcy5wbGF5ZXJTaWRlXG4gICAgKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICB0aGlzLnNlYXJjaERlcHRoID0gMDtcbiAgICB0aGlzLnNlYXJjaE5vZGVzID0gMDtcbiAgICB0aGlzLmV2YWxTY29yZSA9IDA7XG4gICAgdGhpcy5pc01hdGVFdmFsID0gZmFsc2U7XG4gICAgdGhpcy5zaG91bGRBdXRvRXhlY3V0ZSA9IGFsbG93QXV0b0V4ZWN1dGUgJiYgdGhpcy5hdXRvTW92ZTtcblxuICAgIHRoaXMuZGVlcFNlYXJjaCA9IG5ldyBEZWVwU2VhcmNoU2Vzc2lvbih0aGlzLmN1cnJlbnRTdGF0ZSwgdGhpcy5wbGF5ZXJTaWRlLCB7XG4gICAgICBtYXhEZXB0aDogNyxcbiAgICAgIG1heE5vZGVzOiAzMjAwMDAsXG4gICAgICBtYXhUaW1lTXM6IDMyMDAsXG4gICAgICBtYXhBZHZpY2VDb3VudDogMyxcbiAgICB9KTtcbiAgICB0aGlzLmRlZXBTZWFyY2hpbmcgPSAhdGhpcy5kZWVwU2VhcmNoLmlzRG9uZSgpO1xuXG4gICAgaWYgKHRoaXMuZGVlcFNlYXJjaC5pc0RvbmUoKSkge1xuICAgICAgY29uc3QgcHJvZyA9IHRoaXMuZGVlcFNlYXJjaC5zdGVwQ2h1bmsoMSwgMSk7XG4gICAgICB0aGlzLmFwcGx5RGVlcFNlYXJjaFByb2dyZXNzKHByb2cpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgYXBwbHlEZWVwU2VhcmNoUHJvZ3Jlc3MocHJvZzoge1xuICAgIGRvbmU6IGJvb2xlYW47XG4gICAgZGVwdGg6IG51bWJlcjtcbiAgICBub2RlczogbnVtYmVyO1xuICAgIGJlc3RNb3ZlOiBNb3ZlIHwgbnVsbDtcbiAgICBhZHZpY2VNb3ZlczogQWR2aWNlTW92ZVtdO1xuICAgIGJlc3RTY29yZTogbnVtYmVyO1xuICAgIGlzTWF0ZTogYm9vbGVhbjtcbiAgfSk6IHZvaWQge1xuICAgIHRoaXMuc2VhcmNoRGVwdGggPSBwcm9nLmRlcHRoO1xuICAgIHRoaXMuc2VhcmNoTm9kZXMgPSBwcm9nLm5vZGVzO1xuICAgIHRoaXMuZXZhbFNjb3JlID0gcHJvZy5iZXN0U2NvcmU7XG4gICAgdGhpcy5pc01hdGVFdmFsID0gcHJvZy5pc01hdGU7XG4gICAgaWYgKHByb2cuYWR2aWNlTW92ZXMubGVuZ3RoID4gMCkge1xuICAgICAgdGhpcy5hZHZpY2VNb3ZlcyA9IHByb2cuYWR2aWNlTW92ZXM7XG4gICAgfVxuXG4gICAgaWYgKHByb2cuZG9uZSkge1xuICAgICAgdGhpcy5kZWVwU2VhcmNoaW5nID0gZmFsc2U7XG4gICAgICBjb25zdCBzaG91bGRBdXRvID0gdGhpcy5zaG91bGRBdXRvRXhlY3V0ZSAmJiB0aGlzLmF1dG9Nb3ZlO1xuICAgICAgdGhpcy5zaG91bGRBdXRvRXhlY3V0ZSA9IGZhbHNlO1xuICAgICAgdGhpcy5kZWVwU2VhcmNoID0gbnVsbDtcbiAgICAgIHRoaXMuc3luY1VJKCk7XG5cbiAgICAgIGlmIChcbiAgICAgICAgc2hvdWxkQXV0byAmJlxuICAgICAgICB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmXG4gICAgICAgIHRoaXMuY3VycmVudFN0YXRlLnR1cm4gPT09IHRoaXMucGxheWVyU2lkZSAmJlxuICAgICAgICBwcm9nLmJlc3RNb3ZlXG4gICAgICApIHtcbiAgICAgICAgdGhpcy5jb21taXRNb3ZlKHByb2cuYmVzdE1vdmUsIHRydWUpO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLnN5bmNVSSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgaXNIdW1hbkNvbnRyb2xsZWRUdXJuKCk6IGJvb2xlYW4ge1xuICAgIGlmICh0aGlzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knKSByZXR1cm4gdHJ1ZTtcbiAgICByZXR1cm4gdGhpcy5jdXJyZW50U3RhdGUudHVybiA9PT0gdGhpcy5wbGF5ZXJTaWRlO1xuICB9XG5cbiAgcHJpdmF0ZSByZXNldEJvYXJkSGlzdG9yeSgpOiB2b2lkIHtcbiAgICBjb25zdCBpbml0aWFsID0gY3JlYXRlSW5pdGlhbFN0YXRlKCk7XG4gICAgdGhpcy5oaXN0b3J5ID0gW3sgc3RhdGU6IGluaXRpYWwsIG1vdmU6IG51bGwsIG5vdGF0aW9uOiAnXHU5NThCXHU1OUNCXHU1QzQwXHU5NzYyJyB9XTtcbiAgICB0aGlzLmhpc3RvcnlJbmRleCA9IDA7XG4gICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICAgIHRoaXMuY2FuY2VsRGVlcFNlYXJjaCgpO1xuICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICB0aGlzLnNlYXJjaERlcHRoID0gMDtcbiAgICB0aGlzLnNlYXJjaE5vZGVzID0gMDtcbiAgICB0aGlzLmV2YWxTY29yZSA9IDA7XG4gICAgdGhpcy5pc01hdGVFdmFsID0gZmFsc2U7XG4gICAgdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMgPSBudWxsO1xuICAgIHRoaXMud2lubmVyID0gbnVsbDtcbiAgICB0aGlzLnJlc3VsdFJlYXNvbiA9ICcnO1xuICAgIHRoaXMuY3B1VGhpbmtpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmNwdURlbGF5UmVtYWluaW5nID0gMDtcbiAgICB0aGlzLnJlcGxheUF1dG9QbGF5aW5nID0gZmFsc2U7XG4gICAgdGhpcy5yZXBsYXlUaW1lciA9IDA7XG4gICAgdGhpcy5hbmltYXRpb24gPSBudWxsO1xuICB9XG5cbiAgcHJpdmF0ZSBjbGVhclNlbGVjdGlvbigpOiB2b2lkIHtcbiAgICB0aGlzLnNlbGVjdGVkU3F1YXJlID0gbnVsbDtcbiAgICB0aGlzLnNlbGVjdGVkSGFuZCA9IG51bGw7XG4gICAgdGhpcy5sZWdhbE1vdmVzRm9yU2VsZWN0aW9uID0gW107XG4gIH1cblxuICBwcml2YXRlIHN5bmNBZHZpY2VQYW5lbFJlY3QoKTogdm9pZCB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMucmVuZGVyZXIuZ2V0TGF5b3V0KCkuYWR2aWNlUGFuZWw7XG4gICAgdGhpcy5hZHZpY2VQYW5lbC5zdHlsZS5sZWZ0ID0gYCR7cmVjdC54fXB4YDtcbiAgICB0aGlzLmFkdmljZVBhbmVsLnN0eWxlLnRvcCA9IGAke3JlY3QueX1weGA7XG4gICAgdGhpcy5hZHZpY2VQYW5lbC5zdHlsZS53aWR0aCA9IGAke3JlY3Qud31weGA7XG4gICAgdGhpcy5hZHZpY2VQYW5lbC5zdHlsZS5oZWlnaHQgPSBgJHtyZWN0Lmh9cHhgO1xuICB9XG5cbiAgcHJpdmF0ZSBiaW5kRXZlbnRzKCk6IHZvaWQge1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCB0aGlzLmhhbmRsZVJlc2l6ZSk7XG5cbiAgICAvLyBVbmxvY2sgYXVkaW8gb24gZmlyc3QgdXNlciBpbnRlcmFjdGlvblxuICAgIGNvbnN0IHVubG9ja09uY2UgPSAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgd2luZG93LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgdW5sb2NrT25jZSk7XG4gICAgICB3aW5kb3cucmVtb3ZlRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIHVubG9ja09uY2UpO1xuICAgIH07XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgdW5sb2NrT25jZSwgeyBwYXNzaXZlOiB0cnVlIH0pO1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgdW5sb2NrT25jZSwgeyBwYXNzaXZlOiB0cnVlIH0pO1xuXG4gICAgLy8gQ2FudmFzIGJvYXJkICYga29tYWRhaSBwb2ludGVyIGludGVyYWN0aW9uXG4gICAgdGhpcy5jYW52YXMuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCAoZSkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8IHRoaXMuY3B1VGhpbmtpbmcgfHwgdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMpIHJldHVybjtcbiAgICAgIGlmICghdGhpcy5pc0h1bWFuQ29udHJvbGxlZFR1cm4oKSkgcmV0dXJuO1xuXG4gICAgICBjb25zdCByZWN0ID0gdGhpcy5jYW52YXMuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgICBjb25zdCBweCA9IGUuY2xpZW50WCAtIHJlY3QubGVmdDtcbiAgICAgIGNvbnN0IHB5ID0gZS5jbGllbnRZIC0gcmVjdC50b3A7XG4gICAgICBjb25zdCBoaXQgPSB0aGlzLnJlbmRlcmVyLmhpdFRlc3QocHgsIHB5KTtcbiAgICAgIGlmICghaGl0KSB7XG4gICAgICAgIHRoaXMuY2xlYXJTZWxlY3Rpb24oKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBpZiAoaGl0LmtpbmQgPT09ICdoYW5kJykge1xuICAgICAgICB0aGlzLm9uU2VsZWN0SGFuZChoaXQuc2lkZSwgaGl0LnBpZWNlVHlwZSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLm9uU2VsZWN0U3F1YXJlKGhpdC5yLCBoaXQuYyk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICAvLyBDUFUgRGlmZmljdWx0eSBidXR0b25zXG4gICAgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJy5kaWZmLWJ0bltkYXRhLWRpZmZdJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICAgIHRoaXMuc291bmQucGxheSgnY2xpY2snKTtcbiAgICAgICAgY29uc3QgZGlmZiA9IGJ0bi5kYXRhc2V0LmRpZmYgYXMgRGlmZmljdWx0eTtcbiAgICAgICAgaWYgKGRpZmYgPT09ICdlYXN5JyB8fCBkaWZmID09PSAnbm9ybWFsJyB8fCBkaWZmID09PSAnaGFyZCcpIHtcbiAgICAgICAgICB0aGlzLmdhbWVNb2RlID0gJ2NwdSc7XG4gICAgICAgICAgdGhpcy5kaWZmaWN1bHR5ID0gZGlmZjtcbiAgICAgICAgICB0aGlzLnNhdmVEYXRhLmRpZmZpY3VsdHkgPSBkaWZmO1xuICAgICAgICAgIHBlcnNpc3RTYXZlRGF0YSh0aGlzLnNhdmVEYXRhKTtcbiAgICAgICAgICB0aGlzLnVwZGF0ZVNlbGVjdGlvbkJ1dHRvbnMoKTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgfSk7XG5cbiAgICAvLyBTdHJhdGVneSBNb2RlIChcdTY1M0JcdTc1NjVcdTMwRTJcdTMwRkNcdTMwQzkpIGJ1dHRvblxuICAgIHRoaXMuYnRuTW9kZVN0cmF0ZWd5LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMuc291bmQucGxheSgnY2xpY2snKTtcbiAgICAgIHRoaXMuZ2FtZU1vZGUgPSAnc3RyYXRlZ3knO1xuICAgICAgdGhpcy51cGRhdGVTZWxlY3Rpb25CdXR0b25zKCk7XG4gICAgfSk7XG5cbiAgICAvLyBTZW50ZSAvIEdvdGUgKFx1NTE0OFx1NjUzQlx1MzBGQlx1NUY4Q1x1NjUzQikgc2VsZWN0b3IgYnV0dG9uc1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcuc2lkZS1idG5bZGF0YS1zaWRlXScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJyk7XG4gICAgICAgIGNvbnN0IHNpZGUgPSBidG4uZGF0YXNldC5zaWRlIGFzIFNpZGU7XG4gICAgICAgIGlmIChzaWRlID09PSAnc2VudGUnIHx8IHNpZGUgPT09ICdnb3RlJykge1xuICAgICAgICAgIHRoaXMuc2V0UGxheWVyU2lkZShzaWRlKTtcbiAgICAgICAgfVxuICAgICAgfSk7XG4gICAgfSk7XG5cbiAgICAvLyBTdGFydCBDVEFcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXN0YXJ0JykhLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMuc291bmQucGxheSgnY2xpY2snKTtcbiAgICAgIGlmICh0aGlzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knKSB7XG4gICAgICAgIHRoaXMuc3RhcnRTdHJhdGVneU1vZGUodGhpcy5wbGF5ZXJTaWRlKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLmRpZmZpY3VsdHksIHRoaXMucGxheWVyU2lkZSk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICAvLyBUb3AgSFVEIGJ1dHRvbnNcbiAgICB0aGlzLmJ0bk11dGUuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgY29uc3QgbXV0ZWQgPSB0aGlzLnNvdW5kLnRvZ2dsZU11dGUoKTtcbiAgICAgIHRoaXMuc2F2ZURhdGEubXV0ZWQgPSBtdXRlZDtcbiAgICAgIHBlcnNpc3RTYXZlRGF0YSh0aGlzLnNhdmVEYXRhKTtcbiAgICAgIHRoaXMuc3luY1VJKCk7XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXRvcC10aXRsZScpIS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJyk7XG4gICAgICB0aGlzLnJldHVyblRvVGl0bGUoKTtcbiAgICB9KTtcblxuICAgIC8vIFBsYXkgYWN0aW9uIGJhclxuICAgIHRoaXMuYnRuVW5kby5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnVuZG8oKTtcbiAgICB9KTtcbiAgICB0aGlzLmJ0blJlZG8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5yZWRvKCk7XG4gICAgfSk7XG4gICAgdGhpcy5idG5BZHZpY2UuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy50b2dnbGVBZHZpY2UoKTtcbiAgICB9KTtcbiAgICB0aGlzLmJ0bkFkdmljZVBhbmVsVG9nZ2xlLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMudG9nZ2xlQWR2aWNlKCk7XG4gICAgfSk7XG4gICAgdGhpcy5idG5BdXRvTW92ZS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnRvZ2dsZUF1dG9Nb3ZlKCk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1yZXNpZ24nKSEuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5yZXNpZ24oKTtcbiAgICB9KTtcblxuICAgIC8vIFByb21vdGlvbiBtb2RhbCBidXR0b25zXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wcm9tb3RlLXllcycpIS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIGlmICghdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMpIHJldHVybjtcbiAgICAgIGNvbnN0IG1vdmUgPSB0aGlzLnBlbmRpbmdQcm9tb3Rpb25Nb3Zlcy5wcm9tb3RlO1xuICAgICAgdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMgPSBudWxsO1xuICAgICAgdGhpcy5wcm9tb3RlTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmNvbW1pdE1vdmUobW92ZSwgdHJ1ZSk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wcm9tb3RlLW5vJykhLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgaWYgKCF0aGlzLnBlbmRpbmdQcm9tb3Rpb25Nb3ZlcykgcmV0dXJuO1xuICAgICAgY29uc3QgbW92ZSA9IHRoaXMucGVuZGluZ1Byb21vdGlvbk1vdmVzLnVucHJvbW90ZTtcbiAgICAgIHRoaXMucGVuZGluZ1Byb21vdGlvbk1vdmVzID0gbnVsbDtcbiAgICAgIHRoaXMucHJvbW90ZU1vZGFsLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgdGhpcy5jb21taXRNb3ZlKG1vdmUsIHRydWUpO1xuICAgIH0pO1xuXG4gICAgLy8gUmVzdWx0IG1vZGFsIGJ1dHRvbnNcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWVudGVyLXJlcGxheScpIS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJyk7XG4gICAgICB0aGlzLmVudGVyUmVwbGF5KCk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1yZW1hdGNoJykhLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMuc291bmQucGxheSgnY2xpY2snKTtcbiAgICAgIGlmICh0aGlzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knKSB7XG4gICAgICAgIHRoaXMuc3RhcnRTdHJhdGVneU1vZGUodGhpcy5wbGF5ZXJTaWRlKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLmRpZmZpY3VsdHksIHRoaXMucGxheWVyU2lkZSk7XG4gICAgICB9XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1yZXN1bHQtdGl0bGUnKSEuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycpO1xuICAgICAgdGhpcy5yZXR1cm5Ub1RpdGxlKCk7XG4gICAgfSk7XG5cbiAgICAvLyBSZXBsYXkgYmFyIGNvbnRyb2xzXG4gICAgdGhpcy5yZXBsYXlTbGlkZXIuYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLCAoKSA9PiB7XG4gICAgICB0aGlzLnJlcGxheUF1dG9QbGF5aW5nID0gZmFsc2U7XG4gICAgICB0aGlzLnNldFJlcGxheUluZGV4KE51bWJlcih0aGlzLnJlcGxheVNsaWRlci52YWx1ZSksIGZhbHNlKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlcGxheS1wcmV2JykhLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuc2V0UmVwbGF5SW5kZXgodGhpcy5oaXN0b3J5SW5kZXggLSAxLCB0cnVlKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlcGxheS1uZXh0JykhLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5zb3VuZC51bmxvY2soKTtcbiAgICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuc2V0UmVwbGF5SW5kZXgodGhpcy5oaXN0b3J5SW5kZXggKyAxLCB0cnVlKTtcbiAgICB9KTtcbiAgICB0aGlzLmJ0blJlcGxheUF1dG8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLnNvdW5kLnVubG9jaygpO1xuICAgICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycpO1xuICAgICAgdGhpcy50b2dnbGVBdXRvUmVwbGF5KCk7XG4gICAgfSk7XG4gICAgdGhpcy5idG5SZXBsYXlTcGVlZC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJyk7XG4gICAgICB0aGlzLnJlcGxheVNwZWVkID0gdGhpcy5yZXBsYXlTcGVlZCA9PT0gMSA/IDIgOiAxO1xuICAgICAgdGhpcy5zeW5jVUkoKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlcGxheS10aXRsZScpIS5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuc291bmQudW5sb2NrKCk7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJyk7XG4gICAgICB0aGlzLnJldHVyblRvVGl0bGUoKTtcbiAgICB9KTtcblxuICAgIC8vIEtleWJvYXJkIGNvbnRyb2xzXG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCB0aGlzLmhhbmRsZUtleURvd24pO1xuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVSZXNpemUgPSAoKTogdm9pZCA9PiB7XG4gICAgdGhpcy5yZW5kZXJlci5yZXNpemUod2luZG93LmlubmVyV2lkdGgsIHdpbmRvdy5pbm5lckhlaWdodCk7XG4gICAgdGhpcy5zeW5jQWR2aWNlUGFuZWxSZWN0KCk7XG4gIH07XG5cbiAgcHJpdmF0ZSBoYW5kbGVLZXlEb3duID0gKGU6IEtleWJvYXJkRXZlbnQpOiB2b2lkID0+IHtcbiAgICBpZiAodGhpcy5zY3JlZW4gPT09ICd0aXRsZScpIHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0VudGVyJyB8fCBlLmtleSA9PT0gJyAnKSB7XG4gICAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgICAgICB0aGlzLnN0YXJ0U3RyYXRlZ3lNb2RlKHRoaXMucGxheWVyU2lkZSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5zdGFydE1hdGNoKHRoaXMuZGlmZmljdWx0eSwgdGhpcy5wbGF5ZXJTaWRlKTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3JlcGxheScpIHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0Fycm93TGVmdCcpIHtcbiAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICB0aGlzLnJlcGxheUF1dG9QbGF5aW5nID0gZmFsc2U7XG4gICAgICAgIHRoaXMuc2V0UmVwbGF5SW5kZXgodGhpcy5oaXN0b3J5SW5kZXggLSAxLCB0cnVlKTtcbiAgICAgIH0gZWxzZSBpZiAoZS5rZXkgPT09ICdBcnJvd1JpZ2h0Jykge1xuICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5zZXRSZXBsYXlJbmRleCh0aGlzLmhpc3RvcnlJbmRleCArIDEsIHRydWUpO1xuICAgICAgfSBlbHNlIGlmIChlLmtleSA9PT0gJyAnKSB7XG4gICAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICAgICAgdGhpcy50b2dnbGVBdXRvUmVwbGF5KCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuc2NyZWVuICE9PSAncGxheWluZycgfHwgdGhpcy5jcHVUaGlua2luZyB8fCB0aGlzLnBlbmRpbmdQcm9tb3Rpb25Nb3ZlcykgcmV0dXJuO1xuXG4gICAgaWYgKGUua2V5ID09PSAneicgfHwgZS5rZXkgPT09ICdaJykge1xuICAgICAgdGhpcy51bmRvKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGlmIChlLmtleSA9PT0gJ3knIHx8IGUua2V5ID09PSAnWScpIHtcbiAgICAgIHRoaXMucmVkbygpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBpZiAoZS5rZXkgPT09ICdoJyB8fCBlLmtleSA9PT0gJ0gnKSB7XG4gICAgICB0aGlzLnRvZ2dsZUFkdmljZSgpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBpZiAoZS5rZXkgPT09ICdFc2NhcGUnKSB7XG4gICAgICB0aGlzLmNsZWFyU2VsZWN0aW9uKCk7XG4gICAgICB0aGlzLmN1cnNvciA9IG51bGw7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gQm9hcmQgY3Vyc29yIG5hdmlnYXRpb24gKHNjcmVlbi1yZWxhdGl2ZSwgYWNjb3VudHMgZm9yIGZsaXBwZWQgR290ZSBib2FyZClcbiAgICBjb25zdCBkaXJTaWduID0gdGhpcy5wbGF5ZXJTaWRlID09PSAnZ290ZScgPyAtMSA6IDE7XG4gICAgY29uc3QgbW92ZUN1cnNvciA9IChkcjogbnVtYmVyLCBkYzogbnVtYmVyKSA9PiB7XG4gICAgICBpZiAoIXRoaXMuY3Vyc29yKSB7XG4gICAgICAgIHRoaXMuY3Vyc29yID0gdGhpcy5wbGF5ZXJTaWRlID09PSAnZ290ZScgPyB7IHI6IDIsIGM6IDQgfSA6IHsgcjogNiwgYzogNCB9O1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5jdXJzb3IgPSB7XG4gICAgICAgICAgcjogKHRoaXMuY3Vyc29yLnIgKyBkciAqIGRpclNpZ24gKyA5KSAlIDksXG4gICAgICAgICAgYzogKHRoaXMuY3Vyc29yLmMgKyBkYyAqIGRpclNpZ24gKyA5KSAlIDksXG4gICAgICAgIH07XG4gICAgICB9XG4gICAgfTtcblxuICAgIGlmIChlLmtleSA9PT0gJ0Fycm93VXAnIHx8IGUua2V5ID09PSAndycgfHwgZS5rZXkgPT09ICdXJykge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgbW92ZUN1cnNvcigtMSwgMCk7XG4gICAgfSBlbHNlIGlmIChlLmtleSA9PT0gJ0Fycm93RG93bicgfHwgZS5rZXkgPT09ICdzJyB8fCBlLmtleSA9PT0gJ1MnKSB7XG4gICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICBtb3ZlQ3Vyc29yKDEsIDApO1xuICAgIH0gZWxzZSBpZiAoZS5rZXkgPT09ICdBcnJvd0xlZnQnIHx8IGUua2V5ID09PSAnYScgfHwgZS5rZXkgPT09ICdBJykge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgbW92ZUN1cnNvcigwLCAtMSk7XG4gICAgfSBlbHNlIGlmIChlLmtleSA9PT0gJ0Fycm93UmlnaHQnIHx8IGUua2V5ID09PSAnZCcgfHwgZS5rZXkgPT09ICdEJykge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgbW92ZUN1cnNvcigwLCAxKTtcbiAgICB9IGVsc2UgaWYgKChlLmtleSA9PT0gJ0VudGVyJyB8fCBlLmtleSA9PT0gJyAnKSAmJiB0aGlzLmN1cnNvcikge1xuICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgdGhpcy5vblNlbGVjdFNxdWFyZSh0aGlzLmN1cnNvci5yLCB0aGlzLmN1cnNvci5jKTtcbiAgICB9XG4gIH07XG5cbiAgcHJpdmF0ZSB1cGRhdGVTZWxlY3Rpb25CdXR0b25zKCk6IHZvaWQge1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcuZGlmZi1idG5bZGF0YS1kaWZmXScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ3NlbGVjdGVkJywgdGhpcy5nYW1lTW9kZSA9PT0gJ2NwdScgJiYgYnRuLmRhdGFzZXQuZGlmZiA9PT0gdGhpcy5kaWZmaWN1bHR5KTtcbiAgICB9KTtcbiAgICB0aGlzLmJ0bk1vZGVTdHJhdGVneS5jbGFzc0xpc3QudG9nZ2xlKCdzZWxlY3RlZCcsIHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpO1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcuc2lkZS1idG5bZGF0YS1zaWRlXScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ3NlbGVjdGVkJywgYnRuLmRhdGFzZXQuc2lkZSA9PT0gdGhpcy5wbGF5ZXJTaWRlKTtcbiAgICB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRQbGF5ZXJTaWRlKHNpZGU6IFNpZGUpOiB2b2lkIHtcbiAgICB0aGlzLnBsYXllclNpZGUgPSBzaWRlO1xuICAgIHRoaXMuc2F2ZURhdGEucGxheWVyU2lkZSA9IHNpZGU7XG4gICAgcGVyc2lzdFNhdmVEYXRhKHRoaXMuc2F2ZURhdGEpO1xuICAgIHRoaXMucmVuZGVyZXIuc2V0RmxpcHBlZChzaWRlID09PSAnZ290ZScpO1xuICAgIHRoaXMudXBkYXRlU2VsZWN0aW9uQnV0dG9ucygpO1xuICAgIHRoaXMuc3luY1VJKCk7XG4gIH1cblxuICBwdWJsaWMgc3RhcnRNYXRjaChkaWZmPzogRGlmZmljdWx0eSwgc2lkZT86IFNpZGUpOiB2b2lkIHtcbiAgICB0aGlzLmdhbWVNb2RlID0gJ2NwdSc7XG4gICAgaWYgKGRpZmYpIHtcbiAgICAgIHRoaXMuZGlmZmljdWx0eSA9IGRpZmY7XG4gICAgICB0aGlzLnNhdmVEYXRhLmRpZmZpY3VsdHkgPSBkaWZmO1xuICAgIH1cbiAgICBpZiAoc2lkZSkge1xuICAgICAgdGhpcy5wbGF5ZXJTaWRlID0gc2lkZTtcbiAgICAgIHRoaXMuc2F2ZURhdGEucGxheWVyU2lkZSA9IHNpZGU7XG4gICAgfVxuICAgIGlmIChkaWZmIHx8IHNpZGUpIHtcbiAgICAgIHBlcnNpc3RTYXZlRGF0YSh0aGlzLnNhdmVEYXRhKTtcbiAgICB9XG4gICAgdGhpcy5yZW5kZXJlci5zZXRGbGlwcGVkKHRoaXMucGxheWVyU2lkZSA9PT0gJ2dvdGUnKTtcbiAgICB0aGlzLnJlc2V0Qm9hcmRIaXN0b3J5KCk7XG4gICAgdGhpcy5zY3JlZW4gPSAncGxheWluZyc7XG4gICAgdGhpcy5hZHZpY2VBY3RpdmUgPSBmYWxzZTtcbiAgICB0aGlzLmFkdmljZU1vdmVzID0gW107XG4gICAgdGhpcy5jdXJzb3IgPSBudWxsO1xuXG4gICAgLy8gSWYgcGxheWVyIGNob3NlIEdvdGUgKFx1NUY4Q1x1NjUzQiksIENQVSBwbGF5cyBTZW50ZSBhbmQgb3BlbnMgZmlyc3RcbiAgICBpZiAodGhpcy5wbGF5ZXJTaWRlID09PSAnZ290ZScpIHtcbiAgICAgIHRoaXMuY3B1VGhpbmtpbmcgPSB0cnVlO1xuICAgICAgdGhpcy5jcHVEZWxheVJlbWFpbmluZyA9IDAuMzg7XG4gICAgfVxuXG4gICAgdGhpcy51cGRhdGVTZWxlY3Rpb25CdXR0b25zKCk7XG4gICAgdGhpcy5zeW5jQWR2aWNlUGFuZWxSZWN0KCk7XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgfVxuXG4gIHB1YmxpYyBzdGFydFN0cmF0ZWd5TW9kZShzaWRlPzogU2lkZSk6IHZvaWQge1xuICAgIHRoaXMuZ2FtZU1vZGUgPSAnc3RyYXRlZ3knO1xuICAgIGlmIChzaWRlKSB7XG4gICAgICB0aGlzLnBsYXllclNpZGUgPSBzaWRlO1xuICAgICAgdGhpcy5zYXZlRGF0YS5wbGF5ZXJTaWRlID0gc2lkZTtcbiAgICAgIHBlcnNpc3RTYXZlRGF0YSh0aGlzLnNhdmVEYXRhKTtcbiAgICB9XG4gICAgdGhpcy5yZW5kZXJlci5zZXRGbGlwcGVkKHRoaXMucGxheWVyU2lkZSA9PT0gJ2dvdGUnKTtcbiAgICB0aGlzLnJlc2V0Qm9hcmRIaXN0b3J5KCk7XG4gICAgdGhpcy5zY3JlZW4gPSAncGxheWluZyc7XG4gICAgdGhpcy5hZHZpY2VBY3RpdmUgPSB0cnVlO1xuICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICB0aGlzLmN1cnNvciA9IG51bGw7XG4gICAgdGhpcy51cGRhdGVTZWxlY3Rpb25CdXR0b25zKCk7XG4gICAgdGhpcy5zeW5jQWR2aWNlUGFuZWxSZWN0KCk7XG5cbiAgICAvLyBPbmx5IHN0YXJ0IGRlZXAgc2VhcmNoIGltbWVkaWF0ZWx5IGlmIGl0J3MgdGhlIHBsYXllcidzIGFzc2lzdGVkIHNpZGUgdHVybiAoU2VudGUgb3BlbnMpXG4gICAgaWYgKHRoaXMuY3VycmVudFN0YXRlLnR1cm4gPT09IHRoaXMucGxheWVyU2lkZSkge1xuICAgICAgdGhpcy5zdGFydERlZXBTZWFyY2godHJ1ZSk7XG4gICAgfVxuICAgIHRoaXMuc3luY1VJKCk7XG4gIH1cblxuICBwdWJsaWMgcmV0dXJuVG9UaXRsZSgpOiB2b2lkIHtcbiAgICB0aGlzLnNjcmVlbiA9ICd0aXRsZSc7XG4gICAgdGhpcy5jcHVUaGlua2luZyA9IGZhbHNlO1xuICAgIHRoaXMuY3B1RGVsYXlSZW1haW5pbmcgPSAwO1xuICAgIHRoaXMuY2FuY2VsRGVlcFNlYXJjaCgpO1xuICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSBmYWxzZTtcbiAgICB0aGlzLnBlbmRpbmdQcm9tb3Rpb25Nb3ZlcyA9IG51bGw7XG4gICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICAgIHRoaXMuc3luY1VJKCk7XG4gIH1cblxuICBwcml2YXRlIG9uU2VsZWN0SGFuZChzaWRlOiBTaWRlLCBwaWVjZVR5cGU6IEhhbmRQaWVjZVR5cGUpOiB2b2lkIHtcbiAgICBpZiAoc2lkZSAhPT0gdGhpcy5jdXJyZW50U3RhdGUudHVybikgcmV0dXJuO1xuICAgIGlmICh0aGlzLmdhbWVNb2RlID09PSAnY3B1JyAmJiBzaWRlICE9PSB0aGlzLnBsYXllclNpZGUpIHJldHVybjtcbiAgICBpZiAodGhpcy5jdXJyZW50U3RhdGUuaGFuZHNbc2lkZV1bcGllY2VUeXBlXSA8PSAwKSByZXR1cm47XG5cbiAgICBpZiAodGhpcy5zZWxlY3RlZEhhbmQgJiYgdGhpcy5zZWxlY3RlZEhhbmQuc2lkZSA9PT0gc2lkZSAmJiB0aGlzLnNlbGVjdGVkSGFuZC5waWVjZVR5cGUgPT09IHBpZWNlVHlwZSkge1xuICAgICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICAgICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycsIDAuNSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIHRoaXMuc2VsZWN0ZWRTcXVhcmUgPSBudWxsO1xuICAgIHRoaXMuc2VsZWN0ZWRIYW5kID0geyBzaWRlLCBwaWVjZVR5cGUgfTtcbiAgICB0aGlzLmxlZ2FsTW92ZXNGb3JTZWxlY3Rpb24gPSBnZXRMZWdhbERyb3BzRm9yUGllY2UodGhpcy5jdXJyZW50U3RhdGUsIHBpZWNlVHlwZSk7XG4gICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycsIDAuNik7XG4gIH1cblxuICBwcml2YXRlIG9uU2VsZWN0U3F1YXJlKHI6IG51bWJlciwgYzogbnVtYmVyKTogdm9pZCB7XG4gICAgLy8gMS4gQ2hlY2sgaWYgY2xpY2tpbmcgYSBsZWdhbCBkZXN0aW5hdGlvbiBmb3IgdGhlIGN1cnJlbnQgc2VsZWN0aW9uXG4gICAgY29uc3QgbWF0Y2hpbmcgPSB0aGlzLmxlZ2FsTW92ZXNGb3JTZWxlY3Rpb24uZmlsdGVyKChtKSA9PiBtLnRvUiA9PT0gciAmJiBtLnRvQyA9PT0gYyk7XG4gICAgaWYgKG1hdGNoaW5nLmxlbmd0aCA+IDApIHtcbiAgICAgIGlmIChtYXRjaGluZy5sZW5ndGggPT09IDIgJiYgbWF0Y2hpbmdbMF0ua2luZCA9PT0gJ21vdmUnICYmIG1hdGNoaW5nWzFdLmtpbmQgPT09ICdtb3ZlJykge1xuICAgICAgICBjb25zdCBwcm9tID0gbWF0Y2hpbmcuZmluZCgobSkgPT4gbS5raW5kID09PSAnbW92ZScgJiYgbS5wcm9tb3RlKSBhcyBCb2FyZE1vdmU7XG4gICAgICAgIGNvbnN0IHVucHJvbSA9IG1hdGNoaW5nLmZpbmQoKG0pID0+IG0ua2luZCA9PT0gJ21vdmUnICYmICFtLnByb21vdGUpIGFzIEJvYXJkTW92ZTtcbiAgICAgICAgdGhpcy5vcGVuUHJvbW90aW9uTW9kYWwocHJvbSwgdW5wcm9tKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgdGhpcy5jb21taXRNb3ZlKG1hdGNoaW5nWzBdLCB0cnVlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyAyLiBPdGhlcndpc2Ugc2VsZWN0IGN1cnJlbnQgdHVybidzIHBpZWNlIG9uIHRoZSBib2FyZFxuICAgIGNvbnN0IHBpZWNlID0gdGhpcy5jdXJyZW50U3RhdGUuZ3JpZFtyXVtjXTtcbiAgICBpZiAocGllY2UgJiYgcGllY2Uub3duZXIgPT09IHRoaXMuY3VycmVudFN0YXRlLnR1cm4pIHtcbiAgICAgIGlmICh0aGlzLnNlbGVjdGVkU3F1YXJlICYmIHRoaXMuc2VsZWN0ZWRTcXVhcmUuciA9PT0gciAmJiB0aGlzLnNlbGVjdGVkU3F1YXJlLmMgPT09IGMpIHtcbiAgICAgICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICAgICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJywgMC41KTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc2VsZWN0ZWRIYW5kID0gbnVsbDtcbiAgICAgICAgdGhpcy5zZWxlY3RlZFNxdWFyZSA9IHsgciwgYyB9O1xuICAgICAgICB0aGlzLmxlZ2FsTW92ZXNGb3JTZWxlY3Rpb24gPSBnZXRMZWdhbE1vdmVzRm9yU3F1YXJlKHRoaXMuY3VycmVudFN0YXRlLCByLCBjKTtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycsIDAuNik7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICB9XG5cbiAgcHJpdmF0ZSBvcGVuUHJvbW90aW9uTW9kYWwocHJvbW90ZTogQm9hcmRNb3ZlLCB1bnByb21vdGU6IEJvYXJkTW92ZSk6IHZvaWQge1xuICAgIHRoaXMucGVuZGluZ1Byb21vdGlvbk1vdmVzID0geyBwcm9tb3RlLCB1bnByb21vdGUgfTtcbiAgICBjb25zdCBwVHlwZSA9IHByb21vdGUucGllY2UudHlwZTtcbiAgICB0aGlzLnByb21vdGVZZXNLYW5qaS50ZXh0Q29udGVudCA9IFBJRUNFX0tBTkpJW3BUeXBlXS5wcm9tb3RlZCA/PyBQSUVDRV9LQU5KSVtwVHlwZV0ubm9ybWFsO1xuICAgIHRoaXMucHJvbW90ZU5vS2FuamkudGV4dENvbnRlbnQgPSBQSUVDRV9LQU5KSVtwVHlwZV0ubm9ybWFsO1xuICAgIGNvbnN0IGZ1bGwgPSBQSUVDRV9GVUxMX05BTUVbcFR5cGVdO1xuICAgIHRoaXMucHJvbW90ZURlc2MudGV4dENvbnRlbnQgPSBgJHtmdWxsLm5vcm1hbH1cdTMwOTIke2Z1bGwucHJvbW90ZWQgPz8gZnVsbC5ub3JtYWx9XHUzMDZCXHU2MjEwXHUzMDhBXHUzMDdFXHUzMDU5XHUzMDRCXHVGRjFGYDtcbiAgICB0aGlzLnByb21vdGVNb2RhbC5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRNb3ZlQW5pbWF0aW9uKG1vdmU6IE1vdmUpOiB2b2lkIHtcbiAgICBjb25zdCBkZXN0ID0gdGhpcy5yZW5kZXJlci5nZXRTcXVhcmVDZW50ZXIobW92ZS50b1IsIG1vdmUudG9DKTtcbiAgICBsZXQgZnJvbSA9IGRlc3Q7XG4gICAgY29uc3QgcGllY2UgPVxuICAgICAgbW92ZS5raW5kID09PSAnbW92ZSdcbiAgICAgICAgPyB7XG4gICAgICAgICAgICB0eXBlOiBtb3ZlLnBpZWNlLnR5cGUsXG4gICAgICAgICAgICBvd25lcjogbW92ZS5waWVjZS5vd25lcixcbiAgICAgICAgICAgIHByb21vdGVkOiBtb3ZlLnBpZWNlLnByb21vdGVkIHx8IG1vdmUucHJvbW90ZSxcbiAgICAgICAgICB9XG4gICAgICAgIDogeyB0eXBlOiBtb3ZlLnBpZWNlVHlwZSwgb3duZXI6IG1vdmUub3duZXIsIHByb21vdGVkOiBmYWxzZSB9O1xuXG4gICAgaWYgKG1vdmUua2luZCA9PT0gJ21vdmUnKSB7XG4gICAgICBmcm9tID0gdGhpcy5yZW5kZXJlci5nZXRTcXVhcmVDZW50ZXIobW92ZS5mcm9tUiwgbW92ZS5mcm9tQyk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGZyb20gPSB0aGlzLnJlbmRlcmVyLmdldEhhbmRTbG90Q2VudGVyKG1vdmUub3duZXIsIG1vdmUucGllY2VUeXBlKTtcbiAgICB9XG5cbiAgICB0aGlzLmFuaW1hdGlvbiA9IHtcbiAgICAgIHBpZWNlLFxuICAgICAgZnJvbVg6IGZyb20ueCxcbiAgICAgIGZyb21ZOiBmcm9tLnksXG4gICAgICB0b1g6IGRlc3QueCxcbiAgICAgIHRvWTogZGVzdC55LFxuICAgICAgdG9SOiBtb3ZlLnRvUixcbiAgICAgIHRvQzogbW92ZS50b0MsXG4gICAgICBlbGFwc2VkOiAwLFxuICAgICAgZHVyYXRpb246IDAuMTYsXG4gICAgfTtcbiAgfVxuXG4gIHByaXZhdGUgY29tbWl0TW92ZShtb3ZlOiBNb3ZlLCBhbmltYXRlOiBib29sZWFuKTogdm9pZCB7XG4gICAgdGhpcy5jYW5jZWxEZWVwU2VhcmNoKCk7XG5cbiAgICBjb25zdCBwcmV2U3RhdGUgPSB0aGlzLmN1cnJlbnRTdGF0ZTtcbiAgICBjb25zdCBuZXh0U3RhdGUgPSBhcHBseU1vdmUocHJldlN0YXRlLCBtb3ZlKTtcbiAgICBjb25zdCBub3RhdGlvbiA9IGZvcm1hdE1vdmVOb3RhdGlvbihtb3ZlLCBwcmV2U3RhdGUpO1xuXG4gICAgLy8gVHJ1bmNhdGUgcmVkbyBicmFuY2ggaWYgd2Ugd2VyZSBlYXJsaWVyIGluIGhpc3RvcnlcbiAgICBpZiAodGhpcy5oaXN0b3J5SW5kZXggPCB0aGlzLmhpc3RvcnkubGVuZ3RoIC0gMSkge1xuICAgICAgdGhpcy5oaXN0b3J5ID0gdGhpcy5oaXN0b3J5LnNsaWNlKDAsIHRoaXMuaGlzdG9yeUluZGV4ICsgMSk7XG4gICAgfVxuICAgIHRoaXMuaGlzdG9yeS5wdXNoKHsgc3RhdGU6IG5leHRTdGF0ZSwgbW92ZSwgbm90YXRpb24gfSk7XG4gICAgdGhpcy5oaXN0b3J5SW5kZXggPSB0aGlzLmhpc3RvcnkubGVuZ3RoIC0gMTtcblxuICAgIHRoaXMuY2xlYXJTZWxlY3Rpb24oKTtcbiAgICBpZiAoYW5pbWF0ZSkge1xuICAgICAgdGhpcy5zdGFydE1vdmVBbmltYXRpb24obW92ZSk7XG4gICAgfVxuXG4gICAgLy8gUGxheSBhcHByb3ByaWF0ZSB3b29kZW4gc291bmQgZWZmZWN0XG4gICAgY29uc3QgZ2l2ZXNDaGVjayA9IGlzSW5DaGVjayhuZXh0U3RhdGUuZ3JpZCwgbmV4dFN0YXRlLnR1cm4pO1xuICAgIGlmIChnaXZlc0NoZWNrKSB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2NoZWNrJywgMC45Mik7XG4gICAgfSBlbHNlIGlmIChtb3ZlLmtpbmQgPT09ICdtb3ZlJyAmJiBtb3ZlLnByb21vdGUpIHtcbiAgICAgIHRoaXMuc291bmQucGxheSgncHJvbW90ZScsIDAuODgpO1xuICAgIH0gZWxzZSBpZiAobW92ZS5raW5kID09PSAnbW92ZScgJiYgbW92ZS5jYXB0dXJlZCkge1xuICAgICAgdGhpcy5zb3VuZC5wbGF5KCdjYXB0dXJlJywgMC45KTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5zb3VuZC5wbGF5KCdwbGFjZScsIDAuODUpO1xuICAgIH1cblxuICAgIC8vIENoZWNrIGZvciBDaGVja21hdGUgKFx1OEE3MFx1MzA3RilcbiAgICBpZiAoaXNDaGVja21hdGUobmV4dFN0YXRlKSkge1xuICAgICAgY29uc3Qgd2luU2lkZSA9IHByZXZTdGF0ZS50dXJuO1xuICAgICAgY29uc3Qgd2luTmFtZSA9IHNpZGVMYWJlbCh3aW5TaWRlKTtcbiAgICAgIGNvbnN0IGlzUGxheWVyV2luID0gd2luU2lkZSA9PT0gdGhpcy5wbGF5ZXJTaWRlO1xuICAgICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgICAgdGhpcy5maW5pc2hNYXRjaCh3aW5TaWRlLCBgXHU4QTcwXHUzMDdGXHUzMDZCXHUzMDg4XHUzMDhBJHt3aW5OYW1lfVx1MzA2RVx1NTJERFx1NTIyOVx1MzA2N1x1MzA1OWApO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5maW5pc2hNYXRjaChcbiAgICAgICAgICB3aW5TaWRlLFxuICAgICAgICAgIGlzUGxheWVyV2luXG4gICAgICAgICAgICA/IGBcdTg5OEJcdTRFOEJcdUZGMDFcdThBNzBcdTMwN0ZcdTMwNkJcdTMwODhcdTMwOEEke3dpbk5hbWV9XHVGRjA4XHUzMDQyXHUzMDZBXHUzMDVGXHVGRjA5XHUzMDZFXHU1MkREXHU1MjI5XHUzMDY3XHUzMDU5YFxuICAgICAgICAgICAgOiBgXHU4QTcwXHUzMDdGXHUzMDZCXHUzMDg4XHUzMDhBJHt3aW5OYW1lfVx1RkYwOENQVVx1RkYwOVx1MzA2RVx1NTJERFx1NTIyOVx1MzA2N1x1MzA1OWAsXG4gICAgICAgICk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgIHRoaXMuY3B1VGhpbmtpbmcgPSBmYWxzZTtcbiAgICAgIGlmIChuZXh0U3RhdGUudHVybiAhPT0gdGhpcy5wbGF5ZXJTaWRlKSB7XG4gICAgICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc3RhcnREZWVwU2VhcmNoKHRydWUpO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICAvLyBTY2hlZHVsZSBDUFUgbW92ZSBpZiBpdCdzIENQVSdzIHR1cm5cbiAgICAgIGlmIChuZXh0U3RhdGUudHVybiA9PT0gdGhpcy5jcHVTaWRlKSB7XG4gICAgICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICAgICAgdGhpcy5jcHVUaGlua2luZyA9IHRydWU7XG4gICAgICAgIHRoaXMuY3B1RGVsYXlSZW1haW5pbmcgPSAwLjM2O1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5jcHVUaGlua2luZyA9IGZhbHNlO1xuICAgICAgICBpZiAodGhpcy5hZHZpY2VBY3RpdmUpIHtcbiAgICAgICAgICB0aGlzLnJlZnJlc2hDcHVNb2RlQWR2aWNlKCk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICB0aGlzLnN5bmNVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSByZWZyZXNoQ3B1TW9kZUFkdmljZSgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5jdXJyZW50U3RhdGUudHVybiAhPT0gdGhpcy5wbGF5ZXJTaWRlIHx8IHRoaXMuY3B1VGhpbmtpbmcpIHtcbiAgICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5hZHZpY2VNb3ZlcyA9IGNvbXB1dGVBZHZpY2VNb3Zlcyh0aGlzLmN1cnJlbnRTdGF0ZSwgdGhpcy5wbGF5ZXJTaWRlLCAzKTtcbiAgICBpZiAodGhpcy5hZHZpY2VNb3Zlcy5sZW5ndGggPiAwKSB7XG4gICAgICB0aGlzLmV2YWxTY29yZSA9IHRoaXMuYWR2aWNlTW92ZXNbMF0uc2NvcmU7XG4gICAgICB0aGlzLmlzTWF0ZUV2YWwgPSBCb29sZWFuKHRoaXMuYWR2aWNlTW92ZXNbMF0uaXNNYXRlKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGV4ZWN1dGVDcHVUdXJuKCk6IHZvaWQge1xuICAgIGlmIChcbiAgICAgIHRoaXMuc2NyZWVuICE9PSAncGxheWluZycgfHxcbiAgICAgIHRoaXMuZ2FtZU1vZGUgIT09ICdjcHUnIHx8XG4gICAgICB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuICE9PSB0aGlzLmNwdVNpZGVcbiAgICApIHtcbiAgICAgIHRoaXMuY3B1VGhpbmtpbmcgPSBmYWxzZTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgY29uc3QgbW92ZSA9IGNob29zZUNwdU1vdmUodGhpcy5jdXJyZW50U3RhdGUsIHRoaXMuZGlmZmljdWx0eSk7XG4gICAgdGhpcy5jcHVUaGlua2luZyA9IGZhbHNlO1xuICAgIGlmICghbW92ZSkge1xuICAgICAgdGhpcy5maW5pc2hNYXRjaChcbiAgICAgICAgdGhpcy5wbGF5ZXJTaWRlLFxuICAgICAgICBgJHtzaWRlTGFiZWwodGhpcy5jcHVTaWRlKX1cdTMwNkJcdTU0MDhcdTZDRDVcdTYyNEJcdTMwNENcdTMwNkFcdTMwNEZcdTMwMDEke3NpZGVMYWJlbCh0aGlzLnBsYXllclNpZGUpfVx1MzA2RVx1NTJERFx1NTIyOVx1MzA2N1x1MzA1OWAsXG4gICAgICApO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICB0aGlzLmNvbW1pdE1vdmUobW92ZSwgdHJ1ZSk7XG4gIH1cblxuICBwcml2YXRlIGZpbmlzaE1hdGNoKHdpbm5lcjogU2lkZSwgcmVhc29uOiBzdHJpbmcpOiB2b2lkIHtcbiAgICB0aGlzLndpbm5lciA9IHdpbm5lcjtcbiAgICB0aGlzLnJlc3VsdFJlYXNvbiA9IHJlYXNvbjtcbiAgICB0aGlzLmNwdVRoaW5raW5nID0gZmFsc2U7XG4gICAgdGhpcy5jcHVEZWxheVJlbWFpbmluZyA9IDA7XG4gICAgdGhpcy5jYW5jZWxEZWVwU2VhcmNoKCk7XG4gICAgdGhpcy5hZHZpY2VNb3ZlcyA9IFtdO1xuICAgIHRoaXMuc2NyZWVuID0gJ2dhbWVvdmVyJztcblxuICAgIGlmICh0aGlzLmdhbWVNb2RlID09PSAnY3B1Jykge1xuICAgICAgaWYgKHdpbm5lciA9PT0gdGhpcy5wbGF5ZXJTaWRlKSB7XG4gICAgICAgIHRoaXMuc2F2ZURhdGEud2luc1t0aGlzLmRpZmZpY3VsdHldICs9IDE7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnNhdmVEYXRhLmxvc3Nlc1t0aGlzLmRpZmZpY3VsdHldICs9IDE7XG4gICAgICB9XG4gICAgICBwZXJzaXN0U2F2ZURhdGEodGhpcy5zYXZlRGF0YSk7XG4gICAgfVxuXG4gICAgaWYgKHdpbm5lciA9PT0gdGhpcy5wbGF5ZXJTaWRlKSB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ3dpbicsIDAuODUpO1xuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLnNvdW5kLnBsYXkoJ2xvc2UnLCAwLjgyKTtcbiAgICB9XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgfVxuXG4gIHB1YmxpYyByZXNpZ24oKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc2NyZWVuICE9PSAncGxheWluZycpIHJldHVybjtcbiAgICBpZiAodGhpcy5nYW1lTW9kZSA9PT0gJ3N0cmF0ZWd5Jykge1xuICAgICAgY29uc3Qgd2lubmVyOiBTaWRlID0gb3Bwb25lbnQodGhpcy5jdXJyZW50U3RhdGUudHVybik7XG4gICAgICBjb25zdCBsb3NlckxhYmVsID0gc2lkZUxhYmVsKHRoaXMuY3VycmVudFN0YXRlLnR1cm4pO1xuICAgICAgdGhpcy5maW5pc2hNYXRjaCh3aW5uZXIsIGAke2xvc2VyTGFiZWx9XHUzMDRDXHU2Mjk1XHU0RTg2XHUzMDU3XHUzMDdFXHUzMDU3XHUzMDVGXHUzMDAyXHU2MzJGXHUzMDhBXHU4RkQ0XHUzMDhBXHUzMDY3XHU1QkZFXHU1QzQwXHUzMDkyXHU3OEJBXHU4QThEXHUzMDY3XHUzMDREXHUzMDdFXHUzMDU5YCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuZmluaXNoTWF0Y2godGhpcy5jcHVTaWRlLCAnXHU2Mjk1XHU0RTg2XHUzMDU3XHUzMDdFXHUzMDU3XHUzMDVGXHUzMDAyXHU2MzJGXHUzMDhBXHU4RkQ0XHUzMDhBXHUzMDY3XHU1QkZFXHU1QzQwXHUzMDkyXHU3OEJBXHU4QThEXHUzMDY3XHUzMDREXHUzMDdFXHUzMDU5Jyk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHVuZG8oKTogdm9pZCB7XG4gICAgaWYgKFxuICAgICAgdGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJyB8fFxuICAgICAgdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMgfHxcbiAgICAgIHRoaXMuaGlzdG9yeUluZGV4IDw9IHRoaXMubWluVW5kb0luZGV4XG4gICAgKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gQ2FuY2VsIHBlbmRpbmcgQ1BVIG1vdmUgb3IgZGVlcCBzZWFyY2hcbiAgICB0aGlzLmNwdVRoaW5raW5nID0gZmFsc2U7XG4gICAgdGhpcy5jcHVEZWxheVJlbWFpbmluZyA9IDA7XG4gICAgdGhpcy5jYW5jZWxEZWVwU2VhcmNoKCk7XG5cbiAgICBpZiAodGhpcy5nYW1lTW9kZSA9PT0gJ3N0cmF0ZWd5Jykge1xuICAgICAgLy8gSW4gU3RyYXRlZ3kgTW9kZSwgc3RlcCBiYWNrIDEgaGFsZi1tb3ZlIHNvIGJvdGggc2lkZXMgY2FuIGJlIGFkanVzdGVkIHByZWNpc2VseVxuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggPSBNYXRoLm1heCgwLCB0aGlzLmhpc3RvcnlJbmRleCAtIDEpO1xuICAgIH0gZWxzZSBpZiAodGhpcy5jdXJyZW50U3RhdGUudHVybiA9PT0gdGhpcy5wbGF5ZXJTaWRlICYmIHRoaXMuaGlzdG9yeUluZGV4IC0gMiA+PSB0aGlzLm1pblVuZG9JbmRleCkge1xuICAgICAgLy8gQ1BVIG1vZGU6IHN0ZXAgYmFjayAyIHBsaWVzIHRvIHBsYXllcidzIHByZXZpb3VzIHR1cm5cbiAgICAgIHRoaXMuaGlzdG9yeUluZGV4IC09IDI7XG4gICAgfSBlbHNlIHtcbiAgICAgIC8vIElmIENQVSB3YXMgdGhpbmtpbmcsIHN0ZXAgYmFjayAxIHBseSB0byBwbGF5ZXIncyB0dXJuXG4gICAgICB0aGlzLmhpc3RvcnlJbmRleCA9IE1hdGgubWF4KHRoaXMubWluVW5kb0luZGV4LCB0aGlzLmhpc3RvcnlJbmRleCAtIDEpO1xuICAgIH1cblxuICAgIHRoaXMuY2xlYXJTZWxlY3Rpb24oKTtcbiAgICB0aGlzLmFuaW1hdGlvbiA9IG51bGw7XG4gICAgdGhpcy5zb3VuZC5wbGF5KCdjbGljaycsIDAuNyk7XG5cbiAgICBpZiAodGhpcy5nYW1lTW9kZSA9PT0gJ3N0cmF0ZWd5Jykge1xuICAgICAgaWYgKHRoaXMuY3VycmVudFN0YXRlLnR1cm4gPT09IHRoaXMucGxheWVyU2lkZSkge1xuICAgICAgICB0aGlzLnN0YXJ0RGVlcFNlYXJjaChmYWxzZSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLmFkdmljZU1vdmVzID0gW107XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLmFkdmljZUFjdGl2ZSAmJiB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGUpIHtcbiAgICAgIHRoaXMucmVmcmVzaENwdU1vZGVBZHZpY2UoKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5hZHZpY2VNb3ZlcyA9IFtdO1xuICAgIH1cbiAgICB0aGlzLnN5bmNVSSgpO1xuICB9XG5cbiAgcHVibGljIHJlZG8oKTogdm9pZCB7XG4gICAgaWYgKFxuICAgICAgdGhpcy5zY3JlZW4gIT09ICdwbGF5aW5nJyB8fFxuICAgICAgdGhpcy5jcHVUaGlua2luZyB8fFxuICAgICAgdGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMgfHxcbiAgICAgIHRoaXMuaGlzdG9yeUluZGV4ID49IHRoaXMuaGlzdG9yeS5sZW5ndGggLSAxXG4gICAgKSB7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgdGhpcy5jYW5jZWxEZWVwU2VhcmNoKCk7XG5cbiAgICBpZiAodGhpcy5nYW1lTW9kZSA9PT0gJ3N0cmF0ZWd5Jykge1xuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggKz0gMTtcbiAgICB9IGVsc2UgaWYgKHRoaXMuaGlzdG9yeUluZGV4ICsgMiA8PSB0aGlzLmhpc3RvcnkubGVuZ3RoIC0gMSkge1xuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggKz0gMjtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggKz0gMTtcbiAgICB9XG5cbiAgICB0aGlzLmNsZWFyU2VsZWN0aW9uKCk7XG4gICAgdGhpcy5hbmltYXRpb24gPSBudWxsO1xuICAgIHRoaXMuc291bmQucGxheSgnY2xpY2snLCAwLjcpO1xuXG4gICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGUpIHtcbiAgICAgICAgdGhpcy5zdGFydERlZXBTZWFyY2goZmFsc2UpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5hZHZpY2VNb3ZlcyA9IFtdO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5jdXJyZW50U3RhdGUudHVybiA9PT0gdGhpcy5jcHVTaWRlKSB7XG4gICAgICB0aGlzLmNwdVRoaW5raW5nID0gdHJ1ZTtcbiAgICAgIHRoaXMuY3B1RGVsYXlSZW1haW5pbmcgPSAwLjM1O1xuICAgICAgdGhpcy5hZHZpY2VNb3ZlcyA9IFtdO1xuICAgIH0gZWxzZSBpZiAodGhpcy5hZHZpY2VBY3RpdmUpIHtcbiAgICAgIHRoaXMucmVmcmVzaENwdU1vZGVBZHZpY2UoKTtcbiAgICB9XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgfVxuXG4gIHB1YmxpYyB0b2dnbGVBZHZpY2UoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc2NyZWVuICE9PSAncGxheWluZycpIHJldHVybjtcbiAgICB0aGlzLmFkdmljZUFjdGl2ZSA9ICF0aGlzLmFkdmljZUFjdGl2ZTtcbiAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJywgMC43NSk7XG4gICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgIGlmIChcbiAgICAgICAgdGhpcy5hZHZpY2VBY3RpdmUgJiZcbiAgICAgICAgdGhpcy5jdXJyZW50U3RhdGUudHVybiA9PT0gdGhpcy5wbGF5ZXJTaWRlICYmXG4gICAgICAgICF0aGlzLmRlZXBTZWFyY2hpbmcgJiZcbiAgICAgICAgdGhpcy5hZHZpY2VNb3Zlcy5sZW5ndGggPT09IDBcbiAgICAgICkge1xuICAgICAgICB0aGlzLnN0YXJ0RGVlcFNlYXJjaChmYWxzZSk7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLmFkdmljZUFjdGl2ZSAmJiB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGUgJiYgIXRoaXMuY3B1VGhpbmtpbmcpIHtcbiAgICAgIHRoaXMucmVmcmVzaENwdU1vZGVBZHZpY2UoKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5hZHZpY2VNb3ZlcyA9IFtdO1xuICAgIH1cbiAgICB0aGlzLnN5bmNVSSgpO1xuICB9XG5cbiAgcHVibGljIHNldEF1dG9Nb3ZlKG9uOiBib29sZWFuKTogdm9pZCB7XG4gICAgdGhpcy5hdXRvTW92ZSA9IG9uO1xuICAgIHRoaXMuc2F2ZURhdGEuYXV0b01vdmUgPSBvbjtcbiAgICBwZXJzaXN0U2F2ZURhdGEodGhpcy5zYXZlRGF0YSk7XG5cbiAgICBpZiAoXG4gICAgICB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmXG4gICAgICB0aGlzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knICYmXG4gICAgICB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGVcbiAgICApIHtcbiAgICAgIGlmIChvbikge1xuICAgICAgICBpZiAodGhpcy5kZWVwU2VhcmNoICYmICF0aGlzLmRlZXBTZWFyY2guaXNEb25lKCkpIHtcbiAgICAgICAgICB0aGlzLnNob3VsZEF1dG9FeGVjdXRlID0gdHJ1ZTtcbiAgICAgICAgfSBlbHNlIGlmICh0aGlzLmFkdmljZU1vdmVzLmxlbmd0aCA+IDApIHtcbiAgICAgICAgICB0aGlzLmNvbW1pdE1vdmUodGhpcy5hZHZpY2VNb3Zlc1swXS5tb3ZlLCB0cnVlKTtcbiAgICAgICAgICByZXR1cm47XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5zdGFydERlZXBTZWFyY2godHJ1ZSk7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc2hvdWxkQXV0b0V4ZWN1dGUgPSBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgfVxuXG4gIHB1YmxpYyB0b2dnbGVBdXRvTW92ZSgpOiB2b2lkIHtcbiAgICB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJywgMC43NSk7XG4gICAgdGhpcy5zZXRBdXRvTW92ZSghdGhpcy5hdXRvTW92ZSk7XG4gIH1cblxuICBwdWJsaWMgZW50ZXJSZXBsYXkoKTogdm9pZCB7XG4gICAgdGhpcy5zY3JlZW4gPSAncmVwbGF5JztcbiAgICB0aGlzLmNhbmNlbERlZXBTZWFyY2goKTtcbiAgICB0aGlzLnJlcGxheUF1dG9QbGF5aW5nID0gZmFsc2U7XG4gICAgdGhpcy5yZXBsYXlUaW1lciA9IDA7XG4gICAgdGhpcy5jbGVhclNlbGVjdGlvbigpO1xuICAgIHRoaXMuYWR2aWNlTW92ZXMgPSBbXTtcbiAgICB0aGlzLnJlcGxheVNsaWRlci5tYXggPSBTdHJpbmcodGhpcy5oaXN0b3J5Lmxlbmd0aCAtIDEpO1xuICAgIHRoaXMucmVwbGF5U2xpZGVyLnZhbHVlID0gU3RyaW5nKHRoaXMuaGlzdG9yeUluZGV4KTtcbiAgICB0aGlzLnN5bmNVSSgpO1xuICB9XG5cbiAgcHVibGljIHNldFJlcGxheUluZGV4KGluZGV4OiBudW1iZXIsIHdpdGhTb3VuZCA9IGZhbHNlKTogdm9pZCB7XG4gICAgY29uc3QgY2xhbXBlZCA9IE1hdGgubWF4KDAsIE1hdGgubWluKHRoaXMuaGlzdG9yeS5sZW5ndGggLSAxLCBpbmRleCkpO1xuICAgIGlmIChjbGFtcGVkID09PSB0aGlzLmhpc3RvcnlJbmRleCkgcmV0dXJuO1xuICAgIGNvbnN0IHByZXZJZHggPSB0aGlzLmhpc3RvcnlJbmRleDtcbiAgICB0aGlzLmhpc3RvcnlJbmRleCA9IGNsYW1wZWQ7XG4gICAgdGhpcy5yZXBsYXlTbGlkZXIudmFsdWUgPSBTdHJpbmcoY2xhbXBlZCk7XG5cbiAgICBjb25zdCBlbnRyeSA9IHRoaXMuaGlzdG9yeVtjbGFtcGVkXTtcbiAgICBpZiAoY2xhbXBlZCA9PT0gcHJldklkeCArIDEgJiYgZW50cnkubW92ZSkge1xuICAgICAgdGhpcy5zdGFydE1vdmVBbmltYXRpb24oZW50cnkubW92ZSk7XG4gICAgICBpZiAod2l0aFNvdW5kKSB7XG4gICAgICAgIGNvbnN0IGNoayA9IGlzSW5DaGVjayhlbnRyeS5zdGF0ZS5ncmlkLCBlbnRyeS5zdGF0ZS50dXJuKTtcbiAgICAgICAgdGhpcy5zb3VuZC5wbGF5KFxuICAgICAgICAgIGNoayA/ICdjaGVjaycgOiBlbnRyeS5tb3ZlLmtpbmQgPT09ICdtb3ZlJyAmJiBlbnRyeS5tb3ZlLmNhcHR1cmVkID8gJ2NhcHR1cmUnIDogJ3BsYWNlJyxcbiAgICAgICAgICAwLjc1LFxuICAgICAgICApO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLmFuaW1hdGlvbiA9IG51bGw7XG4gICAgICBpZiAod2l0aFNvdW5kKSB0aGlzLnNvdW5kLnBsYXkoJ2NsaWNrJywgMC41KTtcbiAgICB9XG4gICAgdGhpcy5zeW5jVUkoKTtcbiAgfVxuXG4gIHB1YmxpYyB0b2dnbGVBdXRvUmVwbGF5KCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ3JlcGxheScpIHJldHVybjtcbiAgICBpZiAoIXRoaXMucmVwbGF5QXV0b1BsYXlpbmcgJiYgdGhpcy5oaXN0b3J5SW5kZXggPj0gdGhpcy5oaXN0b3J5Lmxlbmd0aCAtIDEpIHtcbiAgICAgIC8vIFJlc3RhcnQgZnJvbSBtb3ZlIDAgd2hlbiBwcmVzc2luZyBBdXRvLVBsYXkgYXQgdGhlIGVuZFxuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggPSAwO1xuICAgICAgdGhpcy5yZXBsYXlTbGlkZXIudmFsdWUgPSAnMCc7XG4gICAgICB0aGlzLmFuaW1hdGlvbiA9IG51bGw7XG4gICAgfVxuICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSAhdGhpcy5yZXBsYXlBdXRvUGxheWluZztcbiAgICB0aGlzLnJlcGxheVRpbWVyID0gMDtcbiAgICB0aGlzLnN5bmNVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBzeW5jQWR2aWNlUGFuZWwoKTogdm9pZCB7XG4gICAgY29uc3QgaXNQbGF5aW5nID0gdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJztcbiAgICBjb25zdCBpc1N0cmF0ZWd5ID0gdGhpcy5nYW1lTW9kZSA9PT0gJ3N0cmF0ZWd5JztcbiAgICBjb25zdCBpc1BsYXllclR1cm4gPSB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGU7XG5cbiAgICB0aGlzLmFkdmljZVBhbmVsLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFpc1BsYXlpbmcpO1xuICAgIGlmICghaXNQbGF5aW5nKSByZXR1cm47XG5cbiAgICB0aGlzLmFkdmljZVBhbmVsLmNsYXNzTGlzdC50b2dnbGUoJ21vZGUtc3RyYXRlZ3knLCBpc1N0cmF0ZWd5KTtcbiAgICB0aGlzLmFkdmljZVBhbmVsVGl0bGUuaW5uZXJIVE1MID0gaXNTdHJhdGVneVxuICAgICAgPyAnPHNwYW4gY2xhc3M9XCJibHVlLWRvdFwiPjwvc3Bhbj5cdTY1M0JcdTc1NjVcdTMwQTJcdTMwQzlcdTMwRDBcdTMwQTRcdTMwQjknXG4gICAgICA6ICc8c3BhbiBjbGFzcz1cImJsdWUtZG90XCI+PC9zcGFuPlx1MzBBMlx1MzBDOVx1MzBEMFx1MzBBNFx1MzBCOVx1NkIwNCc7XG5cbiAgICBjb25zdCBiZXN0ID0gdGhpcy5hZHZpY2VNb3Zlc1swXTtcbiAgICBjb25zdCBhbHQgPSB0aGlzLmFkdmljZU1vdmVzWzFdO1xuXG4gICAgLy8gRGV0ZXJtaW5lIHdoYXQgdG8gZGlzcGxheSBpbiB0aGUgcmlnaHQtc2lkZSBhZHZpY2UgcGFuZWxcbiAgICBpZiAoaXNTdHJhdGVneSAmJiAhaXNQbGF5ZXJUdXJuKSB7XG4gICAgICBjb25zdCBvcHBOYW1lID0gc2lkZUxhYmVsKG9wcG9uZW50KHRoaXMucGxheWVyU2lkZSkpO1xuICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy50ZXh0Q29udGVudCA9ICdcdTc2RjhcdTYyNEJcdTYyNEJcdTc1NkEnO1xuICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy5jbGFzc05hbWUgPSAnYWR2aWNlLXN0YXR1cyc7XG4gICAgICB0aGlzLmFkdmljZUNvbnRlbnQuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmFkdmljZUVtcHR5LmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgICAgdGhpcy5hZHZpY2VFbXB0eVRleHQudGV4dENvbnRlbnQgPSBgJHtvcHBOYW1lfVx1RkYwOFx1NzZGOFx1NjI0Qlx1RkYwOVx1MzA5Mlx1NjI0Qlx1NTJENVx1MzA2N1x1NTJENVx1MzA0Qlx1MzA1N1x1MzA2Nlx1MzA0Rlx1MzA2MFx1MzA1NVx1MzA0NFx1MzAwMlx1NzZFNFx1OTc2Mlx1MzA2OFx1NURFNlx1NTA3NFx1MzA2RVx1NjMwMVx1MzA2MVx1OTlEMlx1MzA5Mlx1NjRDRFx1NEY1Q1x1MzA2N1x1MzA0RFx1MzA3RVx1MzA1OVx1MzAwMmA7XG4gICAgICB0aGlzLmJ0bkFkdmljZVBhbmVsVG9nZ2xlLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICghaXNTdHJhdGVneSAmJiB0aGlzLmNwdVRoaW5raW5nKSB7XG4gICAgICBjb25zdCBvcHBOYW1lID0gc2lkZUxhYmVsKHRoaXMuY3B1U2lkZSk7XG4gICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLnRleHRDb250ZW50ID0gJ1x1NUY4NVx1NkE1Rlx1NEUyRCc7XG4gICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLmNsYXNzTmFtZSA9ICdhZHZpY2Utc3RhdHVzJztcbiAgICAgIHRoaXMuYWR2aWNlQ29udGVudC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIHRoaXMuYWR2aWNlRW1wdHkuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmFkdmljZUVtcHR5VGV4dC50ZXh0Q29udGVudCA9IGAke29wcE5hbWV9XHVGRjA4Q1BVXHVGRjA5XHUzMDRDXHU2MDFEXHU4MDAzXHU0RTJEXHUzMDY3XHUzMDU5XHUyMDI2YDtcbiAgICAgIHRoaXMuYnRuQWR2aWNlUGFuZWxUb2dnbGUuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKCFpc1N0cmF0ZWd5ICYmICF0aGlzLmFkdmljZUFjdGl2ZSkge1xuICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy50ZXh0Q29udGVudCA9ICdPRkYnO1xuICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy5jbGFzc05hbWUgPSAnYWR2aWNlLXN0YXR1cyc7XG4gICAgICB0aGlzLmFkdmljZUNvbnRlbnQuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmFkdmljZUVtcHR5LmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuICAgICAgdGhpcy5hZHZpY2VFbXB0eVRleHQudGV4dENvbnRlbnQgPSAnXHUzMDRBXHUzMDU5XHUzMDU5XHUzMDgxXHUzMDZFXHU2MjRCXHUzMDY4XHU3NDA2XHU3NTMxXHUzMDkyXHUzMDUzXHUzMDUzXHUzMDZCXHU4ODY4XHU3OTNBXHUzMDU3XHUzMDdFXHUzMDU5JztcbiAgICAgIHRoaXMuYnRuQWR2aWNlUGFuZWxUb2dnbGUuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKGlzU3RyYXRlZ3kgJiYgdGhpcy5kZWVwU2VhcmNoaW5nICYmICFiZXN0KSB7XG4gICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLnRleHRDb250ZW50ID0gYFx1ODlFM1x1Njc5MFx1NEUyRCBcdTZERjFcdTVFQTYke01hdGgubWF4KDEsIHRoaXMuc2VhcmNoRGVwdGgpfWA7XG4gICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLmNsYXNzTmFtZSA9ICdhZHZpY2Utc3RhdHVzIHRoaW5raW5nJztcbiAgICAgIHRoaXMuYWR2aWNlQ29udGVudC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIHRoaXMuYWR2aWNlRW1wdHkuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmFkdmljZUVtcHR5VGV4dC50ZXh0Q29udGVudCA9ICdcdTY3MDBcdTU1ODRcdTYyNEJcdTMwOTJcdTZERjFcdThBQURcdTMwN0ZcdTg5RTNcdTY3OTBcdTMwNTdcdTMwNjZcdTMwNDRcdTMwN0VcdTMwNTlcdTIwMjYnO1xuICAgICAgdGhpcy5idG5BZHZpY2VQYW5lbFRvZ2dsZS5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoYmVzdCkge1xuICAgICAgaWYgKGlzU3RyYXRlZ3kpIHtcbiAgICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy50ZXh0Q29udGVudCA9IHRoaXMuZGVlcFNlYXJjaGluZ1xuICAgICAgICAgID8gYFx1NkRGMVx1NUVBNiR7TWF0aC5tYXgoMSwgdGhpcy5zZWFyY2hEZXB0aCl9IFx1ODlFM1x1Njc5MFx1NEUyRGBcbiAgICAgICAgICA6IGBcdTZERjFcdTVFQTYke01hdGgubWF4KDEsIHRoaXMuc2VhcmNoRGVwdGgpfSBcdTVCOENcdTRFODZgO1xuICAgICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLmNsYXNzTmFtZSA9IHRoaXMuZGVlcFNlYXJjaGluZ1xuICAgICAgICAgID8gJ2FkdmljZS1zdGF0dXMgdGhpbmtpbmcnXG4gICAgICAgICAgOiAnYWR2aWNlLXN0YXR1cyBhY3RpdmUnO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5hZHZpY2VQYW5lbFN0YXR1cy50ZXh0Q29udGVudCA9ICdcdTg4NjhcdTc5M0FcdTRFMkQnO1xuICAgICAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLmNsYXNzTmFtZSA9ICdhZHZpY2Utc3RhdHVzIGFjdGl2ZSc7XG4gICAgICB9XG5cbiAgICAgIHRoaXMuYWR2aWNlRW1wdHkuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB0aGlzLmFkdmljZUNvbnRlbnQuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG5cbiAgICAgIGNvbnN0IG5vdGF0aW9uID0gYmVzdC5ub3RhdGlvbiA/PyBmb3JtYXRNb3ZlTm90YXRpb24oYmVzdC5tb3ZlLCB0aGlzLmN1cnJlbnRTdGF0ZSk7XG4gICAgICB0aGlzLmFkdmljZU1vdmVUZXh0LnRleHRDb250ZW50ID0gYFx1NjNBOFx1NTk2OCAke25vdGF0aW9ufWA7XG4gICAgICB0aGlzLmFkdmljZUV2YWxUZXh0LnRleHRDb250ZW50ID0gZm9ybWF0RXZhbExhYmVsKGJlc3Quc2NvcmUsIEJvb2xlYW4oYmVzdC5pc01hdGUpKTtcbiAgICAgIHRoaXMuYWR2aWNlUmVhc29uVGV4dC50ZXh0Q29udGVudCA9XG4gICAgICAgIGJlc3QucmVhc29uID8/ICdcdTVDNDBcdTk3NjJcdTMwOTJcdTY3MDlcdTUyMjlcdTMwNkJcdTkwMzJcdTMwODFcdTMwOEJcdTU5N0RcdTYyNEJcdTMwNjdcdTMwNTknO1xuXG4gICAgICBpZiAoYWx0KSB7XG4gICAgICAgIGNvbnN0IGFsdE5vdGF0aW9uID0gYWx0Lm5vdGF0aW9uID8/IGZvcm1hdE1vdmVOb3RhdGlvbihhbHQubW92ZSwgdGhpcy5jdXJyZW50U3RhdGUpO1xuICAgICAgICBjb25zdCBhbHRSZWFzb24gPSBhbHQucmVhc29uID8gYFx1RkYwOCR7YWx0LnJlYXNvbn1cdUZGMDlgIDogJyc7XG4gICAgICAgIHRoaXMuYWR2aWNlQWx0VGV4dC50ZXh0Q29udGVudCA9IGBcdTZCMjFcdTU1ODQgJHthbHROb3RhdGlvbn0ke2FsdFJlYXNvbn1gO1xuICAgICAgICB0aGlzLmFkdmljZUFsdFRleHQuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLmFkdmljZUFsdFRleHQuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gRmFsbGJhY2sgd2hlbiBubyBhZHZpY2UgYXZhaWxhYmxlIHlldFxuICAgIHRoaXMuYWR2aWNlUGFuZWxTdGF0dXMudGV4dENvbnRlbnQgPSAnXHU1Rjg1XHU2QTVGXHU0RTJEJztcbiAgICB0aGlzLmFkdmljZVBhbmVsU3RhdHVzLmNsYXNzTmFtZSA9ICdhZHZpY2Utc3RhdHVzJztcbiAgICB0aGlzLmFkdmljZUNvbnRlbnQuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgdGhpcy5hZHZpY2VFbXB0eS5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgICB0aGlzLmFkdmljZUVtcHR5VGV4dC50ZXh0Q29udGVudCA9ICdcdTUwMTlcdTg4RENcdTYyNEJcdTMwOTJcdTg5RTNcdTY3OTBcdTMwNTdcdTMwNjZcdTMwNDRcdTMwN0VcdTMwNTlcdTIwMjYnO1xuICAgIHRoaXMuYnRuQWR2aWNlUGFuZWxUb2dnbGUuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gIH1cblxuICBwcml2YXRlIHN5bmNVSSgpOiB2b2lkIHtcbiAgICBjb25zdCBpc1RpdGxlID0gdGhpcy5zY3JlZW4gPT09ICd0aXRsZSc7XG4gICAgY29uc3QgaXNQbGF5aW5nID0gdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJztcbiAgICBjb25zdCBpc0dhbWVPdmVyID0gdGhpcy5zY3JlZW4gPT09ICdnYW1lb3Zlcic7XG4gICAgY29uc3QgaXNSZXBsYXkgPSB0aGlzLnNjcmVlbiA9PT0gJ3JlcGxheSc7XG4gICAgY29uc3QgaXNTdHJhdGVneSA9IHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneSc7XG4gICAgY29uc3QgbXlTaWRlTmFtZSA9IHNpZGVMYWJlbCh0aGlzLnBsYXllclNpZGUpO1xuICAgIGNvbnN0IG9wcFNpZGVOYW1lID0gc2lkZUxhYmVsKG9wcG9uZW50KHRoaXMucGxheWVyU2lkZSkpO1xuXG4gICAgdGhpcy50aXRsZU92ZXJsYXkuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIWlzVGl0bGUpO1xuICAgIHRoaXMudG9wSHVkLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIGlzVGl0bGUpO1xuICAgIHRoaXMucGxheUJhci5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCAhaXNQbGF5aW5nKTtcbiAgICB0aGlzLnJlcGxheUJhci5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCAhaXNSZXBsYXkpO1xuICAgIHRoaXMucmVzdWx0TW9kYWwuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIWlzR2FtZU92ZXIpO1xuXG4gICAgLy8gUmVjb3JkIG9uIHRpdGxlIHNjcmVlblxuICAgIGNvbnN0IHRvdGFsV2lucyA9IHRoaXMuc2F2ZURhdGEud2lucy5lYXN5ICsgdGhpcy5zYXZlRGF0YS53aW5zLm5vcm1hbCArIHRoaXMuc2F2ZURhdGEud2lucy5oYXJkO1xuICAgIGNvbnN0IHRvdGFsTG9zc2VzID1cbiAgICAgIHRoaXMuc2F2ZURhdGEubG9zc2VzLmVhc3kgKyB0aGlzLnNhdmVEYXRhLmxvc3Nlcy5ub3JtYWwgKyB0aGlzLnNhdmVEYXRhLmxvc3Nlcy5oYXJkO1xuICAgIHRoaXMucmVjb3JkTGluZS50ZXh0Q29udGVudCA9IGBDUFVcdTVCRkVcdTYyMjZcdTkwMUFcdTdCOTdcdUZGMUEke3RvdGFsV2luc31cdTUyREQgJHt0b3RhbExvc3Nlc31cdTY1NTdgO1xuXG4gICAgLy8gVG9wIEhVRFxuICAgIGNvbnN0IHNpZGVCYWRnZSA9IHRoaXMucGxheWVyU2lkZSA9PT0gJ3NlbnRlJyA/ICdcdTUxNDhcdTY1M0InIDogJ1x1NUY4Q1x1NjUzQic7XG4gICAgdGhpcy5kaWZmUGlsbC50ZXh0Q29udGVudCA9IGlzU3RyYXRlZ3lcbiAgICAgID8gYFx1NjUzQlx1NzU2NVx1MzBGQiR7c2lkZUJhZGdlfWBcbiAgICAgIDogYCR7RElGRl9MQUJFTFNbdGhpcy5kaWZmaWN1bHR5XX1cdTMwRkIke3NpZGVCYWRnZX1gO1xuICAgIHRoaXMuZGlmZlBpbGwuY2xhc3NMaXN0LnRvZ2dsZSgnbW9kZS1zdHJhdGVneScsIGlzU3RyYXRlZ3kpO1xuICAgIHRoaXMuYnRuTXV0ZS50ZXh0Q29udGVudCA9IHRoaXMuc291bmQuaXNNdXRlZCgpID8gJ1x1OTdGMyBPRkYnIDogJ1x1OTdGMyBPTic7XG5cbiAgICBjb25zdCBlbnRyeSA9IHRoaXMuaGlzdG9yeVt0aGlzLmhpc3RvcnlJbmRleF07XG4gICAgdGhpcy5tb3ZlQ291bnRUZXh0LnRleHRDb250ZW50ID0gYCR7dGhpcy5oaXN0b3J5SW5kZXh9XHU2MjRCXHU3NkVFYDtcbiAgICB0aGlzLmxhc3RLaWZ1VGV4dC50ZXh0Q29udGVudCA9IGVudHJ5Lm1vdmUgPyBlbnRyeS5ub3RhdGlvbiA6ICcnO1xuXG4gICAgaWYgKGlzUmVwbGF5KSB7XG4gICAgICB0aGlzLnR1cm5QaWxsLnRleHRDb250ZW50ID0gJ1x1NjMyRlx1MzA4QVx1OEZENFx1MzA4QVx1MzBFMlx1MzBGQ1x1MzBDOSc7XG4gICAgICB0aGlzLnR1cm5QaWxsLmNsYXNzTmFtZSA9ICdodWQtcGlsbCB0dXJuLXNlbnRlJztcbiAgICB9IGVsc2UgaWYgKGlzU3RyYXRlZ3kpIHtcbiAgICAgIGlmICh0aGlzLmN1cnJlbnRTdGF0ZS50dXJuID09PSB0aGlzLnBsYXllclNpZGUpIHtcbiAgICAgICAgaWYgKHRoaXMuZGVlcFNlYXJjaGluZykge1xuICAgICAgICAgIHRoaXMudHVyblBpbGwudGV4dENvbnRlbnQgPSBgJHtteVNpZGVOYW1lfSBcdTYwMURcdTgwMDNcdTRFMkRcdTIwMjYgXHU2REYxXHU1RUE2JHtNYXRoLm1heCgxLCB0aGlzLnNlYXJjaERlcHRoKX1gO1xuICAgICAgICAgIHRoaXMudHVyblBpbGwuY2xhc3NOYW1lID0gJ2h1ZC1waWxsIHR1cm4tc2VudGUgdGhpbmtpbmctcHVsc2UnO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMudHVyblBpbGwudGV4dENvbnRlbnQgPSBgJHtteVNpZGVOYW1lfVx1RkYwOFx1ODFFQVx1NTIwNlx1MzBGQlx1NjUyRlx1NjNGNFx1RkYwOVx1MzA2RVx1NzU2QWA7XG4gICAgICAgICAgdGhpcy50dXJuUGlsbC5jbGFzc05hbWUgPSAnaHVkLXBpbGwgdHVybi1zZW50ZSc7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMudHVyblBpbGwudGV4dENvbnRlbnQgPSBgJHtvcHBTaWRlTmFtZX1cdUZGMDhcdTc2RjhcdTYyNEJcdTMwRkJcdTYyNEJcdTUyRDVcdUZGMDlcdTMwNkVcdTc1NkFgO1xuICAgICAgICB0aGlzLnR1cm5QaWxsLmNsYXNzTmFtZSA9ICdodWQtcGlsbCB0dXJuLWdvdGUnO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5jcHVUaGlua2luZykge1xuICAgICAgdGhpcy50dXJuUGlsbC50ZXh0Q29udGVudCA9IGAke29wcFNpZGVOYW1lfVx1RkYwOENQVVx1RkYwOVx1NjAxRFx1ODAwM1x1NEUyRFx1MjAyNmA7XG4gICAgICB0aGlzLnR1cm5QaWxsLmNsYXNzTmFtZSA9ICdodWQtcGlsbCB0dXJuLWdvdGUnO1xuICAgIH0gZWxzZSBpZiAodGhpcy5jdXJyZW50U3RhdGUudHVybiA9PT0gdGhpcy5wbGF5ZXJTaWRlKSB7XG4gICAgICB0aGlzLnR1cm5QaWxsLnRleHRDb250ZW50ID0gYCR7bXlTaWRlTmFtZX1cdUZGMDhcdTMwNDJcdTMwNkFcdTMwNUZcdUZGMDlcdTMwNkVcdTc1NkFgO1xuICAgICAgdGhpcy50dXJuUGlsbC5jbGFzc05hbWUgPSAnaHVkLXBpbGwgdHVybi1zZW50ZSc7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMudHVyblBpbGwudGV4dENvbnRlbnQgPSBgJHtvcHBTaWRlTmFtZX1cdUZGMDhDUFVcdUZGMDlcdTMwNkVcdTc1NkFgO1xuICAgICAgdGhpcy50dXJuUGlsbC5jbGFzc05hbWUgPSAnaHVkLXBpbGwgdHVybi1nb3RlJztcbiAgICB9XG5cbiAgICBjb25zdCBpbkNoZWNrID0gaXNJbkNoZWNrKHRoaXMuY3VycmVudFN0YXRlLmdyaWQsIHRoaXMuY3VycmVudFN0YXRlLnR1cm4pO1xuICAgIHRoaXMuY2hlY2tQaWxsLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFpbkNoZWNrIHx8IGlzVGl0bGUpO1xuXG4gICAgLy8gUGxheSBhY3Rpb24gYmFyIHN0YXRlc1xuICAgIHRoaXMuYnRuVW5kby5kaXNhYmxlZCA9XG4gICAgICB0aGlzLmhpc3RvcnlJbmRleCA8PSB0aGlzLm1pblVuZG9JbmRleCB8fCBCb29sZWFuKHRoaXMucGVuZGluZ1Byb21vdGlvbk1vdmVzKTtcbiAgICB0aGlzLmJ0blJlZG8uZGlzYWJsZWQgPVxuICAgICAgdGhpcy5oaXN0b3J5SW5kZXggPj0gdGhpcy5oaXN0b3J5Lmxlbmd0aCAtIDEgfHxcbiAgICAgIHRoaXMuY3B1VGhpbmtpbmcgfHxcbiAgICAgIEJvb2xlYW4odGhpcy5wZW5kaW5nUHJvbW90aW9uTW92ZXMpO1xuICAgIHRoaXMuYnRuQWR2aWNlLmNsYXNzTGlzdC50b2dnbGUoJ2FkdmljZS1hY3RpdmUnLCB0aGlzLmFkdmljZUFjdGl2ZSk7XG5cbiAgICB0aGlzLmJ0bkF1dG9Nb3ZlLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsICFpc1N0cmF0ZWd5KTtcbiAgICB0aGlzLmJ0bkF1dG9Nb3ZlLmNsYXNzTGlzdC50b2dnbGUoJ2F1dG8tYWN0aXZlJywgdGhpcy5hdXRvTW92ZSk7XG4gICAgdGhpcy5idG5BdXRvTW92ZS50ZXh0Q29udGVudCA9IHRoaXMuYXV0b01vdmUgPyAnXHUzMEFBXHUzMEZDXHUzMEM4XHU3OUZCXHU1MkQ1IE9OJyA6ICdcdTMwQUFcdTMwRkNcdTMwQzhcdTc5RkJcdTUyRDUgT0ZGJztcblxuICAgIC8vIFJpZ2h0LXNpZGUgQWR2aWNlIFBhbmVsXG4gICAgdGhpcy5zeW5jQWR2aWNlUGFuZWwoKTtcblxuICAgIC8vIFJlc3VsdCBtb2RhbFxuICAgIGlmIChpc0dhbWVPdmVyKSB7XG4gICAgICBjb25zdCBtb2RlTGFiZWwgPSBpc1N0cmF0ZWd5ID8gJ1x1NjUzQlx1NzU2NVx1MzBFMlx1MzBGQ1x1MzBDOScgOiBESUZGX0xBQkVMU1t0aGlzLmRpZmZpY3VsdHldO1xuICAgICAgdGhpcy5yZXN1bHRUaXRsZS50ZXh0Q29udGVudCA9XG4gICAgICAgIGlzU3RyYXRlZ3lcbiAgICAgICAgICA/IHRoaXMud2lubmVyID09PSAnc2VudGUnXG4gICAgICAgICAgICA/ICdcdTUxNDhcdTYyNEJcdTMwNkVcdTUyRERcdTUyMjlcdUZGMDEnXG4gICAgICAgICAgICA6ICdcdTVGOENcdTYyNEJcdTMwNkVcdTUyRERcdTUyMjlcdUZGMDEnXG4gICAgICAgICAgOiB0aGlzLndpbm5lciA9PT0gdGhpcy5wbGF5ZXJTaWRlXG4gICAgICAgICAgICA/ICdcdTUyRERcdTUyMjlcdUZGMDEnXG4gICAgICAgICAgICA6ICdcdTY1NTdcdTUzMTdcdTIwMjYnO1xuICAgICAgdGhpcy5yZXN1bHREZXNjLnRleHRDb250ZW50ID0gYCR7dGhpcy5yZXN1bHRSZWFzb259XHVGRjA4XHU1MTY4JHt0aGlzLmhpc3RvcnkubGVuZ3RoIC0gMX1cdTYyNEJcdTMwRkIke21vZGVMYWJlbH1cdUZGMDlgO1xuICAgIH1cblxuICAgIC8vIFJlcGxheSBiYXJcbiAgICBpZiAoaXNSZXBsYXkpIHtcbiAgICAgIGNvbnN0IG1heElkeCA9IHRoaXMuaGlzdG9yeS5sZW5ndGggLSAxO1xuICAgICAgdGhpcy5yZXBsYXlTbGlkZXIubWF4ID0gU3RyaW5nKG1heElkeCk7XG4gICAgICB0aGlzLnJlcGxheVNsaWRlci52YWx1ZSA9IFN0cmluZyh0aGlzLmhpc3RvcnlJbmRleCk7XG4gICAgICB0aGlzLnJlcGxheVN0YXR1cy50ZXh0Q29udGVudCA9IGAke3RoaXMuaGlzdG9yeUluZGV4fSAvICR7bWF4SWR4fVx1NjI0QmA7XG4gICAgICB0aGlzLmJ0blJlcGxheUF1dG8udGV4dENvbnRlbnQgPSB0aGlzLnJlcGxheUF1dG9QbGF5aW5nID8gJ1x1MjNGOCBcdTRFMDBcdTY2NDJcdTUwNUNcdTZCNjInIDogJ1x1MjVCNiBcdTMwQUFcdTMwRkNcdTMwQzhcdTUxOERcdTc1MUYnO1xuICAgICAgdGhpcy5idG5SZXBsYXlTcGVlZC50ZXh0Q29udGVudCA9IGBcdTkwMUZcdTVFQTYgJHt0aGlzLnJlcGxheVNwZWVkfXhgO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcG9sbEdhbWVwYWQobm93TXM6IG51bWJlcik6IHZvaWQge1xuICAgIGlmIChub3dNcyAtIHRoaXMubGFzdEdhbWVwYWRQb2xsIDwgMTYwKSByZXR1cm47XG4gICAgY29uc3QgcGFkcyA9IG5hdmlnYXRvci5nZXRHYW1lcGFkcyA/IG5hdmlnYXRvci5nZXRHYW1lcGFkcygpIDogW107XG4gICAgY29uc3QgcGFkID0gcGFkc1swXTtcbiAgICBpZiAoIXBhZCkgcmV0dXJuO1xuXG4gICAgY29uc3QgYXhYID0gcGFkLmF4ZXNbMF0gPz8gMDtcbiAgICBjb25zdCBheFkgPSBwYWQuYXhlc1sxXSA/PyAwO1xuICAgIGNvbnN0IGRVcCA9IHBhZC5idXR0b25zWzEyXT8ucHJlc3NlZCB8fCBheFkgPCAtMC41O1xuICAgIGNvbnN0IGREb3duID0gcGFkLmJ1dHRvbnNbMTNdPy5wcmVzc2VkIHx8IGF4WSA+IDAuNTtcbiAgICBjb25zdCBkTGVmdCA9IHBhZC5idXR0b25zWzE0XT8ucHJlc3NlZCB8fCBheFggPCAtMC41O1xuICAgIGNvbnN0IGRSaWdodCA9IHBhZC5idXR0b25zWzE1XT8ucHJlc3NlZCB8fCBheFggPiAwLjU7XG4gICAgY29uc3QgYnRuQSA9IHBhZC5idXR0b25zWzBdPy5wcmVzc2VkO1xuICAgIGNvbnN0IGJ0bkIgPSBwYWQuYnV0dG9uc1sxXT8ucHJlc3NlZDtcblxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJyAmJiBidG5BKSB7XG4gICAgICB0aGlzLmxhc3RHYW1lcGFkUG9sbCA9IG5vd01zO1xuICAgICAgaWYgKHRoaXMuZ2FtZU1vZGUgPT09ICdzdHJhdGVneScpIHtcbiAgICAgICAgdGhpcy5zdGFydFN0cmF0ZWd5TW9kZSh0aGlzLnBsYXllclNpZGUpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5zdGFydE1hdGNoKHRoaXMuZGlmZmljdWx0eSwgdGhpcy5wbGF5ZXJTaWRlKTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoXG4gICAgICB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmXG4gICAgICAhdGhpcy5jcHVUaGlua2luZyAmJlxuICAgICAgIXRoaXMucGVuZGluZ1Byb21vdGlvbk1vdmVzICYmXG4gICAgICB0aGlzLmlzSHVtYW5Db250cm9sbGVkVHVybigpXG4gICAgKSB7XG4gICAgICBjb25zdCBkaXJTaWduID0gdGhpcy5wbGF5ZXJTaWRlID09PSAnZ290ZScgPyAtMSA6IDE7XG4gICAgICBpZiAoZFVwIHx8IGREb3duIHx8IGRMZWZ0IHx8IGRSaWdodCkge1xuICAgICAgICB0aGlzLmxhc3RHYW1lcGFkUG9sbCA9IG5vd01zO1xuICAgICAgICBpZiAoIXRoaXMuY3Vyc29yKSB7XG4gICAgICAgICAgdGhpcy5jdXJzb3IgPSB0aGlzLnBsYXllclNpZGUgPT09ICdnb3RlJyA/IHsgcjogMiwgYzogNCB9IDogeyByOiA2LCBjOiA0IH07XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5jdXJzb3IgPSB7XG4gICAgICAgICAgcjogKHRoaXMuY3Vyc29yLnIgKyAoZERvd24gPyAxIDogZFVwID8gLTEgOiAwKSAqIGRpclNpZ24gKyA5KSAlIDksXG4gICAgICAgICAgYzogKHRoaXMuY3Vyc29yLmMgKyAoZFJpZ2h0ID8gMSA6IGRMZWZ0ID8gLTEgOiAwKSAqIGRpclNpZ24gKyA5KSAlIDksXG4gICAgICAgIH07XG4gICAgICB9IGVsc2UgaWYgKGJ0bkEgJiYgdGhpcy5jdXJzb3IpIHtcbiAgICAgICAgdGhpcy5sYXN0R2FtZXBhZFBvbGwgPSBub3dNcztcbiAgICAgICAgdGhpcy5vblNlbGVjdFNxdWFyZSh0aGlzLmN1cnNvci5yLCB0aGlzLmN1cnNvci5jKTtcbiAgICAgIH0gZWxzZSBpZiAoYnRuQikge1xuICAgICAgICB0aGlzLmxhc3RHYW1lcGFkUG9sbCA9IG5vd01zO1xuICAgICAgICB0aGlzLmNsZWFyU2VsZWN0aW9uKCk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHN0ZXAoZHQ6IG51bWJlcik6IHZvaWQge1xuICAgIGlmICh0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgIHRoaXMuZWxhcHNlZFRpbWUgKz0gZHQ7XG5cbiAgICBpZiAodGhpcy5hbmltYXRpb24pIHtcbiAgICAgIHRoaXMuYW5pbWF0aW9uLmVsYXBzZWQgKz0gZHQ7XG4gICAgICBpZiAodGhpcy5hbmltYXRpb24uZWxhcHNlZCA+PSB0aGlzLmFuaW1hdGlvbi5kdXJhdGlvbikge1xuICAgICAgICB0aGlzLmFuaW1hdGlvbiA9IG51bGw7XG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAncGxheWluZycgJiYgdGhpcy5nYW1lTW9kZSA9PT0gJ2NwdScgJiYgdGhpcy5jcHVUaGlua2luZykge1xuICAgICAgdGhpcy5jcHVEZWxheVJlbWFpbmluZyAtPSBkdDtcbiAgICAgIGlmICh0aGlzLmNwdURlbGF5UmVtYWluaW5nIDw9IDApIHtcbiAgICAgICAgdGhpcy5leGVjdXRlQ3B1VHVybigpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIENvb3BlcmF0aXZlIHRpbWUtc2xpY2VkIGRlZXAgc2VhcmNoIGluIFN0cmF0ZWd5IE1vZGUgKG5vbi1ibG9ja2luZyA2MGZwcylcbiAgICBpZiAoXG4gICAgICB0aGlzLnNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmXG4gICAgICB0aGlzLmdhbWVNb2RlID09PSAnc3RyYXRlZ3knICYmXG4gICAgICB0aGlzLmRlZXBTZWFyY2ggJiZcbiAgICAgICF0aGlzLmRlZXBTZWFyY2guaXNEb25lKCkgJiZcbiAgICAgICF0aGlzLnBlbmRpbmdQcm9tb3Rpb25Nb3Zlc1xuICAgICkge1xuICAgICAgY29uc3QgcHJvZyA9IHRoaXMuZGVlcFNlYXJjaC5zdGVwQ2h1bmsoMTQsIDc1MDApO1xuICAgICAgdGhpcy5hcHBseURlZXBTZWFyY2hQcm9ncmVzcyhwcm9nKTtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5zY3JlZW4gPT09ICdyZXBsYXknICYmIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcpIHtcbiAgICAgIGNvbnN0IGludGVydmFsID0gdGhpcy5yZXBsYXlTcGVlZCA9PT0gMiA/IDAuNDIgOiAwLjg1O1xuICAgICAgdGhpcy5yZXBsYXlUaW1lciArPSBkdDtcbiAgICAgIGlmICh0aGlzLnJlcGxheVRpbWVyID49IGludGVydmFsKSB7XG4gICAgICAgIHRoaXMucmVwbGF5VGltZXIgLT0gaW50ZXJ2YWw7XG4gICAgICAgIGlmICh0aGlzLmhpc3RvcnlJbmRleCA8IHRoaXMuaGlzdG9yeS5sZW5ndGggLSAxKSB7XG4gICAgICAgICAgdGhpcy5zZXRSZXBsYXlJbmRleCh0aGlzLmhpc3RvcnlJbmRleCArIDEsIHRydWUpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMucmVwbGF5QXV0b1BsYXlpbmcgPSBmYWxzZTtcbiAgICAgICAgICB0aGlzLnN5bmNVSSgpO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJGcmFtZSgpOiB2b2lkIHtcbiAgICAvLyBEZWR1cGxpY2F0ZSBsZWdhbCBkZXN0aW5hdGlvbiBzcXVhcmVzIGZvciB0aGUgdGhpbiByZWQgbGF5ZXJcbiAgICBjb25zdCBzZWVuID0gbmV3IFNldDxzdHJpbmc+KCk7XG4gICAgY29uc3QgbGVnYWxUYXJnZXRzOiB7IHI6IG51bWJlcjsgYzogbnVtYmVyIH1bXSA9IFtdO1xuICAgIGZvciAoY29uc3QgbSBvZiB0aGlzLmxlZ2FsTW92ZXNGb3JTZWxlY3Rpb24pIHtcbiAgICAgIGNvbnN0IGtleSA9IGAke20udG9SfSwke20udG9DfWA7XG4gICAgICBpZiAoIXNlZW4uaGFzKGtleSkpIHtcbiAgICAgICAgc2Vlbi5hZGQoa2V5KTtcbiAgICAgICAgbGVnYWxUYXJnZXRzLnB1c2goeyByOiBtLnRvUiwgYzogbS50b0MgfSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy5yZW5kZXJlci5yZW5kZXIoe1xuICAgICAgYm9hcmRTdGF0ZTogdGhpcy5jdXJyZW50U3RhdGUsXG4gICAgICBwbGF5ZXJTaWRlOiB0aGlzLnBsYXllclNpZGUsXG4gICAgICBzZWxlY3RlZFNxdWFyZTogdGhpcy5zZWxlY3RlZFNxdWFyZSxcbiAgICAgIHNlbGVjdGVkSGFuZDogdGhpcy5zZWxlY3RlZEhhbmQsXG4gICAgICBsZWdhbFRhcmdldHMsXG4gICAgICBhZHZpY2VNb3ZlczogdGhpcy5hZHZpY2VNb3ZlcyxcbiAgICAgIGFkdmljZUFjdGl2ZTogdGhpcy5hZHZpY2VBY3RpdmUgJiYgdGhpcy5zY3JlZW4gPT09ICdwbGF5aW5nJyxcbiAgICAgIGN1cnNvcjogdGhpcy5jdXJzb3IsXG4gICAgICBhbmltYXRpb246IHRoaXMuYW5pbWF0aW9uLFxuICAgICAgdGltZTogdGhpcy5lbGFwc2VkVGltZSxcbiAgICAgIGlzUmVwbGF5OiB0aGlzLnNjcmVlbiA9PT0gJ3JlcGxheScsXG4gICAgICBnYW1lTW9kZTogdGhpcy5nYW1lTW9kZSxcbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgbG9vcCA9IChub3dNczogbnVtYmVyKTogdm9pZCA9PiB7XG4gICAgY29uc3QgZHQgPSBNYXRoLm1pbigwLjEsIE1hdGgubWF4KDAsIChub3dNcyAtIHRoaXMubGFzdEZyYW1lTXMpIC8gMTAwMCkpO1xuICAgIHRoaXMubGFzdEZyYW1lTXMgPSBub3dNcztcblxuICAgIHRoaXMucG9sbEdhbWVwYWQobm93TXMpO1xuICAgIHRoaXMuc3RlcChkdCk7XG4gICAgdGhpcy5yZW5kZXJGcmFtZSgpO1xuXG4gICAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKHRoaXMubG9vcCk7XG4gIH07XG5cbiAgcHJpdmF0ZSBnZXRHYW1lSGFuZGxlU3RhdGUoKTogR2FtZUhhbmRsZVN0YXRlIHtcbiAgICBjb25zdCBiZXN0ID0gdGhpcy5hZHZpY2VNb3Zlc1swXTtcbiAgICByZXR1cm4ge1xuICAgICAgc2NyZWVuOiB0aGlzLnNjcmVlbixcbiAgICAgIG1vZGU6IHRoaXMuZ2FtZU1vZGUsXG4gICAgICBkaWZmaWN1bHR5OiB0aGlzLmRpZmZpY3VsdHksXG4gICAgICBwbGF5ZXJTaWRlOiB0aGlzLnBsYXllclNpZGUsXG4gICAgICB0dXJuOiB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuLFxuICAgICAgbW92ZUNvdW50OiB0aGlzLmhpc3RvcnlJbmRleCxcbiAgICAgIHdpbm5lcjogdGhpcy53aW5uZXIsXG4gICAgICBzY29yZTogdGhpcy5oaXN0b3J5SW5kZXgsXG4gICAgICBsaXZlczogdGhpcy53aW5uZXIgPT09IHRoaXMuY3B1U2lkZSA/IDAgOiAxLFxuICAgICAgcGxheWVyOiB0aGlzLmN1cnNvciA/IHsgcm93OiB0aGlzLmN1cnNvci5yLCBjb2w6IHRoaXMuY3Vyc29yLmMgfSA6IHsgcm93OiA4LCBjb2w6IDQgfSxcbiAgICAgIGlzQ2hlY2s6IGlzSW5DaGVjayh0aGlzLmN1cnJlbnRTdGF0ZS5ncmlkLCB0aGlzLmN1cnJlbnRTdGF0ZS50dXJuKSxcbiAgICAgIGFkdmljZUFjdGl2ZTogdGhpcy5hZHZpY2VBY3RpdmUsXG4gICAgICBhZHZpY2VDb3VudDogdGhpcy5hZHZpY2VNb3Zlcy5sZW5ndGgsXG4gICAgICBhZHZpY2VOb3RhdGlvbjogYmVzdD8ubm90YXRpb24gPz8gJycsXG4gICAgICBhZHZpY2VSZWFzb246IGJlc3Q/LnJlYXNvbiA/PyAnJyxcbiAgICAgIGhpc3RvcnlMZW5ndGg6IHRoaXMuaGlzdG9yeS5sZW5ndGgsXG4gICAgICBoaXN0b3J5SW5kZXg6IHRoaXMuaGlzdG9yeUluZGV4LFxuICAgICAgcmVwbGF5QXV0b1BsYXlpbmc6IHRoaXMucmVwbGF5QXV0b1BsYXlpbmcsXG4gICAgICBjcHVUaGlua2luZzogdGhpcy5jcHVUaGlua2luZyxcbiAgICAgIGF1dG9Nb3ZlOiB0aGlzLmF1dG9Nb3ZlLFxuICAgICAgZGVlcFNlYXJjaGluZzogdGhpcy5kZWVwU2VhcmNoaW5nLFxuICAgICAgc2VhcmNoRGVwdGg6IHRoaXMuc2VhcmNoRGVwdGgsXG4gICAgICBldmFsU2NvcmU6IHRoaXMuZXZhbFNjb3JlLFxuICAgIH07XG4gIH1cblxuICBwcml2YXRlIHJlZ2lzdGVyV2luZG93SGFuZGxlKCk6IHZvaWQge1xuICAgIGNvbnN0IHNlbGYgPSB0aGlzO1xuICAgIGNvbnN0IGhhbmRsZTogR2FtZUhhbmRsZSA9IHtcbiAgICAgIGdldCBzdGF0ZSgpIHtcbiAgICAgICAgcmV0dXJuIHNlbGYuZ2V0R2FtZUhhbmRsZVN0YXRlKCk7XG4gICAgICB9LFxuICAgICAgc2ltKHNlY29uZHM6IG51bWJlcikge1xuICAgICAgICBjb25zdCBzdGVwcyA9IE1hdGgubWF4KDEsIE1hdGgucm91bmQoc2Vjb25kcyAvIDAuMDE2KSk7XG4gICAgICAgIGNvbnN0IGR0ID0gc2Vjb25kcyAvIHN0ZXBzO1xuICAgICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHN0ZXBzOyBpKyspIHtcbiAgICAgICAgICBzZWxmLnN0ZXAoZHQpO1xuICAgICAgICB9XG4gICAgICAgIHNlbGYucmVuZGVyRnJhbWUoKTtcbiAgICAgIH0sXG4gICAgICBwYXVzZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSB0cnVlO1xuICAgICAgfSxcbiAgICAgIHJlc3VtZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSBmYWxzZTtcbiAgICAgIH0sXG4gICAgICBzZXRQbGF5ZXJTaWRlKHNpZGU6IFNpZGUpIHtcbiAgICAgICAgc2VsZi5zZXRQbGF5ZXJTaWRlKHNpZGUpO1xuICAgICAgfSxcbiAgICAgIHN0YXJ0TWF0Y2goZGlmZj86IERpZmZpY3VsdHksIHNpZGU/OiBTaWRlKSB7XG4gICAgICAgIHNlbGYuc3RhcnRNYXRjaChkaWZmLCBzaWRlKTtcbiAgICAgIH0sXG4gICAgICBzdGFydFN0cmF0ZWd5TW9kZShzaWRlPzogU2lkZSkge1xuICAgICAgICBzZWxmLnN0YXJ0U3RyYXRlZ3lNb2RlKHNpZGUpO1xuICAgICAgfSxcbiAgICAgIHJldHVyblRvVGl0bGUoKSB7XG4gICAgICAgIHNlbGYucmV0dXJuVG9UaXRsZSgpO1xuICAgICAgfSxcbiAgICAgIHRvZ2dsZUFkdmljZSgpIHtcbiAgICAgICAgc2VsZi50b2dnbGVBZHZpY2UoKTtcbiAgICAgIH0sXG4gICAgICB0b2dnbGVBdXRvTW92ZSgpIHtcbiAgICAgICAgc2VsZi50b2dnbGVBdXRvTW92ZSgpO1xuICAgICAgfSxcbiAgICAgIHNldEF1dG9Nb3ZlKG9uOiBib29sZWFuKSB7XG4gICAgICAgIHNlbGYuc2V0QXV0b01vdmUob24pO1xuICAgICAgfSxcbiAgICAgIHVuZG8oKSB7XG4gICAgICAgIHNlbGYudW5kbygpO1xuICAgICAgfSxcbiAgICAgIHJlZG8oKSB7XG4gICAgICAgIHNlbGYucmVkbygpO1xuICAgICAgfSxcbiAgICAgIGVudGVyUmVwbGF5KCkge1xuICAgICAgICBzZWxmLmVudGVyUmVwbGF5KCk7XG4gICAgICB9LFxuICAgICAgc2V0UmVwbGF5SW5kZXgoaW5kZXg6IG51bWJlcikge1xuICAgICAgICBzZWxmLnNldFJlcGxheUluZGV4KGluZGV4LCBmYWxzZSk7XG4gICAgICB9LFxuICAgICAgdG9nZ2xlQXV0b1JlcGxheSgpIHtcbiAgICAgICAgc2VsZi50b2dnbGVBdXRvUmVwbGF5KCk7XG4gICAgICB9LFxuICAgICAgcmVzaWduKCkge1xuICAgICAgICBzZWxmLnJlc2lnbigpO1xuICAgICAgfSxcbiAgICAgIG1ha2VQbGF5ZXJNb3ZlKGZyb21SOiBudW1iZXIsIGZyb21DOiBudW1iZXIsIHRvUjogbnVtYmVyLCB0b0M6IG51bWJlciwgcHJvbW90ZSA9IGZhbHNlKTogYm9vbGVhbiB7XG4gICAgICAgIGlmIChzZWxmLnNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8ICFzZWxmLmlzSHVtYW5Db250cm9sbGVkVHVybigpIHx8IHNlbGYuY3B1VGhpbmtpbmcpIHtcbiAgICAgICAgICByZXR1cm4gZmFsc2U7XG4gICAgICAgIH1cbiAgICAgICAgY29uc3QgbGVnYWwgPSBnZXRMZWdhbE1vdmVzRm9yU3F1YXJlKHNlbGYuY3VycmVudFN0YXRlLCBmcm9tUiwgZnJvbUMpO1xuICAgICAgICBjb25zdCBmb3VuZCA9XG4gICAgICAgICAgbGVnYWwuZmluZCgobSkgPT4gbS50b1IgPT09IHRvUiAmJiBtLnRvQyA9PT0gdG9DICYmIG0ucHJvbW90ZSA9PT0gcHJvbW90ZSkgPz9cbiAgICAgICAgICBsZWdhbC5maW5kKChtKSA9PiBtLnRvUiA9PT0gdG9SICYmIG0udG9DID09PSB0b0MpO1xuICAgICAgICBpZiAoIWZvdW5kKSByZXR1cm4gZmFsc2U7XG4gICAgICAgIHNlbGYuY29tbWl0TW92ZShmb3VuZCwgdHJ1ZSk7XG4gICAgICAgIHJldHVybiB0cnVlO1xuICAgICAgfSxcbiAgICB9O1xuICAgIHdpbmRvdy5nYW1lID0gaGFuZGxlO1xuICB9XG59XG5cbndpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdET01Db250ZW50TG9hZGVkJywgKCkgPT4ge1xuICBuZXcgU2hvZ2lHYW1lKCk7XG59KTtcbiJdLAogICJtYXBwaW5ncyI6ICI7O0FBU0EsTUFBTSxZQUFxQztBQUFBLElBQ3pDLE9BQU87QUFBQSxJQUNQLFNBQVM7QUFBQSxJQUNULFNBQVM7QUFBQSxJQUNULE9BQU87QUFBQSxJQUNQLE9BQU87QUFBQSxJQUNQLEtBQUs7QUFBQSxJQUNMLE1BQU07QUFBQSxFQUNSO0FBRUEsTUFBTSxXQUFXO0FBRVYsTUFBTSxlQUFOLE1BQW1CO0FBQUEsSUFDaEIsTUFBMkI7QUFBQSxJQUMzQixVQUFVLG9CQUFJLElBQTBCO0FBQUEsSUFDeEMsUUFBaUM7QUFBQSxJQUNqQyxRQUFRO0FBQUEsSUFDUixXQUFXO0FBQUEsSUFDWCxpQkFBaUI7QUFBQSxJQUVsQixVQUFtQjtBQUN4QixhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUEsSUFFTyxTQUFTLE1BQXFCO0FBQ25DLFdBQUssUUFBUTtBQUNiLFVBQUksS0FBSyxPQUFPO0FBQ2QsYUFBSyxNQUFNLFFBQVE7QUFDbkIsWUFBSSxDQUFDLFFBQVEsS0FBSyxZQUFZLEtBQUssTUFBTSxRQUFRO0FBQy9DLGVBQUssTUFBTSxLQUFLLEVBQUUsTUFBTSxNQUFNO0FBQUEsVUFBQyxDQUFDO0FBQUEsUUFDbEM7QUFBQSxNQUNGO0FBQUEsSUFDRjtBQUFBLElBRU8sYUFBc0I7QUFDM0IsV0FBSyxTQUFTLENBQUMsS0FBSyxLQUFLO0FBQ3pCLGFBQU8sS0FBSztBQUFBLElBQ2Q7QUFBQSxJQUVPLFNBQWU7QUFDcEIsVUFBSSxDQUFDLEtBQUssS0FBSztBQUNiLGNBQU0sV0FDSixPQUFPLGdCQUNOLE9BQW1FO0FBQ3RFLFlBQUksVUFBVTtBQUNaLGVBQUssTUFBTSxJQUFJLFNBQVM7QUFBQSxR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QUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2pDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUMvQjtBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsRUFDbkMsQ0FBQztBQUVELE1BQU0sV0FBVyxJQUFJLFdBQVc7QUFBQSxJQUM5QjtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFBRztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSztBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFDOUI7QUFBQSxJQUFHO0FBQUEsSUFBSTtBQUFBLElBQUs7QUFBQSxJQUFHO0FBQUEsSUFBSztBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSztBQUFBLElBQ2pDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSztBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxFQUNuQyxDQUFDO0FBRUQsTUFBTSxXQUFXLElBQUksV0FBVztBQUFBLElBQzlCO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUMvQjtBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBRztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSztBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFDakM7QUFBQSxJQUFLO0FBQUEsSUFBSTtBQUFBLElBQUc7QUFBQSxJQUFLO0FBQUEsSUFBRztBQUFBLElBQUs7QUFBQSxJQUFJO0FBQUEsSUFBRztBQUFBLEVBQ2xDLENBQUM7QUFFRCxNQUFNLGFBQWEsSUFBSSxXQUFXO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUNoQztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQy9CO0FBQUEsSUFBRztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUs7QUFBQSxJQUNoQztBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBRztBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFLO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEsSUFBSTtBQUFBLElBQUc7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSztBQUFBLElBQUk7QUFBQSxJQUNqQztBQUFBLElBQUs7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFHO0FBQUEsRUFDbEMsQ0FBQztBQUVELE1BQU0sWUFBWSxJQUFJLFdBQVc7QUFBQSxJQUMvQjtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFDaEM7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQUk7QUFBQSxJQUFJO0FBQUEsSUFBSTtBQUFBLElBQ2hDO0FBQUEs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S0FBSztBQUNILG9CQUFRLElBQUksR0FBRyxHQUFHLEtBQUssR0FBRyxHQUFHO0FBQzdCO0FBQUEsVUFDRixLQUFLO0FBQ0gscUJBQVMsSUFBSSxHQUFHLEdBQUcsS0FBSyxHQUFHLEdBQUc7QUFDOUI7QUFBQSxVQUNGLEtBQUs7QUFDSCxvQkFBUSxJQUFJLEdBQUcsR0FBRyxNQUFNLEdBQUcsSUFBSSxHQUFHO0FBQ2xDLG9CQUFRLElBQUksR0FBRyxHQUFHLE1BQU0sR0FBRyxHQUFHLEdBQUc7QUFDakM7QUFBQSxVQUNGLEtBQUs7QUFDSCxvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLElBQUksR0FBRztBQUM5QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLEdBQUcsR0FBRztBQUM3QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLEdBQUcsR0FBRztBQUM3QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxDQUFDLEtBQUssSUFBSSxHQUFHO0FBQy9CLG9CQUFRLElBQUksR0FBRyxHQUFHLENBQUMsS0FBSyxHQUFHLEdBQUc7QUFDOUI7QUFBQSxVQUNGLEtBQUs7QUFBQSxVQUNMLEtBQUs7QUFBQSxVQUNMLEtBQUs7QUFBQSxVQUNMLEtBQUs7QUFBQSxVQUNMLEtBQUs7QUFDSCxvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLElBQUksR0FBRztBQUM5QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLEdBQUcsR0FBRztBQUM3QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxLQUFLLEdBQUcsR0FBRztBQUM3QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxHQUFHLElBQUksR0FBRztBQUM1QixvQkFBUSxJQUFJLEdBQUcsR0FBRyxHQUFHLEdBQUcsR0FBRztBQUMzQixvQkFBUSxJQUFJLEdBQUcsR0FBRyxDQUFDLEtBQUssR0FBRyxHQUFHO0FBQzlCO0FBQUEsVUFDRixLQUFLO0FBQ0gscUJBQVMsSUFBSSxHQUFHLEdBQUcsSUFBSSxJQUFJLEdBQUc7QUFDOUIscUJBQVMsSUFBSSxHQUFHLEdBQUcsSUFBSSxHQUFHLEdBQUc7QUFDN0IscUJBQVMsSUFBSSxHQUFHLEdBQUcsR0FBRyxJQUFJLEdBQUc7QUFDN0IscUJBQVMsSUFBSSxHQUFHLEdBQUcsR0FBRyxHQUFHLEdBQUc7QUFDNUI7QUFBQSxVQUNGLEtBQUs7QUFDSCxxQkFBUyxJQUFJLEdBQUcsR0FBRyxJQUFJLEdBQUcsR0FBRztBQUM3QixxQkFBUyxJQUFJLEdBQUcsR0FBRyxHQUFHLEdBQUcsR0FBRztBQUM1QixxQkFBUyxJQUFJLEdBQUcsR0FBRyxHQUFHLElBQUksR0FBRztBQUM3QixxQkFBUyxJQUFJLEdBQUcsR0FBRyxHQUFHLEdBQUcsR0FBRztBQUM1QjtBQUFBLFVBQ0YsS0FBSztBQUNILHFCQUFTLElBQUksR0FBRyxHQUFHLElBQUksSUFBSSxHQUFHO0FBQzlCLHFCQUFTLElBQUksR0FBRyxHQUFHLElBQUksR0FBRyxHQUFHO0FBQzdCLHFCQUFTLElBQUksR0FBRyxHQUFHLEdBQUcsSUFBSSxHQUFHO0FBQzdCLHFCQUFTLElBQUksR0FBRyxHQUFHLEdBQUcsR0FBRyxHQUFHO0FBQzVCLG9CQUFRLElBQUksR0FBRyxHQUFHLElBQUksR0FBRyxHQUFHO0FBQzVCLG9CQUFRLElBQUksR0FBRyxHQUFHLEdBQUcsR0FBRyxHQUFHO0FBQzNCLG9CQUFRLElBQUksR0FBRyxHQUFHLEdBQUcsSUFBSSxHQUFHO0FBQzVCLG9CQUFRLElBQUksR0FBRyxHQUFHLEdBQUcsR0FBRyxHQUFHO0FBQzNCO0FBQUEsVUFDRixLQUFLO0FBQ0gscUJBQVMsSUFBSSxHQUFHLEdBQUcsSUFBSSxHQUFHLEdBQUc7QUFDN0IscUJBQVMsSUFBSSxHQUFHLEdBQUcsR0FBRyxHQUFHLEdBQUc7QUFDNUIscUJBQVMsSUFBSSxHQUFHLEdBQUcsR0FBRyxJQUFJLEdBQUc7QUFDN0IscUJBQVMsSUFBSSxHQUFHLEdBQUcsR0FBRyxHQUFHLEdBQUc7QUFDNUIsb0JBQVEsSUFBSSxHQUFHLEdBQUcsSUFBSSxJQUFJLEdBQUc7QUFDN0Isb0JBQVEsSUFBSSxHQUFHLEdBQUcsSUFBSSxHQUFHLEdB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
