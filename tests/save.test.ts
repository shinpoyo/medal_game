// セーブデータの読み書き。壊れたデータでも遊べる形に直せるかを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JP_BASE, START_CREDITS } from '../src/core/balance.ts';
import { COIN, FIELD_SHAPE, PUSHER_TOP } from '../src/core/config.ts';
import { SAVE_KEY, defaultSave, freshTuned, loadSave, parseSave, todayString, writeSave, type KV } from '../src/core/save.ts';

class MemoryKV implements KV {
  data = new Map<string, string>();
  limit = Infinity;
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

test('キーはゲームの id で始まる', () => {
  assert.ok(SAVE_KEY.startsWith('medal_game.'));
});

test('データがない・壊れているときは最初から', () => {
  for (const raw of [null, '', '{', 'null', '123', '"x"', '[]']) {
    const d = parseSave(raw);
    assert.equal(d.credits, START_CREDITS);
    assert.equal(d.jpPool, JP_BASE);
    assert.equal(d.level, 1);
  }
});

test('変な値は範囲に収める', () => {
  const d = parseSave(
    JSON.stringify({
      credits: -50,
      jpPool: 5,
      level: 0,
      holds: 99,
      feverLeft: 1e9,
      jpcQueue: 3.7,
      settings: { bgm: 3, sfx: -1, vibrate: 'yes', quality: 'ultra', showFps: true },
      stats: { launched: 'many', won: 12 },
      tips: 5,
    }),
  );
  assert.equal(d.credits, 0);
  assert.equal(d.jpPool, JP_BASE);
  assert.equal(d.level, 1);
  assert.equal(d.holds, 4);
  assert.equal(d.feverLeft, 600);
  assert.equal(d.jpcQueue, 3);
  assert.equal(d.settings.bgm, 1);
  assert.equal(d.settings.sfx, 0);
  assert.equal(d.settings.vibrate, true);
  assert.equal(d.settings.quality, 'auto');
  assert.equal(d.settings.showFps, true);
  assert.equal(d.stats.launched, 0);
  assert.equal(d.stats.won, 12);
  assert.equal(d.stats.avalanches, 0, '前の版のセーブにない記録は 0 から');
  assert.equal(d.tips, 5);
});

test('台の状態は形がおかしければ捨てる', () => {
  const bad = [
    { coins: [1, 2, 3], balls: [] },
    { coins: [1, 2, 3, 4, 5, 6, 7, 'x'], balls: [] },
    { coins: [], balls: [1, 2, 3, 4, 5, 6, 7, 8] },
    { coins: [NaN, 0, 0, 0, 0, 0, 1, 0], balls: [] },
    'field',
  ];
  for (const field of bad) assert.equal(parseSave(JSON.stringify({ field })).field, null);
  const ok = parseSave(JSON.stringify({ field: { coins: [0, 1, 2, 0, 0, 0, 1, 1], balls: [0, 2, 0, 0, 0, 0, 1], pusherPhase: 1, pending: 3 } }));
  assert.ok(ok.field);
  assert.equal(ok.field.coins.length, 8);
  assert.equal(ok.field.pending, 3);
});

test('前の形の台のセーブは、プッシャーの上のメダルだけ、新しい高さに持ち上げる', () => {
  const at = (x: number, y: number, z: number) => [x, y, z, 0, 0, 0, 1, 0];
  const field = {
    coins: [...at(0, 2.77, -10), ...at(3, 3.1, -6), ...at(2, 0.15, 4), ...at(-2, 3.0, 6)],
    balls: [1, 1.9, 3, 0, 0, 0, 1],
    pusherPhase: 0, // 正面は z = -5
    pending: 0,
  };
  const back = parseSave(JSON.stringify({ credits: 250, field }));
  assert.equal(back.credits, 250, '持っているメダルはそのまま');
  const f = back.field!;
  assert.equal(f.shape, FIELD_SHAPE);
  const y = (i: number) => f.coins[i * 8 + 1];
  assert.ok(y(0) > PUSHER_TOP + COIN.hh - 0.02, `上面の上にのる ${y(0)}`);
  assert.ok(Math.abs(y(1) - y(0) - (3.1 - 2.77)) < 1e-9, '重なりはそのまま');
  assert.equal(y(2), 0.15, '下の台のメダルは動かさない');
  assert.equal(y(3), 3.0, '下の台で積み上がっているメダルも動かさない');
  assert.equal(f.balls[1], 1.9);
  // もう1回読んでも、二重には持ち上がらない
  const again = parseSave(JSON.stringify({ field: f }));
  assert.deepEqual(again.field, f);
});

test('画質の自動調整の結果：変な値は使わず、7日より前のものも使わない', () => {
  const at = 1_800_000_000_000;
  const day = 86400e3;
  const read = (tuned: unknown) => parseSave(JSON.stringify({ tuned })).tuned;
  for (const bad of [undefined, null, 'x', {}, { quality: 'low', scale: 1, at }, { quality: 'ultra', scale: 1, at }]) assert.equal(read(bad), null);
  assert.deepEqual(read({ quality: 'medium', scale: 0.85, at }), { quality: 'medium', scale: 0.85, at });
  assert.equal(read({ quality: 'high', scale: 0.1, at })?.scale, 0.7);
  assert.equal(read({ quality: 'high', scale: 'x', at })?.scale, 1);

  const t = read({ quality: 'medium', scale: 0.85, at });
  assert.equal(freshTuned(t, at + 6.9 * day), t);
  assert.equal(freshTuned(t, at + 7.1 * day), null);
  assert.equal(freshTuned(t, at - 1), null); // 時計が戻っているとき
  assert.equal(freshTuned(null, at), null);
});

test('書いて読むと同じになる', () => {
  const kv = new MemoryKV();
  const d = defaultSave();
  d.credits = 1234;
  d.level = 7;
  d.stats.jackpots = 2;
  d.stats.avalanches = 5;
  d.stats.bestAvalanche = 23;
  const field = { shape: FIELD_SHAPE, coins: [0, 1, 2, 0, 0, 0, 1, 0], balls: [], pusherPhase: 0.5, pending: 0 };
  d.field = field;
  d.bingo = 0b10101;
  assert.ok(writeSave(kv, d));
  const back = loadSave(kv);
  assert.equal(back.credits, 1234);
  assert.equal(back.level, 7);
  assert.equal(back.stats.jackpots, 2);
  assert.equal(back.stats.avalanches, 5);
  assert.equal(back.stats.bestAvalanche, 23);
  assert.deepEqual(back.field?.coins, field.coins);
  assert.equal(back.bingo, 0b10101);
  assert.ok(back.savedAt > 0);
});

test('容量オーバーのときは台の状態をあきらめて保存する', () => {
  const kv = new MemoryKV();
  const d = defaultSave();
  d.credits = 77;
  d.field = { shape: FIELD_SHAPE, coins: new Array(8 * 400).fill(0.12345), balls: [], pusherPhase: 0, pending: 0 };
  kv.limit = 3000;
  assert.ok(writeSave(kv, d));
  const back = loadSave(kv);
  assert.equal(back.credits, 77);
  assert.equal(back.field, null);
});

test('保存できない環境でも落ちない', () => {
  assert.equal(writeSave(null, defaultSave()), false);
  assert.equal(loadSave(null).credits, START_CREDITS);
});

test('日付の文字列', () => {
  assert.equal(todayString(new Date(2026, 0, 5)), '2026-01-05');
});
