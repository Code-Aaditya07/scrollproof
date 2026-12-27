import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, findCuts, frameChange, keepRanges, loudness, RULES, zoomAt } from '../src/analyse.js';

const STEP = RULES.step;
const N = 300;

/** Builds a pretend video from parts: { secs, moving, loud, base }. */
function video(parts, sound = true) {
  const frames = [];
  const db = [];
  let tick = 0;
  for (const p of parts) {
    for (let i = 0; i < Math.round(p.secs / STEP); i++) {
      tick++;
      const pixels = new Uint8Array(N).map((_, j) => (p.base ?? 120) + (p.moving ? ((j + tick * 7) % 40) : j % 40));
      frames.push({ pixels, brightness: (p.base ?? 120) / 255 });
      db.push(p.loud ? -14 : -80);
    }
  }
  return { frames, db: sound ? db : null, duration: frames.length * STEP };
}

test('identical frames have no change and opposite frames have full change', () => {
  assert.equal(frameChange(new Uint8Array(9), new Uint8Array(9)), 0);
  assert.equal(frameChange(new Uint8Array(9), new Uint8Array(9).fill(255)), 1);
});

test('a jump between shots is a cut, steady fast motion is not', () => {
  assert.deepEqual(findCuts([0, .01, .01, .4, .01, .01]), [3]);
  assert.deepEqual(findCuts([0, .2, .21, .2, .22, .2, .21]), []);
});

test('a sudden zoom in a still shot counts, a caption popping in does not', () => {
  assert.deepEqual(findCuts([0, .004, .004, .1, .004, .004]), [3]);
  assert.deepEqual(findCuts([0, .004, .004, .025, .004, .004]), []);
  assert.deepEqual(findCuts([0, .03, .03, .1, .03, .03]), []);
});

test('silence is far quieter than a tone', () => {
  const tone = Float32Array.from({ length: 8000 }, (_, i) => Math.sin(i / 5) * 0.5);
  assert.ok(loudness(tone, 8000, 8)[3] > -12);
  assert.equal(loudness(new Float32Array(8000), 8000, 8)[3], -100);
});

test('a frozen silent start is removed and the score goes up', () => {
  const r = analyse(video([{ secs: 2 }, { secs: 5, moving: true, loud: true }]));
  assert.equal(r.dead.length, 1);
  assert.equal(r.dead[0].from, 0);
  assert.ok(Math.abs(r.dead[0].to - 1.8) < 0.3, `removed up to ${r.dead[0].to}`);
  assert.match(r.fixes[0].title, /^Start .* later$/);
  assert.ok(r.scoreAfter > r.score);
});

test('a still shot with someone talking is never cut', () => {
  const r = analyse(video([{ secs: 6, loud: true }]));
  assert.deepEqual(r.dead, []);
  assert.equal(r.durationAfter, r.duration);
  assert.equal(r.fixes[0].kind, 'shot');
});

test('a moving shot with no sound is never cut', () => {
  const r = analyse(video([{ secs: 2, moving: true, loud: true }, { secs: 2, moving: true }, { secs: 2, moving: true, loud: true }]));
  assert.deepEqual(r.dead, []);
});

test('a lively video scores higher than a dull one', () => {
  const lively = [0, 1, 2, 3, 4, 5].map(i => ({ secs: 1.25, moving: true, loud: true, base: i % 2 ? 40 : 190 }));
  assert.ok(analyse(video(lively)).score > 75);
  assert.ok(analyse(video([{ secs: 8, loud: true }])).score < 50);
});

test('a frozen video without sound is not wiped out', () => {
  const r = analyse(video([{ secs: 6 }], false));
  assert.deepEqual(r.dead, []);
  assert.equal(r.durationAfter, 6);
});

test('a long still shot with speech gets zooms and a better score', () => {
  const r = analyse(video([{ secs: 6, loud: true }]));
  assert.equal(r.zooms.length, 1);
  assert.ok(r.zooms[0].from >= 2 && r.zooms[0].to <= 6);
  assert.equal(zoomAt(r.zooms, 0.5), false);
  assert.ok(r.scoreAfter > r.scoreCut);
});

test('short or lively shots are left alone', () => {
  assert.deepEqual(analyse(video([{ secs: 3, loud: true }])).zooms, []);
  const busy = analyse(video([{ secs: 8, moving: true, loud: true }]));
  assert.deepEqual(busy.zooms, []);
  assert.equal(busy.scoreAfter, busy.scoreCut);
});

test('kept parts and removed parts add up to the whole video', () => {
  const r = analyse(video([{ secs: 1.5 }, { secs: 3, moving: true, loud: true }, { secs: 1.5 }, { secs: 3, moving: true, loud: true }]));
  const removed = r.dead.reduce((s, d) => s + d.to - d.from, 0);
  assert.equal(r.dead.length, 2);
  assert.ok(Math.abs(r.durationAfter + removed - r.duration) < 0.05);
  assert.deepEqual(keepRanges([{ from: 0, to: 1 }], 3), [{ from: 1, to: 3 }]);
});
