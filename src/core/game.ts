// ゲームの進行（クレジット・スロット・フィーバー・JPチャンス・レベル）。
// 画面や音には触らず、起きたことを events に積むだけ。物理への命令は cmd で送る。
import {
  AVALANCHE,
  BALL_FULL_PAYOUT,
  BALL_RETURN,
  BALL_SIDE_BONUS,
  BINGO,
  COMBO_WINDOW,
  DAILY_BONUS,
  FEVER,
  FIRE_INTERVAL,
  FIRE_INTERVAL_FEVER,
  HOLD_FLIGHT,
  JP_BASE,
  JP_MAX,
  JP_PER_FULL_HOLE,
  JP_PER_LAUNCH,
  MAX_HOLDS,
  METEOR,
  ODDS_FEVER,
  ODDS_NORMAL,
  PAYOUT,
  PHYSICAL_PAYOUT_CAP,
  RESCUE_AMOUNT,
  RESCUE_BELOW,
  RESCUE_COOLDOWN,
  expToNext,
  levelReward,
  type Outcome,
} from './balance.ts';
import { pickSide, type Side } from './arm.ts';
import { BALL_DROP, BALL_INTRO, BALL_POCKET, COIN_VALUE, LIMITS } from './config.ts';
import { BINGO_FULL, drawBingo, type BingoDraw } from './bingo.ts';
import { planSpin, type CutinColor, type HoldColor, type SpinPlan } from './notice.ts';
import type { Rng } from './rng.ts';
import type { SaveData, Stats } from './save.ts';
import {
  JPC_SHOW,
  JPC_SHOW_JP,
  JPC_SPIN,
  drawJpc,
  isBigOutcome,
  makeSpin,
  spinTiming,
  type JpcResult,
  type SpinResult,
} from './slot.ts';
import type { SimCommand, SimEvent } from '../physics/protocol.ts';

/** 保留：入った瞬間に結果と予告を決めておく（先に決めるので、保留の色で期待度が分かる） */
export interface Hold {
  result: SpinResult;
  plan: SpinPlan;
}

/** 穴に入って、星になって液晶へ飛んでいる途中の保留 */
export interface IncomingHold {
  id: number;
  hold: Hold;
  /** 着くまでの秒数 */
  t: number;
}

/** 回転中に出す予告の合図 */
export interface SpinCue {
  t: number;
  kind: 'flash' | 'holdChange' | 'star' | 'cutin' | 'gimmick';
  n: number;
}

export interface ActiveSpin {
  id: number;
  result: SpinResult;
  plan: SpinPlan;
  cues: SpinCue[];
  cueIndex: number;
  t: number;
  stopAt: [number, number, number];
  end: number;
  stopped: [boolean, boolean, boolean];
  paid: boolean;
  fast: boolean;
  fever: boolean;
}

export interface ActiveJpc {
  t: number;
  spin: number;
  total: number;
  result: JpcResult;
  paid: boolean;
  amount: number;
}

export type CreditReason = 'coin' | 'jackpot' | 'level' | 'daily' | 'rescue' | 'refund';
export type PayoutSource = Outcome | 'jpc' | 'bingo';
export type BallReason = 'slot' | 'return' | 'start';

export type CoreEvent =
  | { e: 'launch'; x: number; side: Side }
  | { e: 'win'; kind: number; x: number; value: number }
  | { e: 'lost'; x: number }
  /**
   * スターホールに入った。accepted なら、星が液晶まで飛んで、着いたときに保留がともる（id はその保留、color は色）。
   * 保留がいっぱいなら、かわりに jp 枚がジャックポットに足される。combo はつづけて入った数
   */
  | { e: 'hole'; x: number; y: number; accepted: boolean; id: number; color: HoldColor | null; combo: number; jp: number }
  /** 飛んでいた星が着いて、保留がともった */
  | { e: 'holdLand'; index: number; color: HoldColor }
  /** もう少しで入るところだった */
  | { e: 'near'; x: number; y: number }
  /** 上段から下段へ落ちた。n は続けて落ちた枚数（AVALANCHE.min になったら、星なだれの始まり） */
  | { e: 'fall'; x: number; n: number }
  /** 星なだれが落ち着いた。n 枚落ちて、pay 枚が降ってくる */
  | { e: 'avalanche'; n: number; pay: number }
  | { e: 'holdChange'; from: HoldColor; to: HoldColor }
  | { e: 'notice'; kind: 'flash' | 'star' | 'gimmick'; n: number; spin: ActiveSpin }
  | { e: 'cutin'; color: CutinColor; spin: ActiveSpin }
  | { e: 'bingo'; draw: BingoDraw; pay: number }
  | { e: 'meteorShower'; source: 'slot' | 'bingo'; value: number }
  /** ボールがもうすぐ出てくる（delay 秒後に x,z の上から落ちる） */
  | { e: 'ballIncoming'; x: number; z: number; delay: number; reason: BallReason }
  | { e: 'spinStart'; spin: ActiveSpin }
  | { e: 'reelStop'; reel: number; spin: ActiveSpin }
  | { e: 'reach'; spin: ActiveSpin }
  | { e: 'spinResult'; spin: ActiveSpin; payout: number }
  | { e: 'payout'; amount: number; outcome: PayoutSource }
  | { e: 'credit'; amount: number; reason: CreditReason }
  | { e: 'feverStart' }
  | { e: 'feverExtend' }
  | { e: 'feverEnd'; won: number }
  | { e: 'jpcStart'; jpc: ActiveJpc }
  | { e: 'jpcResult'; jpc: ActiveJpc }
  | { e: 'jackpot'; amount: number }
  | { e: 'ballWin'; x: number; pocket: boolean }
  | { e: 'levelUp'; level: number; reward: number }
  | { e: 'noCredit' };

/** リーチが始まってから大きな星が落ちるまで・星が液晶の前にいる最短の時間（落ちる＋とどまる＋戻る）・カットインから中のリールが止まるまで */
const GIMMICK_AT = 0.3;
const GIMMICK_TIME = 1.95;
const CUTIN_LEAD = 1.55;

export class GameCore {
  credits: number;
  jpPool: number;
  level: number;
  exp: number;
  /** 保留（先頭から順に回る） */
  holdQueue: Hold[] = [];
  /** 穴に入って、液晶へ飛んでいる途中の保留（先頭から順に着く） */
  incoming: IncomingHold[] = [];
  /** スタービンゴの光っているマス（ビット） */
  bingo: number;
  /** 待っているJPチャンス（true = スーパー） */
  jpcQueue: boolean[] = [];
  stats: Stats;
  spin: ActiveSpin | null = null;
  jpc: ActiveJpc | null = null;
  fever = { active: false, left: 0, won: 0 };
  /** 台の上のボールの数（物理で予約中のものも含む） */
  balls = 0;
  /** 押しっぱなし */
  trigger = false;
  auto = false;
  /** 発射位置（-1〜1） */
  aim = 0;
  time = 0;
  events: CoreEvent[] = [];
  /** デバッグ用：次の保留の役・次のJPチャンスの止まる場所・次のビンゴのマス */
  debug: { outcome: Outcome | null; jpcPocket: number | null; bingoCell: number | null } = {
    outcome: null,
    jpcPocket: null,
    bingoCell: null,
  };
  /** 起動したときに台にのっていた分を含めた、払い出し予約 */
  private fireCd = 0;
  private noCreditCd = 0;
  private spinId = 0;
  private holdId = 0;
  private lastSide: Side = 1;
  private sentAim = 0;
  private combo = 0;
  private comboLeft = 0;
  /** 上段から続けて落ちている枚数と、途切れるまでの残り時間 */
  private slide = 0;
  private slideLeft = 0;
  private ballRespawns: number[] = [];
  private rng: Rng;
  private cmd: (c: SimCommand) => void;
  private launchRange: number;

  constructor(save: SaveData, rng: Rng, cmd: (c: SimCommand) => void, launchRange = 9.2) {
    this.rng = rng;
    this.cmd = cmd;
    this.launchRange = launchRange;
    this.credits = save.credits;
    this.jpPool = save.jpPool;
    this.level = save.level;
    this.exp = save.exp;
    this.bingo = save.bingo & BINGO_FULL;
    this.stats = { ...save.stats };
    for (let i = 0; i < Math.min(MAX_HOLDS, save.holds); i++) this.holdQueue.push(this.makeHold());
    for (let i = 0; i < save.jpcSuper; i++) this.jpcQueue.push(true);
    for (let i = 0; i < save.jpcQueue; i++) this.jpcQueue.push(false);
    if (save.feverLeft > 0) this.startFever(save.feverLeft);
  }

  /** 保留の数（飛んでいる途中のものも含む） */
  get holds(): number {
    return this.holdQueue.length + this.incoming.length;
  }

  /** 飛んでいる保留が、着いたときに何番目のランプになるか */
  holdSlot(id: number): number {
    const i = this.incoming.findIndex((h) => h.id === id);
    return Math.min(MAX_HOLDS - 1, this.holdQueue.length + Math.max(0, i));
  }

  private emit(ev: CoreEvent) {
    this.events.push(ev);
  }

  fireInterval(): number {
    return this.fever.active ? FIRE_INTERVAL_FEVER : FIRE_INTERVAL;
  }

  // ------------------------------------------------------------------
  // 毎フレーム

  update(dt: number) {
    this.time += dt;
    this.stats.playSec += dt;
    this.fireCd -= dt;
    this.noCreditCd -= dt;
    this.comboLeft -= dt;
    // レールの向きを、指に合わせて動かす
    const ax = this.aim * this.launchRange;
    if (Math.abs(ax - this.sentAim) > 0.02) {
      this.sentAim = ax;
      this.cmd({ c: 'aim', x: ax });
    }
    if ((this.trigger || this.auto) && this.fireCd <= 0) {
      if (this.launch()) this.fireCd = Math.max(this.fireCd, 0) + this.fireInterval();
      else if (this.auto && this.credits <= 0) this.auto = false;
    }
    if (this.fireCd < -0.05) this.fireCd = -0.05;

    if (this.fever.active) {
      this.fever.left -= dt;
      if (this.fever.left <= 0) this.endFever();
    }

    // 上段から落ちるのが途切れた
    if (this.slide > 0) {
      this.slideLeft -= dt;
      if (this.slideLeft <= 0) this.endSlide();
    }

    // ボールの戻り
    for (let i = this.ballRespawns.length - 1; i >= 0; i--) {
      this.ballRespawns[i] -= dt;
      if (this.ballRespawns[i] <= 0) {
        this.ballRespawns.splice(i, 1);
        this.spawnBall('return');
      }
    }

    // 飛んでいた星が着いたら、保留がともる
    for (const h of this.incoming) h.t -= dt;
    while (this.incoming.length && this.incoming[0].t <= 0) {
      const { hold } = this.incoming.shift()!;
      this.holdQueue.push(hold);
      this.emit({ e: 'holdLand', index: this.holdQueue.length - 1, color: hold.plan.firstColor });
    }

    if (this.jpc) {
      const j = this.jpc;
      j.t += dt;
      if (!j.paid && j.t >= j.spin) this.payJpc(j);
      if (j.t >= j.total) this.jpc = null;
      return; // JPチャンス中はスロットを止める
    }
    if (this.spin) {
      this.advanceSpin(this.spin, dt);
    } else if (this.jpcQueue.length > 0) {
      this.startJpc();
    } else if (this.holdQueue.length > 0) {
      this.startSpin();
    }
  }

  // ------------------------------------------------------------------
  // 発射

  /** タップした瞬間に1枚出す（連打にも反応する） */
  tap() {
    if (this.fireCd <= 0.08) {
      if (this.launch()) this.fireCd = this.fireInterval();
    }
  }

  launch(): boolean {
    if (this.credits < 1) {
      if (this.noCreditCd <= 0) {
        this.emit({ e: 'noCredit' });
        this.noCreditCd = 1.5;
      }
      return false;
    }
    this.credits--;
    this.stats.launched++;
    this.jpPool = Math.min(JP_MAX, this.jpPool + JP_PER_LAUNCH);
    const x = this.aim * this.launchRange;
    this.sentAim = x;
    const side = pickSide(x, this.lastSide);
    this.lastSide = side;
    this.cmd({ c: 'launch', x, side });
    this.emit({ e: 'launch', x, side });
    this.addExp(1);
    return true;
  }

  private addExp(n: number) {
    this.exp += n;
    while (this.exp >= expToNext(this.level)) {
      this.exp -= expToNext(this.level);
      this.level++;
      const reward = levelReward(this.level);
      this.addCredits(reward, 'level');
      this.emit({ e: 'levelUp', level: this.level, reward });
    }
  }

  private addCredits(n: number, reason: CreditReason) {
    if (n <= 0) return;
    this.credits += n;
    this.stats.credited += n;
    if (reason === 'daily' || reason === 'rescue' || reason === 'level') this.stats.bonus += n;
    if (this.credits > this.stats.maxCredits) this.stats.maxCredits = this.credits;
    if (reason !== 'coin') this.emit({ e: 'credit', amount: n, reason });
  }

  // ------------------------------------------------------------------
  // 物理からの知らせ

  onSim(events: readonly SimEvent[]) {
    for (const ev of events) {
      switch (ev.t) {
        case 'win': {
          const value = COIN_VALUE[ev.kind] ?? 1;
          this.stats.won++;
          this.addCredits(value, 'coin');
          if (this.fever.active) this.fever.won += value;
          this.emit({ e: 'win', kind: ev.kind, x: ev.x, value });
          break;
        }
        case 'lost':
          this.stats.lost++;
          this.emit({ e: 'lost', x: ev.x });
          break;
        case 'hole': {
          this.stats.holeIns++;
          this.combo = this.comboLeft > 0 ? this.combo + 1 : 1;
          this.comboLeft = COMBO_WINDOW;
          const accepted = this.holds < MAX_HOLDS;
          const id = ++this.holdId;
          let color: HoldColor | null = null;
          let jp = 0;
          if (accepted) {
            const hold = this.makeHold();
            this.incoming.push({ id, hold, t: HOLD_FLIGHT });
            color = hold.plan.firstColor;
          } else {
            jp = JP_PER_FULL_HOLE;
            this.jpPool = Math.min(JP_MAX, this.jpPool + jp);
          }
          this.emit({ e: 'hole', x: ev.x, y: ev.y, accepted, id, color, combo: this.combo, jp });
          // 保留がいっぱいでも、ビンゴのチャンスはある
          if (this.debug.bingoCell !== null || this.rng() < BINGO.drawP) this.bingoDraw();
          break;
        }
        case 'near':
          this.emit({ e: 'near', x: ev.x, y: ev.y });
          break;
        case 'fall':
          this.slide++;
          this.slideLeft = AVALANCHE.gap;
          this.emit({ e: 'fall', x: ev.x, n: this.slide });
          break;
        case 'ballWin': {
          const pocket = Math.abs(ev.x) < BALL_POCKET.halfW;
          if (pocket) {
            this.stats.ballsWon++;
            this.jpcQueue.push(false);
          } else {
            this.payout(BALL_SIDE_BONUS, 'ball');
          }
          this.emit({ e: 'ballWin', x: ev.x, pocket });
          // いつものボール（1個）はリフトで戻ってくる。スロットで増えたボールは戻らない
          if (this.balls > 1) this.balls--;
          else this.ballRespawns.push(BALL_RETURN);
          break;
        }
        case 'escape':
          if (ev.ball) this.ballRespawns.push(1);
          else this.addCredits(COIN_VALUE[ev.kind] ?? 1, 'refund');
          break;
      }
    }
  }

  // ------------------------------------------------------------------
  // スロット

  /** 保留を作る（役と予告をここで決める） */
  private makeHold(forced?: Outcome): Hold {
    const result = makeSpin(this.rng, this.fever.active ? ODDS_FEVER : ODDS_NORMAL, forced ?? this.debug.outcome ?? undefined);
    this.debug.outcome = null;
    return { result, plan: planSpin(this.rng, result) };
  }

  /** 保留を1つ足す（デバッグ・テスト用） */
  addHold(forced?: Outcome): boolean {
    if (this.holds >= MAX_HOLDS) return false;
    this.holdQueue.push(this.makeHold(forced));
    return true;
  }

  private buildCues(result: SpinResult, plan: SpinPlan, stopAt: [number, number, number]): SpinCue[] {
    const cues: SpinCue[] = [];
    // 左のリールが止まるまでに、保留変化と流れ星を見せる
    const base = stopAt[0];
    if (plan.flash) cues.push({ t: 0, kind: 'flash', n: 0 });
    if (plan.firstColor !== plan.color) cues.push({ t: base * 0.4, kind: 'holdChange', n: 0 });
    for (let k = 0; k < plan.stars; k++) cues.push({ t: base * (0.6 + 0.35 * k), kind: 'star', n: k + 1 });
    if (result.reach !== 'none') {
      const reachAt = stopAt[2];
      if (plan.gimmick) cues.push({ t: reachAt + GIMMICK_AT, kind: 'gimmick', n: 0 });
      if (plan.cutin !== 'none') {
        const lead = result.reach === 'normal' ? 0.85 : CUTIN_LEAD;
        cues.push({ t: Math.max(reachAt + 0.35, stopAt[1] - lead), kind: 'cutin', n: 0 });
      }
    }
    return cues.sort((a, b) => a.t - b.t);
  }

  private startSpin() {
    const hold = this.holdQueue.shift()!;
    this.stats.spins++;
    const fever = this.fever.active;
    const result = hold.result;
    const fast = this.holdQueue.length >= MAX_HOLDS - 1;
    const timing = spinTiming(result, fast);
    // 大きな星とカットインが両方あるときは、重ならないように中のリールを長く回す
    if (hold.plan.gimmick && hold.plan.cutin !== 'none' && result.reach !== 'none' && result.reach !== 'normal') {
      const need = timing.stopAt[2] + GIMMICK_AT + GIMMICK_TIME + CUTIN_LEAD;
      if (timing.stopAt[1] < need) {
        const add = need - timing.stopAt[1];
        timing.stopAt[1] += add;
        timing.end += add;
      }
    }
    const spin: ActiveSpin = {
      id: ++this.spinId,
      result,
      plan: hold.plan,
      cues: this.buildCues(result, hold.plan, timing.stopAt),
      cueIndex: 0,
      t: 0,
      stopAt: timing.stopAt,
      end: timing.end,
      stopped: [false, false, false],
      paid: false,
      fast,
      fever,
    };
    this.spin = spin;
    this.emit({ e: 'spinStart', spin });
  }

  private advanceSpin(s: ActiveSpin, dt: number) {
    s.t += dt;
    while (s.cueIndex < s.cues.length && s.cues[s.cueIndex].t <= s.t) {
      const c = s.cues[s.cueIndex++];
      if (c.kind === 'holdChange') this.emit({ e: 'holdChange', from: s.plan.firstColor, to: s.plan.color });
      else if (c.kind === 'cutin') this.emit({ e: 'cutin', color: s.plan.cutin, spin: s });
      else this.emit({ e: 'notice', kind: c.kind, n: c.n, spin: s });
    }
    for (const i of [0, 2, 1]) {
      if (!s.stopped[i] && s.t >= s.stopAt[i]) {
        s.stopped[i] = true;
        this.emit({ e: 'reelStop', reel: i, spin: s });
        if (i === 2 && s.result.reach !== 'none') this.emit({ e: 'reach', spin: s });
      }
    }
    if (!s.paid && s.stopped[0] && s.stopped[1] && s.stopped[2]) {
      s.paid = true;
      const payout = this.resolveOutcome(s.result.outcome);
      this.emit({ e: 'spinResult', spin: s, payout });
    }
    if (s.t >= s.end) this.spin = null;
  }

  /** 役の効果を出す。戻り値は払い出し枚数 */
  private resolveOutcome(o: Outcome): number {
    if (o === 'lose') return 0;
    this.stats.slotWins++;
    let pay = PAYOUT[o];
    switch (o) {
      case 'ball':
        if (this.balls < LIMITS.maxBalls) {
          this.balls++;
          this.spawnBall('slot');
        } else {
          pay = BALL_FULL_PAYOUT;
        }
        break;
      case 'meteor':
        this.meteorShower('slot');
        break;
      case 'fever':
        this.startFever(FEVER.duration);
        break;
      case 'jpc':
        this.jpcQueue.push(true);
        break;
    }
    this.payout(pay, o);
    return pay;
  }

  /** 払い出し：台の上（プッシャーの上）に物理のメダルとして落とす */
  payout(amount: number, outcome: PayoutSource) {
    if (amount <= 0) return;
    let rest = amount;
    // 大きい払い出しは銀メダル（5枚分）を混ぜて、落とす枚数をおさえる
    let silver = 0;
    if (amount >= 15) silver = Math.floor((amount - 10) / 5);
    let gold = amount - silver * 5;
    while (gold + silver > PHYSICAL_PAYOUT_CAP && gold > 5) gold--;
    rest = amount - gold - silver * 5;
    this.cmd({ c: 'payout', n: gold + silver, silver });
    if (rest > 0) this.addCredits(rest, 'jackpot');
    this.emit({ e: 'payout', amount, outcome });
  }

  // ------------------------------------------------------------------
  // ボール・流星群・ビンゴ

  /** ボールを出す。演出のために少し待ってから、台の上の空中から落とす */
  spawnBall(reason: BallReason) {
    const x = (this.rng() * 2 - 1) * BALL_DROP.xRange;
    const z = BALL_DROP.z0 + this.rng() * (BALL_DROP.z1 - BALL_DROP.z0);
    const delay = reason === 'start' ? 0.4 : BALL_INTRO;
    this.cmd({ c: 'ball', x, z, delay });
    this.emit({ e: 'ballIncoming', x, z, delay, reason });
  }

  /** 流星群：メダルを流れ星のように降らせる */
  meteorShower(source: 'slot' | 'bingo') {
    const n = METEOR.gold + METEOR.silver;
    this.stats.meteors++;
    this.cmd({ c: 'rain', n, interval: METEOR.interval, silver: METEOR.silver, delay: METEOR.delay });
    this.emit({ e: 'meteorShower', source, value: METEOR.gold + METEOR.silver * 5 });
  }

  /** タイトル画面の間（台は動いているが、ゲームの時間は進まない）：上段から落ちた枚数をためない */
  idle() {
    this.slide = 0;
  }

  /** 上段から落ちるのが途切れたとき：たくさん落ちていたら「星なだれ」 */
  private endSlide() {
    const n = this.slide;
    this.slide = 0;
    if (n < AVALANCHE.min) return;
    const pay = Math.floor(n * AVALANCHE.rate);
    this.stats.avalanches++;
    this.stats.bestAvalanche = Math.max(this.stats.bestAvalanche, n);
    this.cmd({ c: 'rain', n: pay, interval: AVALANCHE.interval, delay: AVALANCHE.delay });
    this.emit({ e: 'avalanche', n, pay });
  }

  private bingoDraw() {
    const forced = this.debug.bingoCell ?? undefined;
    this.debug.bingoCell = null;
    const d = drawBingo(this.bingo, this.rng, forced);
    this.bingo = d.after;
    let pay = d.lines.length * BINGO.linePay;
    this.stats.bingoLines += d.lines.length;
    if (d.full) {
      pay += BINGO.fullBonus;
      this.stats.bingoFull++;
      this.bingo = 0;
    }
    this.emit({ e: 'bingo', draw: d, pay });
    if (pay > 0) this.payout(pay, 'bingo');
    if (d.full) this.meteorShower('bingo');
  }

  // ------------------------------------------------------------------
  // フィーバー

  private startFever(duration: number) {
    if (this.fever.active) {
      this.fever.left += FEVER.extend;
      this.cmd({ c: 'rain', n: FEVER.rainExtend, interval: 0.6 });
      this.emit({ e: 'feverExtend' });
      return;
    }
    this.fever.active = true;
    this.fever.left = duration;
    this.fever.won = 0;
    this.stats.fevers++;
    this.cmd({ c: 'fever', on: true });
    const n = Math.max(1, Math.round((FEVER.rainCoins * duration) / FEVER.duration));
    this.cmd({ c: 'rain', n, interval: (duration * 0.85) / n, silver: Math.floor(n / 9) });
    this.emit({ e: 'feverStart' });
  }

  private endFever() {
    this.fever.active = false;
    this.fever.left = 0;
    this.cmd({ c: 'fever', on: false });
    this.emit({ e: 'feverEnd', won: this.fever.won });
  }

  // ------------------------------------------------------------------
  // JPチャンス

  private startJpc() {
    const superChance = this.jpcQueue.shift() ?? false;
    this.stats.jpChances++;
    const result = drawJpc(this.rng, superChance, this.debug.jpcPocket ?? undefined);
    this.debug.jpcPocket = null;
    const jp = result.value === 'JP';
    this.jpc = { t: 0, spin: JPC_SPIN, total: JPC_SPIN + (jp ? JPC_SHOW_JP : JPC_SHOW), result, paid: false, amount: 0 };
    this.emit({ e: 'jpcStart', jpc: this.jpc });
  }

  private payJpc(j: ActiveJpc) {
    j.paid = true;
    const v = j.result.value;
    if (v === 'JP') {
      const amount = Math.floor(this.jpPool);
      j.amount = amount;
      this.jpPool = JP_BASE;
      this.stats.jackpots++;
      this.stats.bestJackpot = Math.max(this.stats.bestJackpot, amount);
      // 一部は台に降らせ、残りはそのままクレジットへ
      const rainGold = 30;
      const rainSilver = 10;
      const direct = Math.max(0, amount - rainGold - rainSilver * 5);
      this.cmd({ c: 'rain', n: rainGold + rainSilver, interval: 0.09, silver: rainSilver });
      this.addCredits(direct, 'jackpot');
      this.emit({ e: 'jackpot', amount });
    } else {
      j.amount = v;
      this.payout(v, 'jpc');
    }
    this.emit({ e: 'jpcResult', jpc: j });
  }

  // ------------------------------------------------------------------
  // ボーナス

  claimDaily(today: string, last: string): number {
    if (today === last) return 0;
    this.addCredits(DAILY_BONUS, 'daily');
    return DAILY_BONUS;
  }

  rescueWait(nowMs: number, rescueAt: number): number {
    return Math.max(0, RESCUE_COOLDOWN - (nowMs - rescueAt) / 1000);
  }

  canRescue(nowMs: number, rescueAt: number): boolean {
    return this.credits < RESCUE_BELOW && this.rescueWait(nowMs, rescueAt) <= 0;
  }

  claimRescue(): number {
    this.addCredits(RESCUE_AMOUNT, 'rescue');
    return RESCUE_AMOUNT;
  }

  // ------------------------------------------------------------------

  /** セーブ用（回転中のスロットは保留に戻す） */
  toSave(): Pick<
    SaveData,
    'credits' | 'jpPool' | 'level' | 'exp' | 'holds' | 'bingo' | 'feverLeft' | 'jpcQueue' | 'jpcSuper' | 'stats'
  > {
    const spinBack = this.spin && !this.spin.paid ? 1 : 0;
    const back = this.jpc && !this.jpc.paid ? [this.jpc.result.super] : [];
    const q = [...back, ...this.jpcQueue];
    return {
      credits: this.credits,
      jpPool: this.jpPool,
      level: this.level,
      exp: this.exp,
      holds: Math.min(MAX_HOLDS, this.holds + spinBack),
      bingo: this.bingo,
      feverLeft: this.fever.active ? this.fever.left : 0,
      jpcQueue: q.filter((x) => !x).length,
      jpcSuper: q.filter((x) => x).length,
      stats: { ...this.stats },
    };
  }

  isBig(o: Outcome) {
    return isBigOutcome(o);
  }
}
