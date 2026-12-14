// セーブデータの読み書き。壊れたデータでも遊べる形に直せるかを確かめる。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JP_BASE, START_CREDITS } from '../src/core/balance.ts';
import { SAVE_KEY, defaultSave, loadSave, parseSave, todayString, writeSave, type KV } from '../src/core/save.ts';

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

test('書いて読むと同じになる', () => {
  const kv = new MemoryKV();
  const d = defaultSave();
  d.credits = 1234;
  d.level = 7;
  d.stats.jackpots = 2;
  const field = { coins: [0, 1, 2, 0, 0, 0, 1, 0], balls: [], pusherPhase: 0.5, pending: 0 };
  d.field = field;
  d.bingo = 0b10101;
  assert.ok(writeSave(kv, d));
  const back = loadSave(kv);
  assert.equal(back.credits, 1234);
  assert.equal(back.level, 7);
  assert.equal(back.stats.jackpots, 2);
  assert.deepEqual(back.field?.coins, field.coins);
  assert.equal(back.bingo, 0b10101);
  assert.ok(back.savedAt > 0);
});

test('容量オーバーのときは台の状態をあきらめて保存する', () => {
  const kv = new MemoryKV();
  const d = defaultSave();
  d.credits = 77;
  d.field = { coins: new Array(8 * 400).fill(0.12345), balls: [], pusherPhase: 0, pending: 0 };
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
