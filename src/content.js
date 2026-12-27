// Three more readings of a reel: swipe risk, picture and sound quality, and a shot breakdown.
// Pure functions, like analyse.js, so they are tested the same way.
import { RULES } from './analyse.js';

const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const secs = v => `${v.toFixed(1)} s`;

/* Swipe risk ------------------------------------------------------------ */

const levelOf = v => (v >= 0.5 ? 'High' : v >= 0.3 ? 'Medium' : 'Low');

/**
 * Each platform is judged on what its own statistics count.
 * Instagram's skip rate: people who leave in the first 3 seconds.
 * YouTube's viewed vs swiped away: the opening matters, and so does the rest.
 */
export function swipeRisk(risk, step = RULES.step) {
  const second = mean(risk.slice(0, Math.round(1 / step)));
  const n = Math.round(RULES.opening / step);
  const opening = mean(risk.slice(0, n));
  const rest = risk.length > n ? mean(risk.slice(n)) : opening;
  const make = v => ({ value: v, level: levelOf(v) });
  return {
    instagram: make(0.5 * second + 0.5 * opening),
    youtube: make(0.25 * second + 0.3 * opening + 0.45 * rest),
  };
}

/** What the first 3 seconds do well and badly. */
export function openingNotes({ steps, risk, hasSound, duration }, rules = RULES) {
  const open = steps.filter(s => s.t < rules.opening);
  const at = test => { const s = open.find(test); return s ? s.t : null; };
  const notes = [];
  const add = (good, text) => notes.push({ good, text });

  const moves = at(s => s.motion >= rules.still * 2 || s.cut);
  if (moves === null) add(false, 'Nothing moves in the first 3 seconds.');
  else if (moves >= 0.5) add(false, `Nothing moves until ${secs(moves)}.`);
  else add(true, 'Something moves right away.');

  if (!hasSound) add(false, 'There is no sound to hold people.');
  else {
    const heard = at(s => !s.quiet);
    if (heard === null) add(false, 'The first 3 seconds are silent.');
    else if (heard >= 0.5) add(false, `There is no sound until ${secs(heard)}.`);
    else add(true, 'Sound starts right away.');
  }

  const cut = at(s => s.cut);
  if (cut === null && duration > rules.opening) add(false, 'The picture never changes shot in the first 3 seconds.');
  else if (cut !== null) add(true, `The first new shot comes at ${secs(cut)}.`);

  if (open.length && open[0].dark) add(false, 'It opens on a black screen.');

  const rest = risk.slice(Math.round(rules.opening / rules.step));
  if (rest.length) {
    const bad = rest.filter(v => v >= rules.risky).length / rest.length;
    if (bad >= 0.4) add(false, `After the opening, ${Math.round(bad * 100)}% of the reel is likely to lose people.`);
    else if (bad < 0.15) add(true, 'The rest of the reel keeps its pace.');
  }
  return notes;
}

/* Quality --------------------------------------------------------------- */

/**
 * How blurred a grey picture is, 0 (crisp) to 1. It blurs the picture again and looks at how much
 * detail is lost: a crisp picture loses a lot, a blurred one hardly changes. Dark or low-contrast
 * footage isn't punished. Null when the picture is too plain to tell.
 */
export function blurriness(grey, w, h) {
  const along = (lines, length, at) => {
    let detail = 0;
    let lost = 0;
    let n = 0;
    for (let l = 0; l < lines; l++) {
      for (let i = 5; i < length - 5; i++) {
        const d = Math.abs(grey[at(l, i + 1)] - grey[at(l, i)]);
        if (d <= 2) continue; // ignore noise
        const again = Math.abs(grey[at(l, i + 5)] - grey[at(l, i - 4)]) / 9; // the same step after a 9 pixel blur
        detail += d;
        lost += Math.max(0, d - again);
        n++;
      }
    }
    return n > 200 ? 1 - lost / detail : null;
  };
  const found = [along(h, w, (l, i) => l * w + i), along(w, h, (l, i) => i * w + l)].filter(v => v !== null);
  return found.length ? Math.max(...found) : null;
}

/** facts: { width, height, fps, blur, brightness, loudDb, clipped } with null for anything unknown */
export function quality(f) {
  const checks = [];
  const add = (name, state, value, note) => checks.push({ name, state, value, note });
  const short = Math.min(f.width, f.height);
  const ratio = f.width / f.height;

  if (short >= 1080) add('Size', 'good', `${f.width} × ${f.height}`, 'Full HD or better.');
  else if (short >= 720) add('Size', 'okay', `${f.width} × ${f.height}`, 'Accepted, but 1080 × 1920 looks sharper on a phone.');
  else add('Size', 'bad', `${f.width} × ${f.height}`, "Below Instagram's 720 pixel minimum. Export at 1080 × 1920.");

  if (Math.abs(ratio - 9 / 16) < 0.02) add('Shape', 'good', '9:16', 'Fills the whole phone screen.');
  else if (ratio <= 1.01) add('Shape', 'okay', ratio > 0.99 ? 'Square' : 'Vertical', 'Leaves empty space on a phone. 9:16 fills the screen.');
  else add('Shape', 'bad', 'Wide', "YouTube won't treat a wide video as a Short. Crop it to 9:16.");

  if (f.fps) {
    if (f.fps >= 29) add('Frame rate', 'good', `${f.fps} fps`, 'Smooth enough for both apps.');
    else add('Frame rate', 'okay', `${f.fps} fps`, 'Instagram asks for at least 30 fps.');
  }

  if (f.blur !== null) {
    if (f.blur <= 0.34) add('Sharpness', 'good', 'Sharp', 'Edges are crisp.');
    else if (f.blur <= 0.52) add('Sharpness', 'okay', 'A little soft', 'It may have been enlarged or exported twice. Check the original.');
    else add('Sharpness', 'bad', 'Blurry', 'Even the clearest moments are out of focus. Use the original footage.');
  }

  if (f.brightness < 0.13) add('Light', 'bad', 'Too dark', 'Hard to see on a phone outdoors. Raise the exposure.');
  else if (f.brightness < 0.2) add('Light', 'okay', 'Dark', 'Fine as a style, but check it on a phone.');
  else if (f.brightness > 0.92) add('Light', 'okay', 'Very bright', 'Details may be washed out.');
  else add('Light', 'good', 'Clear', 'Easy to see on a phone.');

  if (f.loudDb === null) add('Sound', 'okay', 'None', 'Add music or a voice, unless the silence is on purpose.');
  else if (f.clipped > 0.005) add('Sound', 'okay', 'May distort', 'Many peaks hit the limit. Lower the volume a little and listen again.');
  else if (f.loudDb < -30) add('Sound', 'bad', 'Too quiet', 'People will hardly hear it. Raise the volume.');
  else add('Sound', 'good', 'Clear level', 'Loud enough, without hitting the limit.');

  const bad = checks.filter(c => c.state === 'bad').length;
  const okay = checks.filter(c => c.state === 'okay').length;
  const verdict = bad ? 'Fix the quality before you post' : okay > 1 ? 'Good enough to post, with room to improve' : 'The quality is ready to post';
  return { checks, verdict, state: bad ? 'bad' : okay > 1 ? 'okay' : 'good' };
}

/* Breakdown ------------------------------------------------------------- */

/** The most common colours, as rgb() strings, skipping ones that look alike. */
export function palette(frames, size = 5) {
  const seen = new Map();
  for (let f = 0; f < frames.length; f += 4) {
    const p = frames[f].pixels;
    for (let i = 0; i < p.length; i += 21) {
      const key = ((p[i] >> 4) << 8) | ((p[i + 1] >> 4) << 4) | (p[i + 2] >> 4);
      const e = seen.get(key) ?? [0, 0, 0, 0];
      e[0]++; e[1] += p[i]; e[2] += p[i + 1]; e[3] += p[i + 2];
      seen.set(key, e);
    }
  }
  const out = [];
  for (const [n, r, g, b] of [...seen.values()].sort((a, b) => b[0] - a[0])) {
    const c = [r / n, g / n, b / n].map(Math.round);
    if (out.every(o => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) > 90)) out.push(c);
    if (out.length === size) break;
  }
  return out.map(c => `rgb(${c.join(' ')})`);
}

/** How well a tiny frame would work as a cover: colourful, contrasty, neither black nor white. */
function coverScore({ pixels: p, brightness }) {
  const n = p.length / 3;
  let light = 0;
  let light2 = 0;
  let colour = 0;
  for (let i = 0; i < p.length; i += 3) {
    const l = (p[i] + p[i + 1] + p[i + 2]) / 3;
    light += l;
    light2 += l * l;
    colour += Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]);
  }
  const contrast = Math.sqrt(Math.max(0, light2 / n - (light / n) ** 2)) / 90;
  const exposure = 1 - Math.min(1, Math.abs(brightness - 0.5) * 2);
  return Math.min(1, contrast) + 0.5 * (colour / n / 128) + 0.5 * exposure;
}

export function breakdown({ frames }, result, rules = RULES) {
  const { steps, duration, cuts, risk, dead } = result;
  const marks = [0, ...cuts, duration];
  const shots = marks.slice(1).map((to, i) => {
    const from = marks[i];
    return { from, to, risk: mean(risk.filter((_, j) => steps[j].t >= from && steps[j].t < to)) };
  });

  const usable = steps.map((s, i) => i).filter(i => {
    const s = steps[i];
    return !s.dark && !s.cut && !steps[i + 1]?.cut && !dead.some(d => s.t >= d.from && s.t < d.to);
  });
  const pool = usable.length ? usable : steps.map((_, i) => i);
  const cover = pool.reduce((best, i) => {
    const v = coverScore(frames[i]) - Math.min(0.3, steps[i].motion * 3); // a still moment is less smeared
    return v > best.v ? { i, v } : best;
  }, { i: 0, v: -Infinity }).i;

  const share = test => Math.round((100 * steps.filter(test).length) / steps.length);
  return {
    shots,
    averageShot: duration / shots.length,
    moving: share(s => s.motion >= rules.still || s.cut),
    heard: result.hasSound ? share(s => !s.quiet) : 0,
    colours: palette(frames),
    cover: Math.min(duration - 0.05, steps[cover].t + 0.01),
  };
}
