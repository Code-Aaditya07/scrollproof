import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, RULES } from '../src/analyse.js';
import { blurriness, breakdown, openingNotes, palette, quality, swipeRisk } from '../src/content.js';

const flat = (n, v) => Array(n).fill(v);
const good = { width: 1080, height: 1920, fps: 30, blur: 0.2, brightness: 0.5, loudDb: -14, clipped: 0 };
const stateOf = (facts, name) => quality({ ...good, ...facts }).checks.find(c => c.name === name).state;

test('a bad opening hurts Instagram more than YouTube', () => {
  const r = swipeRisk([...flat(24, 0.9), ...flat(80, 0.05)]);
  assert.equal(r.instagram.level, 'High');
  assert.ok(r.instagram.value > r.youtube.value);
});

test('a strong opening with a dull rest hurts YouTube more', () => {
  const r = swipeRisk([...flat(24, 0.05), ...flat(80, 0.9)]);
  assert.equal(r.instagram.level, 'Low');
  assert.ok(r.youtube.value > r.instagram.value);
});

test('a reel shorter than 3 seconds still gets a result', () => {
  assert.equal(swipeRisk(flat(10, 0.1)).youtube.level, 'Low');
});

test('a full HD vertical reel is ready, a small wide one is not', () => {
  assert.equal(quality(good).state, 'good');
  const small = quality({ ...good, width: 640, height: 360 });
  assert.equal(small.state, 'bad');
  assert.deepEqual(small.checks.filter(c => c.state === 'bad').map(c => c.name), ['Size', 'Shape']);
});

test('29.97 fps passes, 24 fps gets a note, an unknown rate is left out', () => {
  assert.equal(stateOf({ fps: 29.97 }, 'Frame rate'), 'good');
  assert.equal(stateOf({ fps: 24 }, 'Frame rate'), 'okay');
  assert.ok(!quality({ ...good, fps: null }).checks.some(c => c.name === 'Frame rate'));
});

test('quiet, distorted and missing sound are told apart', () => {
  assert.equal(stateOf({ loudDb: -40 }, 'Sound'), 'bad');
  assert.equal(stateOf({ clipped: 0.02 }, 'Sound'), 'okay');
  assert.equal(stateOf({ loudDb: null }, 'Sound'), 'okay');
});

test('blur is found in bright and in faint pictures alike', () => {
  const W = 120;
  const pic = f => Uint8Array.from({ length: W * W }, (_, i) => f(i % W, Math.floor(i / W)));
  const crisp = amp => pic((x, y) => 60 + ((x >> 4) + (y >> 4)) % 2 * amp);
  const soft = amp => pic((x, y) => 60 + amp / 2 + (amp / 2) * Math.sin(x / 8) * Math.sin(y / 8));
  for (const amp of [150, 60]) {
    assert.ok(blurriness(crisp(amp), W, W) < 0.34, `crisp ${amp}`);
    assert.ok(blurriness(soft(amp), W, W) > 0.52, `soft ${amp}`);
  }
  assert.equal(blurriness(pic(() => 90), W, W), null);
});

test('the breakdown finds shots, colours and a cover outside dead air', () => {
  const frames = [];
  const db = [];
  const push = (n, rgb, loud) => {
    for (let i = 0; i < n; i++) {
      frames.push({ pixels: Uint8Array.from({ length: 600 }, (_, j) => rgb[j % 3] + (loud ? (j + i * 7) % 30 : 0)), brightness: 0.4 });
      db.push(loud ? -14 : -80);
    }
  };
  push(12, [20, 120, 110], false);
  push(24, [220, 60, 30], true);
  const r = analyse({ frames, db, duration: frames.length * RULES.step });
  const b = breakdown({ frames }, r);
  assert.equal(b.shots.length, 2);
  assert.ok(b.cover >= 1.3, `cover at ${b.cover}`);
  assert.ok(palette(frames).length >= 2);
  const notes = openingNotes(r);
  assert.ok(notes.some(n => !n.good && /no sound until 1\.5 s/.test(n.text)), JSON.stringify(notes));
});
