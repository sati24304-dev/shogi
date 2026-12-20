export type SfxName =
  | 'place'
  | 'capture'
  | 'promote'
  | 'check'
  | 'click'
  | 'win'
  | 'lose';

const SFX_FILES: Record<SfxName, string> = {
  place: 'assets/audio/koma_place.wav',
  capture: 'assets/audio/koma_capture.wav',
  promote: 'assets/audio/koma_promote.wav',
  check: 'assets/audio/koma_check.wav',
  click: 'assets/audio/ui_click.wav',
  win: 'assets/audio/match_win.wav',
  lose: 'assets/audio/match_lose.wav',
};

const BGM_FILE = 'assets/audio/bgm_shogi.mp3';

export class SoundManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SfxName, AudioBuffer>();
  private bgmEl: HTMLAudioElement | null = null;
  private muted = false;
  private unlocked = false;
  private loadingStarted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.bgmEl) {
      this.bgmEl.muted = mute;
      if (!mute && this.unlocked && this.bgmEl.paused) {
        this.bgmEl.play().catch(() => {});
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loadingStarted) {
      this.loadingStarted = true;
      this.preloadSfx();
      this.initBgm();
    }
    this.unlocked = true;
    if (this.bgmEl && !this.muted && this.bgmEl.paused) {
      this.bgmEl.play().catch(() => {});
    }
  }

  private initBgm(): void {
    const audio = new Audio(BGM_FILE);
    audio.loop = true;
    audio.volume = 0.24;
    audio.muted = this.muted;
    this.bgmEl = audio;
    if (!this.muted) {
      audio.play().catch(() => {});
    }
  }

  private preloadSfx(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    (Object.keys(SFX_FILES) as SfxName[]).forEach((name) => {
      fetch(SFX_FILES[name])
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject()))
        .then((buf) => ctx.decodeAudioData(buf))
        .then((decoded) => {
          this.buffers.set(name, decoded);
        })
        .catch(() => {});
    });
  }

  public play(name: SfxName, volume = 0.85): void {
    if (this.muted || !this.unlocked || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const buffer = this.buffers.get(name);
    if (!buffer) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      // Subtle natural pitch variance for wooden piece clacks
      if (name === 'place' || name === 'capture') {
        src.playbackRate.value = 0.96 + Math.random() * 0.08;
      }
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore transient playback errors
    }
  }
}
