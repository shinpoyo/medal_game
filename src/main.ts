// ほしくずプッシャー：起動と、全体のつなぎ役。
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/900.css';
import './style.css';
import * as THREE from 'three';
import { AVALANCHE, HOLD_FLIGHT, MAX_HOLDS, METEOR, RESCUE_AMOUNT, RESCUE_BELOW, type Outcome } from './core/balance.ts';
import { armYaw } from './core/arm.ts';
import { reachCells } from './core/bingo.ts';
import { ARM, BALL_DROP, BALL_POCKET, FIELD, HOLE, PAYOUT_DROP, PUSHER, PUSHER_TOP, STORAGE_PREFIX } from './core/config.ts';
import { GameCore, type CoreEvent } from './core/game.ts';
import { colorRank, type HoldColor, type SpinPlan } from './core/notice.ts';
import type { ReachKind } from './core/slot.ts';
import { makeRng } from './core/rng.ts';
import { SAVE_KEY, freshTuned, loadSave, todayString, writeSave, type KV, type SaveData, type Settings } from './core/save.ts';
import { AudioEngine, type MusicMode } from './audio/audio.ts';
import { PhysicsClient } from './physics/client.ts';
import { COIN_ROLLING, H, STRIDE } from './physics/protocol.ts';
import type { FieldSave } from './physics/protocol.ts';
import { Haptics } from './ui/haptics.ts';
import { Hud } from './ui/hud.ts';
import { Input } from './ui/input.ts';
import { Backdrop } from './view/backdrop.ts';
import { CoinView } from './view/coins.ts';
import { Lcd, jpSpot, lampSpot } from './view/lcd.ts';
import { BINGO_ROLL } from './view/bingoBoard.ts';
import { Machine, SIGN_UP, lcdPoint, lcdTop } from './view/machine.ts';
import { Particles } from './view/particles.ts';
import { Stage, type QualityLevel, type ViewSpec } from './view/stage.ts';
import { StarFlights } from './view/starFlight.ts';

// ---------------------------------------------------------------------------
// 下準備

/** 古い Safari 用：canvas の roundRect */
function polyfills() {
  const proto = CanvasRenderingContext2D.prototype as unknown as Record<string, unknown>;
  if (typeof proto.roundRect !== 'function') {
    proto.roundRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[] = 0) {
      const rr = Array.isArray(r) ? (r[0] ?? 0) : r;
      const k = Math.max(0, Math.min(rr, Math.abs(w) / 2, Math.abs(h) / 2));
      this.moveTo(x + k, y);
      this.arcTo(x + w, y, x + w, y + h, k);
      this.arcTo(x + w, y + h, x, y + h, k);
      this.arcTo(x, y + h, x, y, k);
      this.arcTo(x, y, x + w, y, k);
      this.closePath();
    };
  }
}

function getStorage(): KV | null {
  try {
    const s = window.localStorage;
    const k = `${STORAGE_PREFIX}probe`;
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

function webgl2Supported(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function isMobile(): boolean {
  const ua = navigator.userAgent;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
}

function autoQuality(): QualityLevel {
  return isMobile() ? 'medium' : 'high';
}

function safeInsets(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const r = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  probe.remove();
  return r;
}

async function loadFonts() {
  if (!document.fonts?.load) return;
  const wait = new Promise((r) => setTimeout(r, 2500));
  await Promise.race([Promise.all([document.fonts.load('900 32px Orbitron'), document.fonts.load('700 16px Orbitron')]), wait]).catch(
    () => undefined,
  );
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

// ---------------------------------------------------------------------------
// カメラの構図

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function playView(aspect: number): ViewSpec {
  const top = lcdTop();
  const W = FIELD.halfW;
  const portrait = aspect < 0.85;
  return {
    pitch: portrait ? 0.76 : 0.7,
    yaw: 0,
    fov: portrait ? 42 : 34,
    points: [
      // 手前の縁（メダルが落ちるところ）
      V(-W - 0.5, -0.9, FIELD.frontZ + 0.6),
      V(W + 0.5, -0.9, FIELD.frontZ + 0.6),
      V(-W - 0.5, 0, -2),
      V(W + 0.5, 0, -2),
      // 液晶の上の角と看板
      V(-11.2, top.y + 0.3, top.z),
      V(11.2, top.y + 0.3, top.z),
      // 左右のレールの付け根
      V(-12.7, ARM.pivotY + 1, ARM.pivotZ),
      V(12.7, ARM.pivotY + 1, ARM.pivotZ),
      // 看板の上の角
      V(0, top.y + SIGN_UP + (portrait ? 2.5 : 1.7), top.z - 2.3),
    ],
    target: V(0, 7, -5),
  };
}

function titleView(aspect: number, t: number): ViewSpec {
  const top = lcdTop();
  const portrait = aspect < 0.85;
  return {
    pitch: 0.42 + 0.05 * Math.sin(t * 0.21),
    yaw: 0.38 * Math.sin(t * 0.13),
    fov: portrait ? 42 : 34,
    points: [V(-13, 0, 4), V(13, 0, 4), V(-11.5, top.y, top.z), V(11.5, top.y, top.z), V(0, top.y + 8, top.z - 2)],
    target: V(0, 12, -10),
  };
}

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

// ---------------------------------------------------------------------------
// ヒント（やりながら覚える）

// 1・2・8・256 は、穴がプッシャーの上にあったころの説明。遊び方が変わったので新しい番号にして、
// 前から遊んでいる人にも1回出す
const TIP = {
  firstWin: 4,
  lost: 16,
  auto: 32,
  ball: 64,
  rescue: 128,
  bingo: 512,
  holdColor: 1024,
  hold: 2048,
  hole: 4096,
  firstSpin: 8192,
  holdsFull: 16384,
  deck: 32768,
  avalanche: 65536,
} as const;

/** 保留の色を光の色に */
const HOLD_LIGHT: Record<Exclude<HoldColor, 'rainbow'>, THREE.Color> = {
  white: new THREE.Color(1.7, 1.8, 2.2),
  blue: new THREE.Color(0.4, 1.2, 2.8),
  green: new THREE.Color(0.4, 2.6, 1.0),
  red: new THREE.Color(2.9, 0.35, 0.5),
  gold: new THREE.Color(2.8, 2.0, 0.4),
};
function holdLight(c: HoldColor, out: THREE.Color): THREE.Color {
  if (c === 'rainbow') return out.setHSL(Math.random(), 1, 0.6).multiplyScalar(2.4);
  return out.copy(HOLD_LIGHT[c]);
}

const CUTIN_BANNER = {
  gold: ['超激アツ!!!', 'gold'],
  rainbow: ['キセキ!!!', 'rainbow'],
} as const;

// ---------------------------------------------------------------------------

async function boot() {
  polyfills();
  const hud = new Hud();
  hud.setProgress(0.05, 'よみこみ中…');
  if (!webgl2Supported()) {
    hud.showError('この端末・ブラウザでは3D表示（WebGL2）が使えません。');
    return;
  }

  const storage = getStorage();
  const save: SaveData = loadSave(storage);
  const settings: Settings = { ...save.settings };
  const meta = { daily: save.daily, rescueAt: save.rescueAt, tips: save.tips };
  let lastField: FieldSave | null = save.field;

  await loadFonts();
  hud.setProgress(0.15, '台を組み立て中…');
  await nextFrame();

  // ---------------- 画面 ----------------
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  /** 前に遊んだときの、画質の自動調整の結果 */
  const tuned = settings.quality === 'auto' ? freshTuned(save.tuned, Date.now()) : null;
  let tunedAt = tuned?.at ?? Date.now();
  const initialQuality = tuned?.quality ?? (settings.quality === 'auto' ? autoQuality() : settings.quality);
  const stage = new Stage(canvas, initialQuality);
  if (tuned) stage.setDprScale(tuned.scale);
  const lcd = new Lcd();
  const machine = new Machine(lcd.texture, initialQuality === 'low' ? 512 : 1024);
  stage.scene.add(machine.root);
  const coins = new CoinView(stage.scene, initialQuality);
  const particles = new Particles(stage.scene);
  const flights = new StarFlights();
  stage.scene.add(flights.root);
  const backdrop = new Backdrop(stage.scene);
  const audio = new AudioEngine();
  const haptics = new Haptics();
  haptics.enabled = settings.vibrate;
  audio.setVolumes(settings.bgm, settings.sfx);
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const applyQualityExtras = (q: QualityLevel) => {
    particles.budget = q === 'high' ? 1 : q === 'medium' ? 0.8 : 0.5;
    lcd.minInterval = q === 'high' ? 1 / 60 : q === 'medium' ? 1 / 30 : 1 / 20;
    machine.hole.setLight(q !== 'low');
  };
  applyQualityExtras(initialQuality);

  hud.setProgress(0.3, '物理エンジンを準備中…');
  await nextFrame();
  // 物理の準備を待つ間に、シェーダーを作っておく
  stage.fit(titleView(stage.width / stage.height, 0));
  const shaders = stage.compile();

  // ---------------- 物理 ----------------
  const physics = new PhysicsClient();
  let physicsError = '';
  physics.onError = (m) => {
    console.error(m);
    physicsError = m;
  };
  const init = await physics.init({ field: save.field, prewarmCoins: 220 });
  lastField = init.field;
  hud.setProgress(0.85, 'もうすぐ…');

  // ---------------- ゲーム ----------------
  const game = new GameCore(save, makeRng(), (c) => physics.send(c), ARM.range);
  game.balls = Math.floor(init.field.balls.length / 7);
  if (game.balls === 0) {
    game.balls = 1;
    game.spawnBall('start');
  }
  machine.bingo.setMask(game.bingo);

  physics.onFrame = (events, impacts) => {
    if (events.length) game.onSim(events);
    if (state === 'play' && audio.ready) {
      for (let i = 0; i + 3 < impacts.length; i += 4) {
        audio.clink(impacts[i + 3], Math.max(-1, Math.min(1, impacts[i] / FIELD.halfW)));
      }
    }
  };

  hud.setTechInfo(
    `three.js r${THREE.REVISION} ・ ${physics.info} ・ ${navigator.hardwareConcurrency ?? '?'} cores ・ v${__APP_VERSION__}`,
  );

  // ---------------- 状態 ----------------
  let state: 'title' | 'play' = 'title';
  let last = performance.now();
  let paused = false;
  let resetting = false;
  let clock = 0;
  let jackpotLight = 0;
  let premiumLight = 0;
  let meteorLight = 0;
  /** 星なだれのボーナスが降っている間（降ってくるメダルに光の尾をつける） */
  let slideLight = 0;
  let reachOn = false;
  let reachKind: 'normal' | 'comet' | 'nova' = 'normal';
  let heartbeatT = 0;
  let trailAcc = 0;
  let rollAcc = 0;
  /** 「おしい！」を続けて出しすぎないための休み */
  let nearCd = 0;
  const holdColors: HoldColor[] = [];
  let jpcTickAcc = 0;
  let playerLaunches = 0;
  let saveTimer = 0;
  let rescueTimer = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  const camState = {
    mode: 'title' as 'title' | 'toPlay' | 'play',
    t: 0,
    from: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
    to: { pos: new THREE.Vector3(), target: new THREE.Vector3() },
  };
  let insets = safeInsets();

  const hasTip = (b: number) => (meta.tips & b) !== 0;
  const markTip = (b: number) => {
    meta.tips |= b;
  };
  const tip = (b: number, html: string, dur = 4.2) => {
    if (hasTip(b) || state !== 'play') return;
    // リーチになるスロットや大当たりの最中は、液晶をかくさないように説明を出さない（次の機会に出す）
    if (reachOn || (game.spin && game.spin.result.reach !== 'none') || game.jpc || jackpotLight > 0 || premiumLight > 0) return;
    // 説明は1つずつ（出ている間に来たものは、次の機会に）
    if (hud.tipVisible) return;
    markTip(b);
    hud.toast(html, 'tip', dur);
  };

  // ---------------- カメラ ----------------
  const frameFor = (spec: ViewSpec, top: number, bottom: number) => {
    stage.insetTop = top;
    stage.insetBottom = bottom;
    stage.fit(spec);
    return { pos: stage.basePos.clone(), target: stage.baseTarget.clone() };
  };
  const hudInsets = () => {
    // 横向きのスマホでは HUD を左右の端に寄せるので、上下はあけなくてよい（style.css と合わせる）
    const landscapeShort = stage.width > stage.height && stage.height <= 560;
    return landscapeShort ? { top: 6 + insets.top, bottom: 6 + insets.bottom } : { top: 54 + insets.top, bottom: 66 + insets.bottom };
  };
  const computePlayFrame = () => {
    const hi = hudInsets();
    const f = frameFor(playView(stage.width / stage.height), hi.top, hi.bottom);
    camState.to.pos.copy(f.pos);
    camState.to.target.copy(f.target);
  };
  const onViewport = () => {
    const h = stage.height * stage.pixelRatio();
    particles.setViewport(h, stage.camera.fov);
    backdrop.setViewport(h, stage.camera.fov);
  };
  // 大きさを変えると画面がいったん消えるので、かならず次のコマの「描く前」にまとめて行う
  // （描いたあとに変えると、1コマだけまっ黒になる）
  let resizeQueued = false;
  const onResize = () => {
    resizeQueued = true;
  };
  const applyResize = () => {
    resizeQueued = false;
    insets = safeInsets();
    stage.resize();
    computePlayFrame();
    if (camState.mode === 'play') {
      stage.basePos.copy(camState.to.pos);
      stage.baseTarget.copy(camState.to.target);
    }
    onViewport();
  };
  /** 画質を変える。新しく要るものの用意は、その場で1回にまとめてすませる（あとで少しずつ止まらないように） */
  const changeQuality = (q: QualityLevel) => {
    stage.dprScale = 1;
    stage.setQuality(q);
    applyQualityExtras(q);
    onViewport();
    stage.drawAllOnce();
  };
  window.addEventListener('resize', onResize);
  window.visualViewport?.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  computePlayFrame();
  onViewport();

  const tmpV = new THREE.Vector3();
  const toScreen = (x: number, y: number, z: number) => {
    tmpV.set(x, y, z).project(stage.camera);
    return { x: ((tmpV.x + 1) / 2) * stage.width, y: ((1 - tmpV.y) / 2) * stage.height };
  };
  /** 上段のまん中あたり（「IN!」の文字と重ならないように、少し奥） */
  const deckScreen = (x: number) => toScreen(x, PUSHER_TOP + 3, (FIELD.backZ + PUSHER.frontMid) / 2);

  // ---------------- 操作 ----------------
  const input = new Input(canvas, {
    onPress: () => {
      game.tap();
      haptics.fire('tap', true);
    },
    onTrigger: (down) => {
      game.trigger = down;
    },
    onAim: (a) => {
      game.aim = a;
    },
    onAutoToggle: () => toggleAuto(),
    onMenu: () => hud.openMenu('settings'),
    onGesture: () => {
      if (!audio.ready) audio.unlock();
    },
  });
  const edgeA = new THREE.Vector3();
  const edgeB = new THREE.Vector3();
  input.aimFromX = (clientX) => {
    // 手前の縁の左右を画面に写した幅を、ねらいの -1〜1 にあてる
    edgeA.set(-FIELD.halfW, 0, FIELD.frontZ).project(stage.camera);
    edgeB.set(FIELD.halfW, 0, FIELD.frontZ).project(stage.camera);
    let x0 = ((edgeA.x + 1) / 2) * stage.width;
    let x1 = ((edgeB.x + 1) / 2) * stage.width;
    const inset = (x1 - x0) * 0.08;
    x0 += inset;
    x1 -= inset;
    return ((clientX - x0) / Math.max(1, x1 - x0)) * 2 - 1;
  };

  const toggleAuto = () => {
    if (state !== 'play' || paused) return;
    game.auto = !game.auto;
    if (game.auto && game.credits < 1) game.auto = false;
    audio.button();
    haptics.fire('tap', true);
    markTip(TIP.auto);
  };

  // ---------------- セーブ ----------------
  const buildSave = (field: FieldSave | null): SaveData => ({
    v: 1,
    ...game.toSave(),
    daily: meta.daily,
    rescueAt: meta.rescueAt,
    tips: meta.tips,
    settings: { ...settings },
    // いちばん軽い画質は覚えない（たまたま重かっただけのことがあるので、次は1つ上からはじめる）
    tuned:
      settings.quality !== 'auto'
        ? null
        : stage.quality === 'low'
          ? { quality: 'medium', scale: 0.7, at: tunedAt }
          : { quality: stage.quality, scale: stage.dprScale, at: tunedAt },
    field,
    savedAt: 0,
  });
  const saveNow = () => {
    if (resetting) return;
    writeSave(storage, buildSave(lastField));
  };
  const saveWithFreshField = () => {
    if (resetting) return;
    void physics.requestSave().then((f) => {
      lastField = f;
      if (!resetting) writeSave(storage, buildSave(f));
    });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveNow();
      saveWithFreshField();
      audio.suspend();
      input.release();
    } else {
      audio.resume();
      last = performance.now();
    }
  });
  window.addEventListener('pagehide', () => saveNow());

  // ---------------- HUD のボタン ----------------
  hud.bind(
    {
      onStart: () => startGame(),
      onAuto: () => toggleAuto(),
      onRescue: () => {
        if (!game.canRescue(Date.now(), meta.rescueAt)) return;
        const n = game.claimRescue();
        meta.rescueAt = Date.now();
        hud.toast(`無料メダル <b>+${n}</b>`, 'good');
        audio.credit();
        haptics.fire('win', true);
        saveNow();
      },
      onMenu: (open) => {
        paused = open;
        if (open) audio.setRolling(0, 0);
        input.enabled = !open && state === 'play';
        input.release();
        if (open) {
          hud.renderStats(game.stats, game.level, game.credits);
          saveNow();
        } else {
          last = performance.now();
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
      },
      onSettings: (s) => {
        const qualityChanged = s.quality !== settings.quality;
        Object.assign(settings, s);
        audio.setVolumes(settings.bgm, settings.sfx);
        haptics.enabled = settings.vibrate;
        hud.setFpsVisible(settings.showFps);
        if (qualityChanged) {
          changeQuality(settings.quality === 'auto' ? autoQuality() : settings.quality);
          perf.reset();
          tunedAt = Date.now();
        }
        saveNow();
      },
      onReset: () => {
        resetting = true;
        try {
          storage?.removeItem(SAVE_KEY);
        } catch {
          /* 消せなくても再読み込みする */
        }
        location.reload();
      },
      onButtonSound: () => {
        if (!audio.ready) audio.unlock();
        audio.button();
      },
    },
    settings,
  );
  hud.setFpsVisible(settings.showFps);

  // ---------------- 始める ----------------
  const startGame = () => {
    if (state !== 'title') return;
    // ボタンにフォーカスが残ると、スペースキーで発射できないので外す
    (document.activeElement as HTMLElement | null)?.blur?.();
    audio.unlock();
    audio.button();
    haptics.fire('tap', true);
    state = 'play';
    perf.reset();
    hud.leaveTitle();
    input.enabled = !paused;
    camState.mode = 'toPlay';
    camState.t = 0;
    camState.from.pos.copy(stage.basePos);
    camState.from.target.copy(stage.baseTarget);
    computePlayFrame();
    // 毎日ボーナス
    const today = todayString();
    const daily = game.claimDaily(today, meta.daily);
    meta.daily = today;
    if (daily > 0) {
      window.setTimeout(() => {
        hud.toast(`${game.stats.launched === 0 ? 'ようこそ！' : '今日のボーナス'} <b>+${daily}</b> メダル`, 'good', 4);
        audio.credit();
      }, 900);
    }
    if (!hasTip(TIP.hold)) {
      hud.showHint('<b>押しっぱなし</b>で、左右のレールからメダルが転がる<br />左右に<b>なぞって</b>、<b>光る輪</b>に転がしこもう');
    }
    saveNow();
  };

  // ---------------- 演出（ゲームで起きたこと → 音・光・文字） ----------------
  const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');
  const gold = new THREE.Color(2.4, 1.7, 0.5);
  const cyan = new THREE.Color(0.5, 1.9, 2.6);
  const magenta = new THREE.Color(2.4, 0.5, 2.0);
  const white = new THREE.Color(2.2, 2.2, 2.4);
  const meteorBlue = new THREE.Color(1.0, 1.8, 2.8);
  const tmpC = new THREE.Color();
  const holePos = new THREE.Vector3();
  const tmpP = new THREE.Vector3();
  const holeViolet = new THREE.Color(1.5, 1.0, 2.8);
  const nearOrange = new THREE.Color(2.6, 1.0, 0.3);
  const pan = (x: number) => Math.max(-1, Math.min(1, x / FIELD.halfW));
  const playing = () => state === 'play';
  const shake = (n: number) => {
    if (!reduceMotion) stage.addShake(n);
  };
  /** 少しあとで演出を出す */
  const laterQ: { at: number; fn: () => void }[] = [];
  const later = (sec: number, fn: () => void) => {
    if (sec <= 0) fn();
    else laterQ.push({ at: clock + sec, fn });
  };

  // 大きな星（ギミック）が液晶の前に落ちてきたとき
  machine.gimmick.onLand = (p) => {
    particles.burst(p.x, p.y, p.z, 46, gold, 18);
    if (!playing()) return;
    audio.gimmick();
    haptics.fire('big');
    shake(0.45);
  };
  // スタービンゴのルーレットが止まった
  machine.bingo.onLand = (d, pay) => {
    if (!playing()) return;
    const reach = d.hit && d.lines.length === 0 && reachCells(d.after).length > 0;
    audio.bingoDraw(d.hit, reach);
    if (d.lines.length > 0) {
      audio.bingoLine(d.full);
      haptics.fire('big');
      if (!d.full) {
        hud.banner('BINGO!', {
          sub: d.lines.length > 1 ? `${d.lines.length}列  +${pay}` : `+${pay}`,
          style: 'cyan',
          size: 'small',
          dur: 1.8,
          priority: 2,
        });
      }
    } else if (d.hit) {
      tip(TIP.bingo, '穴に入ると、ときどき奥の<b>スタービンゴ</b>が回る。1列そろうと払い出し、ぜんぶで<b>流星群</b>！', 5);
    }
  };
  // ボールの門：ボールが出てくる瞬間と、台に落ちた瞬間
  machine.portal.onEmerge = (x, y, z) => {
    particles.burst(x, y, z, 36, gold, 14);
  };
  machine.portal.onLand = (x, z) => {
    particles.burst(x, 0.6, z, 30, white, 12);
    if (!playing()) return;
    audio.ballLand();
    haptics.fire('win');
    shake(0.3);
  };

  const direct = (ev: CoreEvent) => {
    switch (ev.e) {
      case 'launch':
        machine.rails.fire(ev.side);
        if (playing()) audio.launch(ev.side * 0.7);
        if (game.trigger || game.auto) {
          playerLaunches++;
          if (playerLaunches >= 6 && !hasTip(TIP.hold)) {
            markTip(TIP.hold);
            hud.showHint(null);
          }
        }
        if (game.stats.launched >= 45) tip(TIP.hole, 'コツ：<b>矢印が光って流れるとき</b>（プッシャーが奥へ引くとき）に撃つと、穴に入りやすい！', 5);
        if (game.stats.launched >= 90) tip(TIP.auto, '右下の<b>AUTO</b>で自動発射もできるよ');
        break;
      case 'win': {
        const silver = ev.kind === 1;
        particles.winSparkle(ev.x, silver);
        machine.onWin();
        if (!playing()) break;
        audio.coinWin(silver, pan(ev.x));
        const p = toScreen(ev.x, 0, FIELD.frontZ);
        hud.popup(p.x, p.y - 26, `+${ev.value}`, silver ? 'silver' : '');
        tip(TIP.firstWin, '手前に落ちたメダルは<b>あなたのもの</b>！');
        break;
      }
      case 'lost':
        machine.onLost(ev.x);
        if (!playing()) break;
        audio.lost(pan(ev.x));
        tip(TIP.lost, '横の<b>赤い穴</b>に落ちたメダルはなくなるよ');
        break;
      case 'hole': {
        const rank = ev.color ? colorRank(ev.color) : 0;
        const strong = rank >= 3;
        const light = (ev.color ? holdLight(ev.color, tmpC) : tmpC.copy(gold)).clone();
        // ふつう（白）の保留は、まぶしすぎないように紫の光で
        const flash = ev.color === 'white' ? holeViolet : light;
        machine.hole.enter(flash, strong);
        machine.holePosition(holePos, 0.6);
        particles.holeBurst(holePos.x, holePos.y, holePos.z, flash, strong);
        // 星が、保留のランプ（いっぱいのときは JACKPOT の額）まで飛んでいく
        const { accepted, id } = ev;
        flights.launch(
          holePos,
          (out) => {
            const p = accepted ? lampSpot(game.holdSlot(id)) : jpSpot();
            return lcdPoint(p.u, p.v, out);
          },
          light,
          HOLD_FLIGHT,
          strong ? 1.35 : 1.05,
          accepted ? null : () => lcd.onJpPlus(clock),
        );
        if (!playing()) break;
        audio.holeIn(ev.accepted, rank, ev.combo);
        haptics.fire(strong ? 'win' : 'hole');
        shake(strong ? 0.3 : 0.16);
        nearCd = Math.max(nearCd, 0.8);
        const p = toScreen(holePos.x, holePos.y + HOLE.r + 3.4, holePos.z);
        hud.popup(p.x, p.y, ev.combo > 1 ? `IN! ×${ev.combo}` : 'IN!', `in ${ev.color ?? 'gold'}`);
        if (ev.accepted) tip(TIP.firstSpin, '<b>入った！</b> 光の星が保留になって、<b>スロット</b>が回るよ（4つまでたまる）');
        else {
          const q = toScreen(0, lcdTop().y - 1, lcdTop().z);
          hud.popup(q.x, q.y, `JP +${ev.jp}`, 'silver');
          tip(TIP.holdsFull, '保留がいっぱいのときは、<b>JACKPOT</b>がふえるよ。<b>ビンゴ</b>も進む');
        }
        if (ev.accepted && ev.color && ev.color !== 'white' && game.stats.holeIns > 3) {
          tip(TIP.holdColor, '保留の<b>色</b>が赤や金だとチャンス！', 3.2);
        }
        break;
      }
      case 'holdLand': {
        lcd.onHoldLand(ev.index, clock);
        const s = lampSpot(ev.index);
        lcdPoint(s.u, s.v, tmpP);
        particles.burst(tmpP.x, tmpP.y, tmpP.z + 0.4, 16, holdLight(ev.color, tmpC), 9);
        if (playing()) audio.holdLand(ev.index, colorRank(ev.color));
        break;
      }
      case 'near': {
        if (nearCd > 0) break;
        nearCd = 4;
        machine.hole.near();
        machine.holePosition(holePos, 0.8);
        particles.burst(ev.x, 1.2, holePos.z + 0.4, 8, nearOrange, 7);
        if (!playing()) break;
        audio.near();
        const p = toScreen(ev.x, holePos.y + HOLE.r + 0.6, holePos.z);
        hud.popup(p.x, p.y, 'おしい！', 'near');
        break;
      }
      case 'fall': {
        // 上段から下段へ落ちた。続けて落ちるほど、ふちの光と音が強くなる
        const slide = ev.n >= AVALANCHE.min;
        machine.onFall(slide);
        machine.holePosition(holePos, 0.5);
        particles.burst(ev.x, PUSHER_TOP, holePos.z, slide ? 6 : 2, slide ? white : gold, slide ? 9 : 5);
        if (!playing()) break;
        if (ev.n >= 3) audio.deckFall(ev.n, pan(ev.x));
        if (ev.n >= AVALANCHE.show) {
          const c = deckScreen(PUSHER.halfW - 3.4);
          hud.deckCount(c.x, c.y, ev.n, slide);
        }
        if (ev.n === AVALANCHE.min) {
          audio.avalanche();
          haptics.fire('big');
          shake(0.28);
          machine.pulse(0xffe9a8, 0.8, 'sweep');
          // 右どなりに枚数が出るので、少し左へ
          const p = deckScreen(-2.8);
          hud.popup(p.x, p.y, '星なだれ！', 'slide');
        }
        if (game.stats.launched >= 20 && ev.n >= 3) {
          tip(TIP.deck, '<b>ふちが金色のとき</b>（プッシャーが手前に出ているとき）に撃つと、<b>上段</b>に乗る。上段のメダルは、押されて下へ落ちるよ', 5);
        }
        break;
      }
      case 'avalanche': {
        slideLight = AVALANCHE.delay + ev.pay * AVALANCHE.interval + 0.8;
        if (!playing()) break;
        audio.starRain(ev.pay, AVALANCHE.delay, AVALANCHE.interval);
        haptics.fire('win');
        const c = deckScreen(PUSHER.halfW - 3.4);
        hud.deckCount(c.x, c.y, ev.n, true);
        const q = toScreen(0, 3, 5);
        hud.popup(q.x, q.y, `+${ev.pay}`, 'slide pay');
        tip(TIP.avalanche, `<b>星なだれ！</b> 上段から続けて<b>${AVALANCHE.min}枚</b>以上落ちると、星のメダルが降ってくる`, 5);
        break;
      }
      case 'holdChange': {
        lcd.onHoldChange(ev.to, clock);
        machine.pulse(holdLight(ev.to, tmpC).getHex(), 0.7, 'flash');
        if (!playing()) break;
        audio.holdChange(colorRank(ev.to));
        haptics.fire('win');
        break;
      }
      case 'notice':
        if (ev.kind === 'star') {
          lcd.onStar(ev.n, clock);
          const top = lcdTop();
          particles.streak(15, top.y + 2 + ev.n, top.z + 3, -60, -8, 2, meteorBlue);
          if (playing()) audio.shootingStar(ev.n);
        } else if (ev.kind === 'gimmick') {
          // カットインが来る前に、液晶の前からどく
          const sp = ev.spin;
          const cut = sp.cues.find((c) => c.kind === 'cutin');
          const until = cut ? cut.t - 0.85 : sp.stopAt[1] - 0.35;
          machine.gimmick.drop(Math.max(0.7, until - sp.t - 0.42));
        } else {
          // プレミア：台じゅうが虹色に
          lcd.onPremium();
          premiumLight = 1.4;
          particles.starRise(60, white);
          if (!playing()) break;
          audio.premium();
          haptics.fire('big');
          shake(0.3);
        }
        break;
      case 'cutin': {
        lcd.onCutin(ev.color, clock);
        if (ev.color === 'none' || !playing()) break;
        audio.cutin(colorRank(ev.color));
        haptics.fire(ev.color === 'blue' || ev.color === 'green' ? 'win' : 'big');
        if (ev.color === 'red' || ev.color === 'gold' || ev.color === 'rainbow') shake(0.2);
        if (ev.color === 'gold' || ev.color === 'rainbow') {
          const [text, style] = CUTIN_BANNER[ev.color];
          hud.banner(text, { style, size: 'normal', dur: 1.2, priority: 2 });
        }
        break;
      }
      case 'bingo':
        // 盤のルーレットが止まったときに音と文字を出す（machine.bingo.onLand）
        machine.bingo.onDraw(ev.draw, ev.pay);
        if (playing()) audio.bingoRoll();
        break;
      case 'meteorShower': {
        // ビンゴからのときは、盤のルーレットが止まってから
        const wait = ev.source === 'bingo' ? BINGO_ROLL : 0;
        const rest = METEOR.delay - wait + (METEOR.gold + METEOR.silver) * METEOR.interval;
        const source = ev.source;
        later(wait, () => {
          lcd.onMeteorShower(clock, rest + 1.2);
          meteorLight = rest + 1.0;
          machine.pulse(0x9fe8ff, 1.0, 'sweep');
          particles.starRise(50, meteorBlue);
          if (!playing()) return;
          audio.meteorShower();
          haptics.fire('big');
          shake(0.35);
          hud.banner(source === 'bingo' ? 'BINGO COMPLETE!' : 'METEOR SHOWER!!', {
            sub: source === 'bingo' ? 'ぜんぶそろって流星群！' : 'メダルが流れ星になって降ってくる！',
            subJa: true,
            style: 'rainbow',
            size: 'normal',
            dur: 2.6,
            priority: 4,
          });
        });
        break;
      }
      case 'ballIncoming': {
        const strong = ev.reason !== 'start';
        machine.portal.open(ev.x, ev.z, ev.delay, strong);
        if (strong) particles.converge(ev.x, BALL_DROP.y + 0.4, ev.z, 70, gold, 8);
        if (!playing()) break;
        audio.portal(ev.delay);
        if (ev.reason === 'slot') {
          hud.banner('BALL IN!', { sub: 'ボールが1個ふえる！', subJa: true, style: 'gold', size: 'small', dur: 1.6, priority: 3 });
        }
        break;
      }
      case 'spinStart':
        lcd.onSpinStart(ev.spin);
        if (playing()) audio.spinStart();
        break;
      case 'reelStop':
        if (playing()) audio.reelStop(ev.reel);
        break;
      case 'reach': {
        lcd.onReach(ev.spin, clock);
        const kind = ev.spin.result.reach;
        if (kind === 'none') break;
        reachOn = true;
        reachKind = kind;
        hud.dismissToasts('tip');
        if (!playing()) break;
        audio.reach(kind);
        haptics.fire(kind === 'normal' ? 'hole' : 'big');
        if (kind === 'nova') {
          hud.banner('SUPERNOVA REACH', { style: 'rainbow', size: 'small', dur: 1.8, priority: 2 });
          shake(0.4);
        } else if (kind === 'comet') {
          hud.banner('COMET REACH', { style: 'cyan', size: 'small', dur: 1.5, priority: 2 });
        }
        break;
      }
      case 'spinResult': {
        lcd.onResult(ev.spin, ev.payout, clock);
        reachOn = false;
        const o = ev.spin.result.outcome;
        if (o === 'lose' || !playing()) break;
        const lvl = o === 'cherry' || o === 'bell' ? 0 : o === 'gem' || o === 'ball' || o === 'meteor' ? 1 : 2;
        audio.win(lvl);
        haptics.fire(lvl === 0 ? 'win' : 'big');
        machine.pulse(o === 'gem' ? 0x66e0ff : o === 'cherry' ? 0xff5c8a : o === 'meteor' ? 0x9fe8ff : 0xffd24a, 0.8, 'sweep');
        if (o === 'gem') hud.banner('BIG WIN', { sub: `+${ev.payout}`, style: 'cyan', size: 'small', dur: 1.8, priority: 2 });
        if (o === 'ball' && ev.payout > 0) {
          hud.banner('BALL GET!', { sub: `+${ev.payout}`, style: 'gold', size: 'small', priority: 3 });
        }
        break;
      }
      case 'payout': {
        if (!playing()) break;
        const p = toScreen(0, PAYOUT_DROP.y + 2, PAYOUT_DROP.z);
        hud.popup(p.x, p.y, `+${ev.amount}`, 'silver');
        break;
      }
      case 'credit':
        if (!playing()) break;
        if (ev.reason === 'jackpot' && ev.amount >= 10 && !game.jpc) {
          hud.toast(`台にのらない分 <b>+${fmt(ev.amount)}</b> はそのままクレジットへ`, '', 2.6);
        }
        break;
      case 'feverStart':
        machine.pulse(0xff5ce1, 1.2, 'sweep');
        particles.starRise(70, magenta);
        if (!playing()) break;
        audio.fever();
        haptics.fire('big');
        if (!reduceMotion) stage.addShake(0.55);
        hud.banner('FEVER!!', { sub: 'メダルが降ってくる！', subJa: true, style: 'rainbow', size: 'huge', dur: 2.6, priority: 5 });
        break;
      case 'feverExtend':
        particles.starRise(30, magenta);
        if (!playing()) break;
        audio.fever();
        hud.banner('FEVER +10s', { style: 'rainbow', size: 'small', dur: 1.6, priority: 3 });
        break;
      case 'feverEnd':
        if (!playing()) break;
        hud.banner('FEVER END', { sub: `+${fmt(ev.won)}`, style: 'cyan', size: 'small', dur: 2.2, priority: 3 });
        break;
      case 'jpcStart':
        lcd.onJpcStart(ev.jpc);
        jpcTickAcc = 0;
        machine.pulse(0xffd24a, 1.0, 'sweep');
        if (!playing()) break;
        haptics.fire('big');
        hud.banner('JP CHANCE!', {
          sub: ev.jpc.result.super ? 'SUPER' : '',
          style: 'gold',
          size: 'normal',
          dur: 2.2,
          priority: 4,
        });
        break;
      case 'jpcResult':
        if (ev.jpc.result.value === 'JP' || !playing()) break;
        audio.win(1);
        haptics.fire('win');
        hud.banner(`+${ev.jpc.amount}`, { sub: 'JP CHANCE', style: 'gold', size: 'normal', dur: 2.2, priority: 4 });
        break;
      case 'jackpot':
        jackpotLight = 9;
        particles.confetti(320);
        particles.starRise(80, gold);
        machine.pulse(0xffffff, 1.4, 'flash');
        if (!playing()) break;
        audio.jackpot();
        haptics.fire('jackpot');
        if (!reduceMotion) stage.addShake(1.0);
        hud.banner('JACKPOT!!', { sub: `+${fmt(ev.amount)}`, style: 'rainbow', size: 'huge', dur: 5.5, priority: 9 });
        break;
      case 'ballWin':
        if (ev.pocket) {
          machine.onPocket();
          particles.burst(ev.x, 0.5, FIELD.frontZ, 40, gold, 16);
          if (!playing()) break;
          audio.win(2);
          haptics.fire('big');
          if (!reduceMotion) stage.addShake(0.35);
          hud.banner('BALL POCKET!', { sub: 'JPチャンス獲得！', subJa: true, style: 'gold', size: 'normal', dur: 2.2, priority: 4 });
        } else {
          particles.burst(ev.x, 0.5, FIELD.frontZ, 18, cyan, 10);
          if (!playing()) break;
          audio.ball();
          tip(TIP.ball, 'ボールは真ん中の<b>BALL POCKET</b>に落とすと<b>JPチャンス</b>！');
        }
        break;
      case 'levelUp':
        particles.starRise(26, cyan);
        if (!playing()) break;
        audio.levelUp();
        hud.banner('LEVEL UP!', { sub: `Lv.${ev.level}  +${ev.reward}`, style: 'cyan', size: 'small', dur: 1.8, priority: 1 });
        break;
      case 'noCredit': {
        if (!playing()) break;
        audio.noCredit();
        const wait = game.rescueWait(Date.now(), meta.rescueAt);
        hud.toast(
          wait > 0
            ? `メダルがありません。無料メダルまであと <b>${Math.ceil(wait)}</b> 秒`
            : 'メダルがありません。右下の<b>無料メダル</b>をどうぞ',
          '',
          2.6,
        );
        break;
      }
    }
  };

  let snap: Float32Array | null = null;

  /** 物理の結果から：ボールが手前の縁に近いか（0〜1）、流れ星の尾 */
  const readSnapshot = (sn: Float32Array, dt: number) => {
    const nCoins = sn[H.nCoins] | 0;
    const nBalls = sn[H.nBalls] | 0;
    // 転がっているメダルに、光の尾をつける
    rollAcc += dt;
    let rollers = 0;
    let rollX = 0;
    const mark = rollAcc >= 1 / 45;
    if (mark) rollAcc = 0;
    for (let i = 0, k = H.size; i < nCoins; i++, k += STRIDE) {
      if (sn[k] < COIN_ROLLING) continue;
      rollers++;
      rollX += sn[k + 1];
      if (mark && rollers <= 14) particles.rollTrail(sn[k + 1], sn[k + 2], sn[k + 3], (sn[k] | 0) % COIN_ROLLING === 1 ? white : gold);
    }
    if (playing()) audio.setRolling(rollers, rollers ? pan(rollX / rollers) : 0);
    // 流星群・フィーバーの雨：空中のメダルに光の尾をつける
    trailAcc += dt;
    if (trailAcc >= 1 / 30) {
      trailAcc = 0;
      if (meteorLight > 0 || slideLight > 0 || game.fever.active) {
        let k = H.size;
        let made = 0;
        for (let i = 0; i < nCoins && made < 24; i++, k += STRIDE) {
          const y = sn[k + 2];
          const z = sn[k + 3];
          if (sn[k] < COIN_ROLLING && y > 5 && z > -3) {
            particles.trail(sn[k + 1], y, z, (sn[k] | 0) % COIN_ROLLING === 1 ? white : meteorLight > 0 ? meteorBlue : gold);
            made++;
          }
        }
      }
    }
    let chance = 0;
    let k = H.size + nCoins * STRIDE;
    for (let b = 0; b < nBalls; b++, k += STRIDE) {
      const x = sn[k + 1];
      const y = sn[k + 2];
      const z = sn[k + 3];
      if (y > 2.5 || y < -0.5) continue;
      const near = (z - (FIELD.frontZ - 4)) / 4;
      if (near <= 0) continue;
      const inPocket = Math.abs(x) < BALL_POCKET.halfW + 1;
      chance = Math.max(chance, Math.min(1, near) * (inPocket ? 1 : 0.45));
    }
    machine.ballChance += (chance - machine.ballChance) * Math.min(1, dt * 6);
    if (playing() && !paused && chance > 0.55) {
      heartbeatT -= dt;
      if (heartbeatT <= 0) {
        heartbeatT = 0.75 - chance * 0.25;
        audio.heartbeat(chance);
      }
    } else {
      heartbeatT = 0;
    }
  };

  // ---------------- 画質の自動調整 ----------------
  // 変えるときに画面が一瞬止まるので、できるだけタイトルのうちに決めて、結果は次に遊ぶときのために覚えておく
  const perf = {
    warm: 0,
    sum: 0,
    frames: 0,
    reset() {
      this.warm = 0;
      this.sum = 0;
      this.frames = 0;
    },
    track(rawDt: number) {
      if (settings.quality !== 'auto' || paused) return;
      const title = state === 'title';
      this.warm += rawDt;
      if (this.warm < (title ? 1 : 5) || rawDt > 0.25) return;
      this.sum += rawDt;
      this.frames++;
      if (this.sum < (title ? 1 : 3)) return;
      // 穴に入った直後や、リーチ・大当たりの最中は変えない
      if (flights.busy || reachOn || game.jpc || jackpotLight > 0 || premiumLight > 0) return;
      const avg = this.sum / this.frames;
      this.sum = 0;
      this.frames = 0;
      if (avg > 1 / 42) {
        if (stage.dprScale > 0.75) {
          // 重さに合わせて一度に下げる（何度も止まらないように）
          const fit = stage.dprScale * Math.sqrt(1 / 50 / avg);
          stage.setDprScale(Math.max(0.7, Math.min(stage.dprScale - 0.15, fit)));
          onViewport();
        } else if (stage.quality === 'high' || (stage.quality === 'medium' && avg > 1 / 28)) {
          changeQuality(stage.quality === 'high' ? 'medium' : 'low');
        } else {
          return;
        }
        this.warm = title ? 0.5 : 2;
      } else if (title && avg < 1 / 56 && stage.dprScale < 1) {
        // 上げるのはタイトルのときだけ（遊んでいる途中に、上げたり下げたりをくり返さないように）
        stage.setDprScale(Math.min(1, stage.dprScale + 0.1));
        onViewport();
        this.warm = 0.5;
      }
    },
  };

  // ---------------- 毎フレーム ----------------
  let musicMode: MusicMode = 'off';
  /** 確認用のスローモーション（ふだんは 1） */
  let timeScale = 1;

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (now - last) / 1000);
    last = now;
    const dt = Math.min(rawDt, 0.1) * timeScale;
    clock += dt;
    nearCd -= dt;
    perf.track(rawDt);
    if (resizeQueued) applyResize();

    input.update(dt);
    if (!paused) {
      if (state === 'play') game.update(dt);
      else game.idle();
      physics.step(dt);
    }

    // 起きたことを演出へ
    if (game.events.length) {
      const evs = game.events;
      game.events = [];
      for (const ev of evs) direct(ev);
    }
    for (let i = laterQ.length - 1; i >= 0; i--) {
      if (laterQ[i].at <= clock) {
        const f = laterQ[i].fn;
        laterQ.splice(i, 1);
        f();
      }
    }

    // 音楽
    const wantMusic: MusicMode = state === 'title' ? 'title' : game.jpc ? 'jpc' : game.fever.active ? 'fever' : 'normal';
    if (wantMusic !== musicMode) {
      musicMode = wantMusic;
      audio.setMusic(wantMusic);
    }

    // JPチャンスのルーレットの音
    if (game.jpc && game.jpc.t < game.jpc.spin && playing() && !paused) {
      const u = game.jpc.t / game.jpc.spin;
      jpcTickAcc += dt;
      const interval = 0.045 + 0.5 * u * u * u;
      if (jpcTickAcc >= interval) {
        jpcTickAcc = 0;
        audio.jpcTick((1 - u) * 10);
      }
    }

    // 光のモード
    jackpotLight = Math.max(0, jackpotLight - dt);
    premiumLight = Math.max(0, premiumLight - dt);
    meteorLight = Math.max(0, meteorLight - dt);
    slideLight = Math.max(0, slideLight - dt);
    if (!game.spin) reachOn = false;
    const reaching = reachOn && !!game.spin;
    machine.lightMode =
      state === 'title'
        ? 'title'
        : jackpotLight > 0
          ? 'jackpot'
          : premiumLight > 0
            ? 'premium'
            : reaching
              ? reachKind === 'nova'
                ? 'nova'
                : 'reach'
              : meteorLight > 0
                ? 'meteor'
                : game.fever.active
                  ? 'fever'
                  : 'idle';
    stage.setBloomIntensity(jackpotLight > 0 || premiumLight > 0 ? 1.6 : game.fever.active || reaching ? 1.35 : 1.15);
    // スーパーノヴァのリーチ：カメラが少し液晶に寄る
    const wantPush = reaching && reachKind === 'nova' && !reduceMotion ? 0.12 : 0;
    stage.push += (wantPush - stage.push) * Math.min(1, dt * (wantPush > stage.push ? 1.5 : 4));

    // 物理の結果を描く
    snap = physics.latest;
    if (snap) {
      coins.update(snap);
      machine.updateKinematics(snap[H.pusherFront], snap[H.guard]);
      if (!paused) readSnapshot(snap, dt);
    }
    holdColors.length = 0;
    for (const h of game.holdQueue) holdColors.push(h.plan.firstColor);
    const firing = (game.trigger || game.auto) && state === 'play';
    machine.rails.update(
      dt,
      clock,
      snap ? snap[H.yawL] : armYaw(-1, 0),
      snap ? snap[H.yawR] : armYaw(1, 0),
      game.aim * ARM.range,
      snap ? snap[H.pusherFront] : PUSHER.frontMid,
      machine.onDeck,
      firing,
      game.fever.active,
    );
    machine.updateLights(dt, snap ? snap[H.holeNear] : 99, game.holds >= MAX_HOLDS);
    flights.update(dt, stage.camera, (x, y, z, c) => particles.trail(x, y, z, c));
    particles.update(dt);
    backdrop.update(clock);
    lcd.update(dt, {
      time: clock,
      jpPool: game.jpPool,
      holdColors,
      spin: game.spin,
      jpc: game.jpc,
      feverActive: game.fever.active,
      feverLeft: game.fever.left,
      credits: game.credits,
    });

    // HUD
    if (state === 'play') {
      hud.setCredits(game.credits);
      hud.setJp(game.jpPool);
      hud.setLevel(game.level, game.exp);
      hud.setHolds(holdColors);
      hud.setAuto(game.auto);
      hud.update(dt, now);
      rescueTimer -= dt;
      if (rescueTimer <= 0) {
        rescueTimer = 0.25;
        if (game.credits < RESCUE_BELOW) {
          const wait = game.rescueWait(Date.now(), meta.rescueAt);
          hud.setRescue(wait > 0 ? { kind: 'wait', sec: wait } : { kind: 'ready', amount: RESCUE_AMOUNT });
          if (wait <= 0) tip(TIP.rescue, 'メダルが少ないときは<b>無料メダル</b>をもらえるよ');
        } else {
          hud.setRescue({ kind: 'hidden' });
        }
      }
    }

    // カメラ
    if (camState.mode === 'title') {
      frameFor(titleView(stage.width / stage.height, clock), 0, 0);
    } else if (camState.mode === 'toPlay') {
      camState.t += dt / 1.5;
      const u = ease(Math.min(1, camState.t));
      stage.basePos.lerpVectors(camState.from.pos, camState.to.pos, u);
      stage.baseTarget.lerpVectors(camState.from.target, camState.to.target, u);
      if (camState.t >= 1) camState.mode = 'play';
    }
    stage.updateCamera(dt, !reduceMotion);
    stage.render();

    // セーブ
    if (state === 'play' && !paused) {
      saveTimer += dt;
      if (saveTimer > 2.5) {
        saveTimer = 0;
        saveWithFreshField();
      }
    }

    // FPS
    if (settings.showFps) {
      fpsAcc += rawDt;
      fpsFrames++;
      if (fpsAcc >= 0.5) {
        const fps = fpsFrames / fpsAcc;
        const info = snap
          ? `phys ${snap[H.stepMs].toFixed(2)}ms  coins ${snap[H.nCoins] | 0}  awake ${snap[H.awake] | 0}`
          : '';
        hud.setFps(
          `${fps.toFixed(0)} fps  ${((fpsAcc / fpsFrames) * 1000).toFixed(1)}ms\n${stage.quality} x${stage.pixelRatio().toFixed(2)}  ${physics.mode}\n${info}${physicsError ? '\nERR ' + physicsError.slice(0, 60) : ''}`,
        );
        fpsAcc = 0;
        fpsFrames = 0;
      }
    }
  };

  // デバッグ用の入口（開発中か、URL に ?debug を付けたときだけ）
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__medal = {
      game,
      stage,
      physics,
      hud,
      audio,
      machine,
      start: () => startGame(),
      /** 指定した役の保留を、いちばん前に1つ足す。plan で予告も決められる（画面の確認用） */
      spin: (o: Outcome, plan?: Partial<SpinPlan> & { reach?: ReachKind }) => {
        if (game.holdQueue.length >= 4) game.holdQueue.pop();
        game.addHold(o);
        const h = game.holdQueue.pop()!;
        if (plan?.reach && plan.reach !== 'none' && (o !== 'lose' || h.result.reach !== 'none')) h.result.reach = plan.reach;
        if (plan) Object.assign(h.plan, plan);
        game.holdQueue.unshift(h);
      },
      /** 流星群を降らせる */
      meteor: () => game.meteorShower('slot'),
      /** ビンゴの盤を決める（ビット） */
      bingoMask: (m: number) => {
        game.bingo = m;
        machine.bingo.setMask(m);
      },
      /** ビンゴのマスを開ける（cell 0〜8。省略するとランダム） */
      bingo: (cell?: number) => {
        game.debug.bingoCell = cell ?? null;
        game.onSim([{ t: 'hole', x: 0, y: HOLE.cy, rolled: true }]);
      },
      /** スローモーション（1 = ふつう） */
      speed: (k: number) => {
        timeScale = k;
      },
      /** 穴に入ったことにする */
      hole: () => game.onSim([{ t: 'hole', x: 0, y: HOLE.cy, rolled: true }]),
      near: () => game.onSim([{ t: 'near', x: 1.2, y: 1 }]),
      /** 上段から n 枚、続けて落ちたことにする（15 以上で星なだれ） */
      fall: (n = 18) => game.onSim(Array.from({ length: n }, () => ({ t: 'fall', x: (Math.random() - 0.5) * 20 }) as const)),
      /** ボールを1個出す */
      ball: () => {
        game.balls++;
        game.spawnBall('slot');
      },
      /** JPチャンスを起こす（pocket 0 = JP） */
      jpc: (pocket = 0, sup = false) => {
        game.debug.jpcPocket = pocket;
        game.jpcQueue.push(sup);
      },
      setQuality: changeQuality,
    };
  }

  // はじめて出る演出で画面が止まらないように、全部を一度描いてからタイトルを出す
  await shaders;
  frameFor(titleView(stage.width / stage.height, 0), 0, 0);
  stage.drawAllOnce();
  hud.setProgress(1);
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
  hud.showStart(save.stats.launched > 0 ? `おかえりなさい！ メダル ${fmt(game.credits)} 枚` : '');
}

// サービスワーカー（本番だけ）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('service worker', e));
  });
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('loading-text');
  if (el) el.textContent = `起動できませんでした：${e instanceof Error ? e.message : String(e)}`;
});
