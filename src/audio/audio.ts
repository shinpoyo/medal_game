// 効果音と BGM をすべて Web Audio で合成する（音声ファイルなし）。
export type MusicMode = 'off' | 'title' | 'normal' | 'fever' | 'jpc';

type Inst = 'bass' | 'ep' | 'bell' | 'saw' | 'pad' | 'kick' | 'snare' | 'hat' | 'ohat' | 'clap' | 'lead';

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

interface Pattern {
  bpm: number;
  bars: number;
  /** 16分音符ごとに鳴らす音 */
  step: (bar: number, s: number, loop: number) => [Inst, number, number, number][];
}

// コード（MIDI ノート）
const CH = {
  Fmaj7: [53, 57, 60, 64],
  Em7: [52, 55, 59, 62],
  Dm7: [50, 53, 57, 60],
  G7: [55, 59, 62, 65],
  F: [53, 57, 60],
  G: [55, 59, 62],
  Em: [52, 55, 59],
  Am: [57, 60, 64],
  C: [48, 52, 55],
};

const PENTA = [72, 74, 76, 79, 81, 84, 86, 88];

function hash(a: number, b: number) {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const PATTERNS: Record<Exclude<MusicMode, 'off'>, Pattern> = {
  // 落ち着いたラウンジ風（IV - iii - ii - V）
  normal: {
    bpm: 100,
    bars: 4,
    step: (bar, s, loop) => {
      const prog = [CH.Fmaj7, CH.Em7, CH.Dm7, CH.G7][bar];
      const out: [Inst, number, number, number][] = [];
      const root = prog[0] - 12;
      if (s === 0) out.push(['bass', root, 5, 0.9]);
      if (s === 6) out.push(['bass', root + 7, 2, 0.6]);
      if (s === 8) out.push(['bass', root + 12, 3, 0.7]);
      if (s === 14) out.push(['bass', root + (bar === 3 ? 1 : 7), 2, 0.55]);
      if (s === 2 || s === 10) for (const n of prog) out.push(['ep', n + 12, 3, s === 2 ? 0.5 : 0.38]);
      if (s % 2 === 0) out.push(['hat', 0, 1, s % 4 === 2 ? 0.5 : 0.28]);
      if (s === 0 || s === 8) out.push(['kick', 0, 1, 0.55]);
      if (s === 4 || s === 12) out.push(['snare', 0, 1, 0.3]);
      // ふわっとしたメロディ
      if ((s === 0 || s === 6 || s === 12) && hash(loop * 4 + bar, s) < 0.55) {
        const note = PENTA[Math.floor(hash(bar + loop * 7, s + 3) * PENTA.length)];
        out.push(['bell', note, 4, 0.32]);
      }
      return out;
    },
  },
  // 王道進行で明るく（IV - V - iii - vi）
  fever: {
    bpm: 136,
    bars: 4,
    step: (bar, s) => {
      const prog = [CH.F, CH.G, CH.Em, CH.Am][bar];
      const out: [Inst, number, number, number][] = [];
      const root = prog[0] - 12;
      if (s % 4 === 0) out.push(['kick', 0, 1, 0.9]);
      if (s % 4 === 2) out.push(['ohat', 0, 1, 0.45]);
      if (s === 4 || s === 12) out.push(['clap', 0, 1, 0.6]);
      if (s % 2 === 0) out.push(['bass', root + (s % 4 === 2 ? 12 : 0), 1, 0.75]);
      const arp = [0, 1, 2, 1];
      out.push(['saw', prog[arp[s % 4]] + 24 + (s >= 8 ? 0 : 0), 1, 0.4]);
      if (s === 0) for (const n of prog) out.push(['pad', n + 12, 16, 0.35]);
      const mel = [
        [76, 0, 79, 0, 81, 0, 79, 76, 77, 0, 76, 0, 74, 0, 72, 0],
        [74, 0, 77, 0, 79, 0, 77, 74, 76, 0, 74, 0, 71, 0, 67, 0],
        [76, 0, 79, 0, 83, 0, 81, 79, 76, 0, 79, 0, 81, 0, 79, 0],
        [81, 0, 79, 0, 76, 0, 79, 0, 81, 0, 0, 84, 0, 0, 0, 0],
      ][bar][s];
      if (mel) out.push(['lead', mel, 2, 0.42]);
      return out;
    },
  },
  // JPチャンス：どきどきする刻み
  jpc: {
    bpm: 128,
    bars: 2,
    step: (bar, s) => {
      const out: [Inst, number, number, number][] = [];
      out.push(['hat', 0, 1, s % 4 === 0 ? 0.6 : 0.3]);
      if (s % 4 === 0) out.push(['kick', 0, 1, 0.7]);
      if (s % 2 === 0) out.push(['bass', bar === 0 ? 38 : 39, 1, 0.7]);
      if (s === 0) out.push(['pad', bar === 0 ? 62 : 63, 16, 0.4]);
      if (s % 8 === 4) out.push(['saw', bar === 0 ? 74 : 75, 2, 0.35]);
      return out;
    },
  },
  // タイトル：静かな星空
  title: {
    bpm: 84,
    bars: 4,
    step: (bar, s, loop) => {
      const prog = [CH.Fmaj7, CH.Em7, CH.Dm7, CH.G7][bar];
      const out: [Inst, number, number, number][] = [];
      if (s === 0) for (const n of prog) out.push(['pad', n, 16, 0.28]);
      if (s === 0) out.push(['bass', prog[0] - 12, 14, 0.5]);
      if (s % 4 === 0 && hash(loop * 4 + bar, s) < 0.7) {
        out.push(['bell', PENTA[Math.floor(hash(bar, s + loop) * PENTA.length)], 6, 0.3]);
      }
      return out;
    },
  },
};

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private bgmBus!: GainNode;
  private comp!: DynamicsCompressorNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  private sfxVol = 0.85;
  private bgmVol = 0.55;
  private clinkTokens = 10;
  private lastClink = 0;
  private winCombo = 0;
  private lastWin = 0;
  private mode: MusicMode = 'off';
  private nextStepTime = 0;
  private stepIndex = 0;
  private loop = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pattern: Pattern | null = null;
  private wantMode: MusicMode = 'off';
  /** 転がる音（鳴らしっぱなしで、大きさだけ変える） */
  private roll: { gain: GainNode; pan: StereoPannerNode | null; hi: BiquadFilterNode } | null = null;

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** ユーザーの操作の中で呼ぶ（iOS の制限） */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.comp = ctx.createDynamicsCompressor();
      this.comp.threshold.value = -14;
      this.comp.knee.value = 10;
      this.comp.ratio.value = 5;
      this.comp.attack.value = 0.003;
      this.comp.release.value = 0.2;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.comp.connect(this.master).connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.bgmBus = ctx.createGain();
      this.sfxBus.connect(this.comp);
      this.bgmBus.connect(this.comp);
      this.applyVolumes();
      // 残響
      const conv = ctx.createConvolver();
      conv.buffer = this.makeImpulse(1.8);
      this.reverbSend = ctx.createGain();
      this.reverbSend.gain.value = 0.22;
      this.reverbSend.connect(conv).connect(this.comp);
      this.sfxBus.connect(this.reverbSend);
      // ノイズ
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.timer = setInterval(() => this.schedule(), 25);
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
    // iOS で無音を一度鳴らして確実に解放する
    const b = this.ctx.createBuffer(1, 1, 22050);
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.connect(this.ctx.destination);
    src.start(0);
    if (this.wantMode !== this.mode) this.setMusic(this.wantMode);
  }

  /** 片づけ（今は使っていないが、テストや再起動用） */
  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    void this.ctx?.close();
    this.ctx = null;
    this.roll = null;
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }

  setVolumes(bgm: number, sfx: number) {
    this.bgmVol = bgm;
    this.sfxVol = sfx;
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.sfxVol * this.sfxVol, t, 0.05);
    this.bgmBus.gain.setTargetAtTime(this.bgmVol * this.bgmVol * 0.5, t, 0.05);
  }

  private makeImpulse(sec: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return b;
  }

  // ------------------------------------------------------------------
  // 小さな部品

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private osc(type: OscillatorType, f: number, t: number, dur: number, peak: number, dest: AudioNode, attack = 0.003) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.min(f, ctx.sampleRate * 0.49), t);
    const g = ctx.createGain();
    this.env(g, t, peak, attack, dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + attack + dur + 0.05);
    return o;
  }

  private noiseBurst(t: number, dur: number, peak: number, dest: AudioNode, filter: BiquadFilterType, freq: number, q = 1) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.001, dur);
    src.connect(f).connect(g).connect(dest);
    const off = Math.random() * 0.5;
    src.start(t, off, dur + 0.05);
    return f;
  }

  private panned(pan: number): AudioNode {
    const ctx = this.ctx!;
    if (!ctx.createStereoPanner) return this.sfxBus;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.sfxBus);
    return p;
  }

  // ------------------------------------------------------------------
  // 効果音

  /** メダル同士・台にぶつかる音 */
  clink(strength: number, pan: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    this.clinkTokens = Math.min(14, this.clinkTokens + (now - this.lastClink) * 16);
    this.lastClink = now;
    if (this.clinkTokens < 1) return;
    this.clinkTokens -= 1;
    const t = now + Math.random() * 0.015;
    const v = Math.min(1, strength / 140) * 0.16 + 0.02;
    const dest = this.panned(pan);
    const f0 = 2300 + Math.random() * 1900;
    const ratios = [1, 2.76, 5.4, 8.93];
    const amps = [1, 0.55, 0.3, 0.16];
    const nyq = ctx.sampleRate * 0.45;
    for (let i = 0; i < 4; i++) {
      // 聞こえない高さ（ナイキスト周波数より上）は鳴らさない
      if (f0 * ratios[i] > nyq) break;
      this.osc('sine', f0 * ratios[i], t, (0.16 - i * 0.03) * (0.6 + Math.random() * 0.6), v * amps[i], dest, 0.001);
    }
    this.noiseBurst(t, 0.018, v * 0.6, dest, 'highpass', 6500);
  }

  /** レールにメダルを置く「チャッ」 */
  launch(pan: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const dest = this.panned(pan);
    this.noiseBurst(t, 0.03, 0.07, dest, 'highpass', 5200);
    this.osc('triangle', 1250 + Math.random() * 160, t, 0.05, 0.05, dest, 0.001);
    this.osc('sine', 3300 + Math.random() * 300, t + 0.012, 0.09, 0.025, dest, 0.001);
  }

  /** 転がっているメダルの「ころころ」。n は転がっている枚数（毎フレーム呼ぶ） */
  setRolling(n: number, pan: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    if (!this.roll) {
      if (n === 0) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const lo = ctx.createBiquadFilter();
      lo.type = 'bandpass';
      lo.frequency.value = 1150;
      lo.Q.value = 1.6;
      const hi = ctx.createBiquadFilter();
      hi.type = 'bandpass';
      hi.frequency.value = 3900;
      hi.Q.value = 5;
      // メダルのふちのぎざぎざで、音の大きさが細かくゆれる
      const trem = ctx.createGain();
      trem.gain.value = 0.6;
      const lfo = ctx.createOscillator();
      lfo.type = 'triangle';
      lfo.frequency.value = 17;
      const depth = ctx.createGain();
      depth.gain.value = 0.4;
      lfo.connect(depth).connect(trem.gain);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(lo).connect(trem);
      src.connect(hi).connect(trem);
      if (p) trem.connect(gain).connect(p).connect(this.sfxBus);
      else trem.connect(gain).connect(this.sfxBus);
      src.start();
      lfo.start();
      this.roll = { gain, pan: p, hi };
    }
    const v = n <= 0 ? 0 : 0.05 + 0.018 * Math.min(4, n);
    this.roll.gain.gain.setTargetAtTime(v, t, n > 0 ? 0.04 : 0.09);
    this.roll.pan?.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, pan)), t, 0.08);
  }

  coinWin(silver: boolean, pan: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    if (t - this.lastWin < 0.6) this.winCombo = Math.min(14, this.winCombo + 1);
    else this.winCombo = 0;
    this.lastWin = t;
    const dest = this.panned(pan);
    const step = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24][this.winCombo];
    const base = midi(84 + step);
    this.osc('sine', base, t, 0.32, 0.14, dest);
    this.osc('sine', base * 2.01, t, 0.18, 0.05, dest);
    this.osc('triangle', base * 1.5, t + 0.04, 0.22, 0.06, dest);
    if (silver) {
      this.osc('sine', base * 2, t + 0.07, 0.4, 0.12, dest);
      this.osc('sine', base * 3, t + 0.12, 0.4, 0.08, dest);
    }
  }

  lost(pan: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(260, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.18);
    const g = ctx.createGain();
    this.env(g, t, 0.09, 0.005, 0.2);
    o.connect(g).connect(this.panned(pan));
    o.start(t);
    o.stop(t + 0.3);
  }

  /**
   * STAR HOLE に入った：「ポンッ」と入って、星が液晶へのぼっていく「きらきらきら」。
   * rank は保留の色の強さ（0 白 〜 5 虹）、combo はつづけて入った数（1つごとに音が高くなる）
   */
  holeIn(accepted: boolean, rank: number, combo: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    // 入った瞬間：低い「ポンッ」と、鐘
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(170, t);
    o.frequency.exponentialRampToValueAtTime(620, t + 0.07);
    const g = ctx.createGain();
    this.env(g, t, 0.34, 0.002, 0.13);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.2);
    const up = Math.min(8, (combo - 1) * 2);
    for (const [n, v] of [
      [84, 0.12],
      [91, 0.08],
      [96, 0.06],
    ]) {
      this.osc('sine', midi(n + up), t + 0.03, 0.5, v, this.sfxBus, 0.002);
    }
    // 星がのぼっていく
    const f = this.noiseBurst(t + 0.08, 0.5, 0.05, this.sfxBus, 'bandpass', 900, 2.5);
    f.frequency.exponentialRampToValueAtTime(7000, t + 0.56);
    const scale = accepted ? [79, 81, 84, 86, 88, 91, 93, 96] : [79, 81, 84, 81, 79];
    const step = 0.46 / scale.length;
    scale.forEach((n, i) => {
      this.osc('triangle', midi(n + up), t + 0.09 + i * step, 0.11, 0.055, this.sfxBus);
      this.osc('sine', midi(n + up + 12), t + 0.09 + i * step, 0.08, 0.025, this.sfxBus);
    });
    if (rank >= 3) this.chime(t + 0.5, rank);
  }

  /** 星が着いて、保留がともる「ピン！」。k 番目ほど高い */
  holdLand(k: number, rank: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const n = [84, 88, 91, 96][Math.max(0, Math.min(3, k))];
    this.osc('sine', midi(n), t, 0.55, 0.16, this.sfxBus, 0.002);
    this.osc('sine', midi(n) * 2.76, t, 0.2, 0.04, this.sfxBus, 0.001);
    this.osc('triangle', midi(n + 12), t, 0.3, 0.06, this.sfxBus, 0.002);
    if (rank >= 2) this.osc('sine', midi(n + 7), t + 0.07, 0.5, 0.08, this.sfxBus);
  }

  /** もう少しで入るところだった：「コトン、ころっ」 */
  near() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const [at, f, v] of [
      [0, 880, 0.12],
      [0.09, 640, 0.09],
    ]) {
      const o = this.osc('triangle', f, t + at, 0.06, v, this.sfxBus, 0.001);
      o.frequency.exponentialRampToValueAtTime(f * 0.72, t + at + 0.06);
      this.noiseBurst(t + at, 0.015, v * 0.5, this.sfxBus, 'bandpass', 2600, 2);
    }
    const o = this.osc('sine', 720, t + 0.17, 0.2, 0.05, this.sfxBus, 0.01);
    o.frequency.exponentialRampToValueAtTime(430, t + 0.36);
  }

  /** 上段から下段へ落ちた「チリン」。n は続けて落ちた枚数で、ふえるほど高くなる */
  deckFall(n: number, pan: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    // ドレミソラを、1枚ごとに1つずつ上がる（3オクターブ目で止まる）
    const k = Math.max(0, Math.min(14, n - 3));
    const f = midi(72 + 12 * Math.floor(k / 5) + [0, 2, 4, 7, 9][k % 5]);
    const dest = this.panned(pan * 0.7);
    this.osc('sine', f, t, 0.18, 0.035 + k * 0.002, dest, 0.002);
    this.osc('triangle', f * 2, t, 0.07, 0.012, dest, 0.001);
  }

  /** 星なだれの始まり：「ゴゴッ」と、かけ下りてからのぼる「シャララララ」 */
  avalanche() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const f = this.noiseBurst(t, 0.7, 0.2, this.sfxBus, 'lowpass', 420);
    f.frequency.exponentialRampToValueAtTime(120, t + 0.7);
    [96, 93, 91, 88, 86, 84, 88, 91, 93, 96, 100, 103].forEach((n, i) => {
      this.osc('triangle', midi(n), t + i * 0.035, 0.16, 0.06, this.sfxBus);
      this.osc('sine', midi(n + 12), t + i * 0.035, 0.1, 0.02, this.sfxBus);
    });
  }

  /** 星なだれのボーナス：星が n 個、つぎつぎに降ってくる */
  starRain(n: number, delay: number, interval: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime + delay;
    for (let i = 0; i < Math.min(12, n); i++) {
      const tt = t + i * interval;
      const f = this.noiseBurst(tt, 0.2, 0.035, this.panned(Math.random() * 1.6 - 0.8), 'bandpass', 5200, 6);
      f.frequency.exponentialRampToValueAtTime(1800, tt + 0.2);
      this.osc('sine', midi(PENTA[(i * 3) % PENTA.length] + 12), tt + 0.12, 0.3, 0.045, this.sfxBus);
    }
  }

  /** 先読みの色がよいときの、きらっとした音 */
  private chime(t: number, rank: number) {
    const base = rank >= 5 ? 96 : rank >= 4 ? 93 : 91;
    for (let i = 0; i < 6; i++) this.osc('sine', midi(base + [0, 4, 7, 12, 7, 12][i]), t + i * 0.045, 0.35, 0.05, this.sfxBus);
  }

  /** 保留の色が変わる */
  holdChange(rank: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.3, 0.1, this.sfxBus, 'bandpass', 900, 4);
    f.frequency.exponentialRampToValueAtTime(6000, t + 0.3);
    [72, 79, 84, 88].forEach((n, i) => this.osc('square', midi(n + rank), t + 0.05 + i * 0.04, 0.12, 0.05, this.sfxBus));
    this.chime(t + 0.22, rank);
  }

  /** 流れ星予告：「ひゅーん、きらん」 */
  shootingStar(n: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.5, 0.08, this.panned(0.6), 'bandpass', 5000, 6);
    f.frequency.exponentialRampToValueAtTime(1200, t + 0.5);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(2400, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.45);
    const g = ctx.createGain();
    this.env(g, t, 0.05, 0.02, 0.45);
    o.connect(g).connect(this.panned(-0.3));
    o.start(t);
    o.stop(t + 0.55);
    this.osc('sine', midi(96 + n * 2), t + 0.45, 0.6, 0.06, this.sfxBus);
    this.osc('sine', midi(103 + n * 2), t + 0.5, 0.5, 0.03, this.sfxBus);
  }

  /** カットイン：「ジャキーン」。rank 1 青 〜 5 虹 */
  cutin(rank: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.22, 0.22, this.sfxBus, 'highpass', 1800);
    f.frequency.exponentialRampToValueAtTime(7000, t + 0.2);
    const root = 60 + rank * 2;
    for (const n of [0, 7, 12, 16]) this.brass(midi(root + n), t + 0.05, 0.45 + rank * 0.08, 0.045);
    this.osc('square', midi(root + 24), t + 0.05, 0.25, 0.05, this.sfxBus);
    if (rank >= 4) this.chime(t + 0.3, rank);
  }

  /** 大きな星が落ちてくる：「ドーン」 */
  gimmick() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    const g = ctx.createGain();
    this.env(g, t, 0.5, 0.004, 0.6);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.7);
    this.noiseBurst(t, 0.4, 0.25, this.sfxBus, 'lowpass', 900);
    this.osc('triangle', midi(84), t + 0.05, 0.5, 0.06, this.sfxBus);
    this.osc('triangle', midi(91), t + 0.1, 0.5, 0.05, this.sfxBus);
  }

  /** 台が虹色に光る：「キュイーン」 */
  premium() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const det of [0, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(300, t);
      o.frequency.exponentialRampToValueAtTime(2600, t + 0.55);
      o.detune.value = det * 10;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4000;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.08);
      g.gain.setValueAtTime(0.06, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      o.connect(lp).connect(g).connect(this.sfxBus);
      o.start(t);
      o.stop(t + 1.2);
    }
    this.chime(t + 0.55, 5);
  }

  spinStart() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const f = this.noiseBurst(t, 0.25, 0.06, this.sfxBus, 'bandpass', 600, 2);
    f.frequency.exponentialRampToValueAtTime(3000, t + 0.25);
  }

  reelStop(i: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 0.05, 0.16, this.sfxBus, 'lowpass', 1500);
    this.osc('square', [196, 220, 247][i] ?? 200, t, 0.06, 0.06, this.sfxBus);
  }

  /** リーチの種類で音を変える */
  reach(kind: 'normal' | 'comet' | 'nova') {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const long = kind === 'nova' ? 4.4 : kind === 'comet' ? 2.7 : 1.4;
    const n = kind === 'nova' ? 10 : kind === 'comet' ? 6 : 4;
    for (let i = 0; i < n; i++) {
      const f = i % 2 ? 660 : 880;
      this.osc('square', f * (kind === 'normal' ? 1 : 1 + i * 0.035), t + i * 0.13, 0.1, 0.07, this.sfxBus);
    }
    if (kind === 'comet') {
      // 流れ星が何度も横切る
      for (let i = 0; i < 4; i++) {
        const ft = this.noiseBurst(t + 0.4 + i * 0.55, 0.4, 0.05, this.panned(i % 2 ? 0.7 : -0.7), 'bandpass', 4500, 5);
        ft.frequency.exponentialRampToValueAtTime(1500, t + 0.8 + i * 0.55);
      }
    }
    if (kind === 'nova') {
      // 心臓の音
      for (let i = 0; i < 6; i++) {
        const bt = t + 0.6 + i * 0.62 - i * i * 0.012;
        for (const [d, v] of [[0, 0.32], [0.16, 0.22]] as [number, number][]) {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(90, bt + d);
          o.frequency.exponentialRampToValueAtTime(45, bt + d + 0.12);
          const g = ctx.createGain();
          this.env(g, bt + d, v, 0.004, 0.16);
          o.connect(g).connect(this.sfxBus);
          o.start(bt + d);
          o.stop(bt + d + 0.2);
        }
      }
    }
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(kind === 'normal' ? 440 : 880, t + long - 0.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + long);
    o.connect(lp).connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + long + 0.2);
  }

  /** 当たりのファンファーレ */
  win(level: 0 | 1 | 2) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const seqs = [
      [72, 76, 79, 84],
      [72, 76, 79, 84, 79, 84, 88],
      [72, 72, 72, 76, 79, 76, 79, 84, 88, 91, 96],
    ];
    const seq = seqs[level];
    const dt = level === 2 ? 0.1 : 0.075;
    seq.forEach((n, i) => {
      this.osc('square', midi(n), t + i * dt, 0.14, 0.06, this.sfxBus);
      this.osc('triangle', midi(n), t + i * dt, 0.2, 0.1, this.sfxBus);
    });
    if (level >= 1) {
      const end = t + seq.length * dt;
      for (const n of [60, 64, 67, 72]) this.brass(midi(n), end, level === 2 ? 1.2 : 0.6, 0.06);
    }
  }

  private brass(f: number, t: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.04);
    g.gain.setValueAtTime(peak, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, t);
    lp.frequency.linearRampToValueAtTime(3200, t + 0.08);
    lp.frequency.linearRampToValueAtTime(1600, t + dur);
    lp.connect(g).connect(this.sfxBus);
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  fever() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const chords = [
      [65, 69, 72],
      [67, 71, 74],
      [72, 76, 79, 84],
    ];
    chords.forEach((ch, i) => ch.forEach((n) => this.brass(midi(n), t + i * 0.22, i === 2 ? 1.3 : 0.2, 0.05)));
    this.win(2);
  }

  jpcTick(speed: number) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.osc('square', 1300 + speed * 40, t, 0.03, 0.045, this.sfxBus, 0.001);
  }

  jackpot() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.fever();
    // 鐘が降りそそぐ
    for (let i = 0; i < 40; i++) {
      const n = PENTA[Math.floor(Math.random() * PENTA.length)] + (Math.random() < 0.5 ? 12 : 0);
      this.osc('sine', midi(n), t + 0.6 + i * 0.07, 0.5, 0.05, this.sfxBus);
    }
  }

  levelUp() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    [72, 76, 79, 84, 88].forEach((n, i) => this.osc('triangle', midi(n), t + i * 0.06, 0.3, 0.09, this.sfxBus));
    this.osc('sine', midi(96), t + 0.3, 0.6, 0.06, this.sfxBus);
  }

  credit() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    for (let i = 0; i < 6; i++) this.osc('sine', midi(84 + (i % 3) * 4), t + i * 0.05, 0.12, 0.06, this.sfxBus);
  }

  button() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.osc('triangle', 880, t, 0.06, 0.08, this.sfxBus);
  }

  noCredit() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    this.osc('square', 140, t, 0.18, 0.05, this.sfxBus);
    this.osc('square', 120, t + 0.2, 0.22, 0.05, this.sfxBus);
  }

  ball() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    [60, 67, 72, 79, 84].forEach((n, i) => this.osc('triangle', midi(n), t + i * 0.08, 0.25, 0.1, this.sfxBus));
  }

  /** ボールの門がひらく：ためる音 → 「ドン！」 */
  portal(delay: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(80, t);
    o.frequency.exponentialRampToValueAtTime(1200, t + delay);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(5000, t + delay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + delay * 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.05);
    o.connect(lp).connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + delay + 0.1);
    const f = this.noiseBurst(t, delay, 0.05, this.sfxBus, 'bandpass', 300, 3);
    f.frequency.exponentialRampToValueAtTime(6000, t + delay);
    // 出てくる瞬間
    const b = ctx.createOscillator();
    b.type = 'sine';
    b.frequency.setValueAtTime(160, t + delay);
    b.frequency.exponentialRampToValueAtTime(40, t + delay + 0.6);
    const bg = ctx.createGain();
    this.env(bg, t + delay, 0.55, 0.004, 0.7);
    b.connect(bg).connect(this.sfxBus);
    b.start(t + delay);
    b.stop(t + delay + 0.8);
    this.noiseBurst(t + delay, 0.5, 0.25, this.sfxBus, 'lowpass', 1600);
    [72, 79, 84, 91].forEach((n, i) => this.osc('triangle', midi(n), t + delay + 0.05 + i * 0.06, 0.4, 0.08, this.sfxBus));
  }

  /** ボールが台に落ちた「ズシン」 */
  ballLand() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.35);
    const g = ctx.createGain();
    this.env(g, t, 0.45, 0.003, 0.4);
    o.connect(g).connect(this.sfxBus);
    o.start(t);
    o.stop(t + 0.5);
    this.noiseBurst(t, 0.2, 0.18, this.sfxBus, 'lowpass', 700);
  }

  /** ボールが落ちそうなときの鼓動 */
  heartbeat(strength: number) {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const [d, v] of [[0, 0.28], [0.17, 0.18]] as [number, number][]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(85, t + d);
      o.frequency.exponentialRampToValueAtTime(42, t + d + 0.12);
      const g = ctx.createGain();
      this.env(g, t + d, v * strength, 0.004, 0.16);
      o.connect(g).connect(this.sfxBus);
      o.start(t + d);
      o.stop(t + d + 0.2);
    }
  }

  /** ビンゴのルーレットが回る「タタタタッ」 */
  bingoRoll() {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    for (let i = 0; i < 10; i++) {
      const u = i / 10;
      const tt = t + (1 - (1 - u) * (1 - u)) * 0.6;
      this.osc('square', 1500 - i * 40, tt, 0.025, 0.035, this.sfxBus, 0.001);
    }
  }

  /** ビンゴのマスが開いた（hit：新しく光った） */
  bingoDraw(hit: boolean, reach: boolean) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    if (!hit) {
      this.osc('triangle', midi(76), t, 0.08, 0.04, this.sfxBus);
      return;
    }
    this.osc('sine', midi(88), t, 0.25, 0.08, this.sfxBus);
    this.osc('sine', midi(95), t + 0.06, 0.3, 0.06, this.sfxBus);
    if (reach) [84, 88, 91].forEach((n, i) => this.osc('square', midi(n), t + 0.15 + i * 0.07, 0.1, 0.04, this.sfxBus));
  }

  /** ビンゴの列がそろった */
  bingoLine(full: boolean) {
    if (!this.ready) return;
    const t = this.ctx!.currentTime;
    const seq = full ? [72, 76, 79, 84, 88, 91, 96, 100] : [79, 84, 88, 91];
    seq.forEach((n, i) => {
      this.osc('square', midi(n), t + i * 0.07, 0.14, 0.05, this.sfxBus);
      this.osc('triangle', midi(n), t + i * 0.07, 0.25, 0.09, this.sfxBus);
    });
    if (full) for (const n of [60, 64, 67, 72]) this.brass(midi(n), t + seq.length * 0.07, 1.1, 0.06);
  }

  /** 流星群：流れ星がたくさん落ちてくる */
  meteorShower() {
    if (!this.ready) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (let i = 0; i < 14; i++) {
      const tt = t + 0.6 + i * 0.22 + Math.random() * 0.1;
      const f = this.noiseBurst(tt, 0.35, 0.05, this.panned(Math.random() * 2 - 1), 'bandpass', 5000, 6);
      f.frequency.exponentialRampToValueAtTime(1300, tt + 0.35);
      const n = PENTA[Math.floor(Math.random() * PENTA.length)] + 12;
      this.osc('sine', midi(n), tt + 0.3, 0.4, 0.04, this.sfxBus);
    }
    this.win(1);
  }

  // ------------------------------------------------------------------
  // BGM

  setMusic(mode: MusicMode) {
    this.wantMode = mode;
    if (!this.ctx) return;
    if (mode === this.mode) return;
    this.mode = mode;
    this.pattern = mode === 'off' ? null : PATTERNS[mode];
    this.stepIndex = 0;
    this.loop = 0;
    this.nextStepTime = this.ctx.currentTime + 0.08;
  }

  private schedule() {
    const ctx = this.ctx;
    const p = this.pattern;
    if (!ctx || !p || ctx.state !== 'running') return;
    const stepDur = 60 / p.bpm / 4;
    const total = p.bars * 16;
    // 遅れすぎたら追いつく
    if (this.nextStepTime < ctx.currentTime - 0.2) this.nextStepTime = ctx.currentTime + 0.05;
    while (this.nextStepTime < ctx.currentTime + 0.12) {
      const bar = Math.floor(this.stepIndex / 16);
      const s = this.stepIndex % 16;
      // 少しハネる
      const swing = this.mode === 'normal' && s % 2 === 1 ? stepDur * 0.16 : 0;
      for (const [inst, note, len, vel] of p.step(bar, s, this.loop)) {
        this.play(inst, note, this.nextStepTime + swing, len * stepDur, vel);
      }
      this.nextStepTime += stepDur;
      this.stepIndex++;
      if (this.stepIndex >= total) {
        this.stepIndex = 0;
        this.loop++;
      }
    }
  }

  private play(inst: Inst, note: number, t: number, dur: number, vel: number) {
    const ctx = this.ctx!;
    const out = this.bgmBus;
    const f = midi(note);
    switch (inst) {
      case 'bass': {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.5 * vel, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.18 * vel, t + dur * 0.8);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.1);
        break;
      }
      case 'ep':
        this.osc('sine', f, t, 0.9, 0.12 * vel, out, 0.004);
        this.osc('sine', f * 2, t, 0.3, 0.03 * vel, out, 0.004);
        break;
      case 'bell':
        this.osc('sine', f, t, 1.4, 0.16 * vel, out, 0.005);
        this.osc('sine', f * 3.01, t, 0.5, 0.04 * vel, out, 0.005);
        this.osc('sine', f * 5.4, t, 0.25, 0.02 * vel, out, 0.002);
        break;
      case 'saw': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3200, t);
        lp.frequency.exponentialRampToValueAtTime(700, t + 0.14);
        const g = ctx.createGain();
        this.env(g, t, 0.09 * vel, 0.002, Math.max(0.1, dur));
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.2);
        break;
      }
      case 'lead': {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2600;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.08 * vel, t + 0.01);
        g.gain.setValueAtTime(0.07 * vel, t + dur * 0.8);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.1);
        break;
      }
      case 'pad': {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1300;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.05 * vel, t + 0.35);
        g.gain.setValueAtTime(0.05 * vel, t + dur * 0.85);
        g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.3);
        lp.connect(g).connect(out);
        for (const det of [-9, 9]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          o.connect(lp);
          o.start(t);
          o.stop(t + dur + 0.4);
        }
        break;
      }
      case 'kick': {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        const g = ctx.createGain();
        this.env(g, t, 0.55 * vel, 0.002, 0.24);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.3);
        break;
      }
      case 'snare':
        this.noiseBurst(t, 0.12, 0.16 * vel, out, 'bandpass', 1900, 0.8);
        this.osc('triangle', 190, t, 0.06, 0.1 * vel, out);
        break;
      case 'clap':
        for (let i = 0; i < 3; i++) this.noiseBurst(t + i * 0.012, 0.06 + i * 0.03, 0.2 * vel, out, 'bandpass', 1300, 1.2);
        break;
      case 'hat':
        this.noiseBurst(t, 0.03, 0.09 * vel, out, 'highpass', 7500);
        break;
      case 'ohat':
        this.noiseBurst(t, 0.14, 0.08 * vel, out, 'highpass', 7000);
        break;
    }
  }
}
