// Scrollproof's pacing rules. Pure functions: no browser APIs, so they run in tests too.

export const RULES = {
  step: 0.125,          // seconds between looks at the video
  opening: 3,           // the seconds that decide whether people stay
  still: 0.010,         // average pixel change below this looks frozen
  lively: 0.045,        // average pixel change above this looks busy
  cut: 0.11,            // pixel change needed to count as a cut...
  cutRatio: 2.6,        // ...and how far it must stand out from its neighbours
  jump: 0.05,           // a smaller change also counts, such as a sudden zoom...
  jumpRatio: 8,         // ...if everything around it is nearly still
  quietDb: -50,         // quieter than this is silence in any video
  quietBelowPeakDb: 32, // or this far below the video's own loud parts
  minDead: 0.6,         // shortest dead stretch worth cutting
  pad: 0.12,            // breathing room left on each side of a removed stretch
  longShot: 3.5,        // a shot longer than this needs a change
  zoomEvery: 2.5,       // a long shot changes size about this often
  dark: 0.09,           // average brightness that reads as a black screen
  risky: 0.5,
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const median = a => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};

/** Average change between two equally sized pixel arrays, 0 to 1. */
export function frameChange(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length / 255;
}

/** Loudness in dBFS for every step of the video. */
export function loudness(samples, rate, count, step = RULES.step) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * step * rate);
    const to = Math.min(samples.length, Math.floor((i + 1) * step * rate));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j] * samples[j];
    const rms = to > from ? Math.sqrt(sum / (to - from)) : 0;
    out.push(rms > 1e-5 ? 20 * Math.log10(rms) : -100);
  }
  return out;
}

/** Steps where the picture jumps far more than it does just before and after. */
export function findCuts(change, rules = RULES) {
  const cuts = [];
  for (let i = 1; i < change.length; i++) {
    if (change[i] < rules.jump) continue;
    const near = [];
    for (let j = Math.max(1, i - 4); j <= Math.min(change.length - 1, i + 4); j++) if (j !== i) near.push(change[j]);
    const last = cuts[cuts.length - 1];
    const ratio = change[i] / Math.max(median(near), 0.004);
    if (ratio > (change[i] >= rules.cut ? rules.cutRatio : rules.jumpRatio) && (last === undefined || i - last > 1)) cuts.push(i);
  }
  return cuts;
}

function quietSteps(db, rules) {
  if (!db) return null;
  const loud = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.95)] ?? -100;
  const limit = Math.max(rules.quietDb, loud - rules.quietBelowPeakDb);
  return db.map(v => v < limit);
}

/** Runs of true in a list, as [from, to) step pairs. */
function runs(list) {
  const out = [];
  let from = -1;
  for (let i = 0; i <= list.length; i++) {
    if (list[i] && from < 0) from = i;
    if (!list[i] && from >= 0) { out.push([from, i]); from = -1; }
  }
  return out;
}

/** Scroll risk for each step, from 0 (holding attention) to 1 (likely to lose people). */
function riskOf(steps, hasSound, rules) {
  let sinceChange = 0;
  return steps.map((s, i) => {
    sinceChange = s.cut || i === 0 ? 0 : sinceChange + rules.step;
    const still = clamp((rules.lively - s.motion) / (rules.lively - rules.still));
    const stale = clamp((sinceChange - 1.5) / (rules.longShot - 1.5));
    let risk = hasSound
      ? 0.4 * still + 0.32 * (s.quiet ? 1 : 0) + 0.28 * stale
      : 0.55 * still + 0.45 * stale;
    if (s.dark) risk += 0.25;
    if (i * rules.step < rules.opening) risk *= 1.3;
    return clamp(risk);
  });
}

/** 0 to 100. The opening counts for 40% because that is where most people leave. */
function scoreOf(risk, rules) {
  if (!risk.length) return 0;
  const n = Math.round(rules.opening / rules.step);
  const open = mean(risk.slice(0, n));
  const rest = risk.length > n ? mean(risk.slice(n)) : open;
  return Math.round(100 * (1 - (0.4 * open + 0.6 * rest)));
}

const secs = v => `${v.toFixed(1)} s`;

/**
 * frames: [{ pixels: Uint8Array, brightness: 0..1 }], one per step
 * db: loudness per step, or null when the video has no sound
 */
export function analyse({ frames, db, duration }, rules = RULES) {
  const step = rules.step;
  const change = frames.map((f, i) => (i ? frameChange(frames[i - 1].pixels, f.pixels) : 0));
  const cutAt = new Set(findCuts(change, rules));
  const quiet = quietSteps(db, rules);
  const steps = frames.map((f, i) => {
    const near = [i - 1, i, i + 1].filter(j => j > 0 && j < change.length && !cutAt.has(j)).map(j => change[j]);
    return {
      t: i * step,
      motion: mean(near),
      cut: cutAt.has(i),
      quiet: quiet ? Boolean(quiet[i]) : false,
      dark: f.brightness < rules.dark,
    };
  });

  const risk = riskOf(steps, Boolean(db), rules);

  // Only cut where nothing moves AND nothing is heard. A still shot with speech stays.
  const dead = runs(steps.map(s => !s.cut && s.motion < rules.still && (db ? s.quiet : true)))
    .map(([a, b]) => ({ from: a * step, to: Math.min(duration, b * step) }))
    .filter(d => d.to - d.from >= rules.minDead)
    .map(d => ({
      from: d.from < step ? 0 : d.from + rules.pad,
      to: d.to >= duration - step ? duration : d.to - rules.pad,
    }))
    .filter(d => d.to - d.from >= rules.minDead / 2);

  // Without sound we can't tell a deliberate pause from a dead one, so never remove most of a video.
  const removed = dead.reduce((s, d) => s + d.to - d.from, 0);
  const removable = removed < duration * 0.7 ? dead : [];

  const keep = keepRanges(removable, duration);
  const kept = steps.filter(s => !removable.some(d => s.t >= d.from && s.t < d.to));
  const joined = kept.map((s, i) => (i && s.t - kept[i - 1].t > step * 1.5 ? { ...s, cut: true } : s));
  const riskCut = riskOf(joined, Boolean(db), rules);

  const shots = longShots(steps, removable, duration, rules);
  const zooms = shots.flatMap(s => zoomRanges(s, rules));
  const zoomed = joined.map((s, i) => (i && zoomAt(zooms, s.t) !== zoomAt(zooms, joined[i - 1].t) ? { ...s, cut: true } : s));
  const riskZoom = riskOf(zoomed, Boolean(db), rules);

  return {
    duration,
    steps,
    risk,
    cuts: steps.filter(s => s.cut).map(s => s.t),
    dead: removable,
    keep,
    score: scoreOf(risk, rules),
    zooms,
    riskCut,
    riskZoom,
    scoreCut: scoreOf(riskCut, rules),   // dead air removed
    scoreAfter: scoreOf(riskZoom, rules), // dead air removed and zooms added
    durationAfter: keep.reduce((s, k) => s + k.to - k.from, 0),
    hasSound: Boolean(db),
    fixes: findFixes({ steps, shots, dead: removable, duration, hasSound: Boolean(db) }, rules),
  };
}

export function keepRanges(dead, duration) {
  const out = [];
  let at = 0;
  for (const d of dead) {
    if (d.from - at > 0.02) out.push({ from: at, to: d.from });
    at = d.to;
  }
  if (duration - at > 0.02) out.push({ from: at, to: duration });
  return out;
}

/** Shots that hold too long without enough movement, with the steps that survive the cuts. */
function longShots(steps, dead, duration, rules) {
  const marks = [0, ...steps.filter(s => s.cut).map(s => s.t), duration];
  return marks.slice(1).map((to, i) => {
    const from = marks[i];
    const inside = steps.filter(s => s.t >= from && s.t < to && !dead.some(d => s.t >= d.from && s.t < d.to));
    return { from, to, inside, length: inside.length * rules.step };
  }).filter(s => s.length > rules.longShot && mean(s.inside.map(x => x.motion)) <= rules.lively);
}

/** Splits a long shot into even parts and zooms in on every second one. */
function zoomRanges({ to, inside, length }, rules) {
  const parts = Math.max(2, Math.round(length / rules.zoomEvery));
  const at = i => (i >= parts ? to : inside[Math.round((i * inside.length) / parts)].t);
  const out = [];
  for (let i = 1; i < parts; i += 2) out.push({ from: at(i), to: at(i + 1) });
  return out;
}

export const zoomAt = (zooms, t) => zooms.some(z => t >= z.from && t < z.to);

function findFixes({ steps, shots, dead, duration, hasSound }, rules) {
  const fixes = [];
  const overlapsDead = (a, b) => dead.some(d => Math.min(b, d.to) - Math.max(a, d.from) > (b - a) * 0.5);

  for (const d of dead) {
    const length = d.to - d.from;
    const start = d.from === 0;
    const end = d.to === duration;
    fixes.push({
      kind: 'cut',
      from: d.from,
      to: d.to,
      title: start ? `Start ${secs(length)} later` : end ? `End ${secs(length)} sooner` : `Cut ${secs(length)} of dead air`,
      why: hasSound ? 'Nothing moves and nothing is heard here.' : 'Nothing moves here.',
      weight: length * (start ? 4 : 1.5),
    });
  }

  const dark = runs(steps.map(s => s.dark))[0];
  if (dark && dark[0] === 0 && dark[1] * rules.step >= 0.25 && !overlapsDead(0, dark[1] * rules.step)) {
    fixes.push({
      kind: 'dark', from: 0, to: dark[1] * rules.step,
      title: 'Open on a picture, not black',
      why: `The first ${secs(dark[1] * rules.step)} is almost black, so there is nothing to stop for.`,
      weight: 5,
    });
  }

  if (hasSound) {
    const first = steps.findIndex(s => !s.quiet);
    const t = first < 0 ? duration : first * rules.step;
    if (t >= 0.5 && !overlapsDead(0, t)) {
      fixes.push({
        kind: 'sound', from: 0, to: t,
        title: 'Bring the sound in sooner',
        why: `The first ${secs(t)} is silent.`,
        weight: 3 + t,
      });
    }
  }

  for (const { from, to, length } of shots) {
    fixes.push({
      kind: 'shot', from, to,
      title: `Break up a ${secs(to - from)} shot`,
      why: 'It holds too long without a change. Add a zoom, a caption or another angle near the middle.',
      weight: length * (from < rules.opening ? 0.9 : 0.6),
    });
  }

  return fixes.sort((a, b) => b.weight - a.weight).slice(0, 8);
}
