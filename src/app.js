import { analyse, RULES, zoomAt } from './analyse.js';
import { ambient } from './ambient.js';
import { SAMPLE_RISK } from './sample-risk.js';
import { readVideo } from './read-video.js';
import { saveTightened, ZOOM } from './save-video.js';

const $ = id => document.getElementById(id);
const video = $('video');
const modes = [...document.querySelectorAll('[data-mode]')];
const state = { url: null, name: 'reel', result: null, mode: 'original', stopAt: null, saving: false };

const demo = document.querySelector('.demo video');
const glow = ambient($('ambient'));
const playDemo = () => {
  glow(demo);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) demo.play().catch(() => {});
};

const show = view => {
  document.body.dataset.view = view;
  $('again').hidden = view !== 'result';
  if (view === 'start') playDemo();
  else demo.pause();
  if (view === 'result') glow(video);
};
const colour = v => (v >= RULES.risky ? '#ff6b47' : v >= 0.3 ? '#f2bd55' : '#45c9b1');
const secs = v => `${v.toFixed(1)} s`;

const ERRORS = {
  'too-long': 'That video is longer than 3 minutes. Choose a shorter one.',
  sample: "The sample reel didn't load. Check your connection, or choose your own reel.",
  unreadable: "This browser can't read that video. Export it as an H.264 MP4 and try again.",
};

async function start(blob, name) {
  $('error').textContent = '';
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = URL.createObjectURL(blob);
  state.name = name.replace(/\.[^.]+$/, '') || 'reel';
  $('progress').style.transform = 'scaleX(0)';
  show('reading');
  try {
    const data = await readVideo(blob, state.url, p => { $('progress').style.transform = `scaleX(${p})`; });
    state.result = analyse(data);
    render(data);
    show('result');
    drawGraph();
    window.scrollTo(0, 0);
  } catch (e) {
    show('start');
    $('error').textContent = ERRORS[e.message] ?? ERRORS.unreadable;
  }
}

function summary(r) {
  const removed = r.duration - r.durationAfter;
  const n = r.zooms.length;
  const zooms = !n || !$('zoom').checked ? '' : n === 1 ? ' One zoom breaks up a long shot.' : ` ${n} zooms break up the long shots.`;
  if (r.dead.length) {
    const places = r.dead.length === 1 ? 'one place' : `${r.dead.length} places`;
    return `Your reel goes dead in ${places}. Cutting ${r.dead.length === 1 ? 'it' : 'them'} takes the reel from ${secs(r.duration)} to ${secs(r.durationAfter)}, which is ${secs(removed)} shorter.${zooms}`;
  }
  if (r.fixes.length) return `There is no dead air to cut, but some moments hold still for too long.${zooms}`;
  return 'No dead air and no shot that drags. The pacing is ready to post.';
}

function render(data) {
  const r = state.result;
  video.src = state.url;
  $('score').textContent = r.score;
  $('end').textContent = secs(r.duration);
  $('line').setAttribute('aria-valuemax', r.duration.toFixed(1));
  $('strip').replaceChildren(...data.thumbs);
  $('fix-head').hidden = !r.fixes.length;
  $('fixes').replaceChildren(...r.fixes.map(f => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    const t = document.createElement('time');
    const title = document.createElement('b');
    const why = document.createElement('span');
    t.textContent = `${f.from.toFixed(1)} to ${secs(f.to)}`;
    title.textContent = f.title;
    why.textContent = f.why;
    b.append(t, title, why);
    b.addEventListener('click', () => playPart(f));
    li.append(b);
    return li;
  }));
  $('zoom-row').hidden = !r.zooms.length;
  renderTight();
  $('copy').hidden = !r.fixes.length;
  $('status').textContent = '';
  setMode('original');
  moveHead(0);
}

const zoomsOn = () => ($('zoom').checked ? state.result.zooms : []);
const tightScore = () => ($('zoom').checked ? state.result.scoreAfter : state.result.scoreCut);

/** Everything that depends on whether zooms are on. */
function renderTight() {
  const r = state.result;
  const mark = (tag, d) => {
    const el = document.createElement(tag);
    el.style.left = `${(d.from / r.duration) * 100}%`;
    el.style.width = `${((d.to - d.from) / r.duration) * 100}%`;
    return el;
  };
  const changes = r.dead.length + zoomsOn().length > 0;
  $('dead').replaceChildren(...zoomsOn().map(z => mark('b', z)), ...r.dead.map(d => mark('i', d)));
  $('after').textContent = tightScore();
  $('after-box').hidden = !changes;
  $('summary').textContent = summary(r) + (r.hasSound ? '' : ' No sound was found, so this looks at the picture only.');
  modes[1].disabled = !changes;
  $('save').hidden = !changes;
  if (!changes) setMode('original');
  frameZoom();
}

function frameZoom() {
  const on = state.mode === 'tight' && zoomAt(zoomsOn(), video.currentTime);
  video.style.transform = on ? `scale(${ZOOM})` : '';
}

function drawGraph() {
  const r = state.result;
  const c = $('graph');
  if (!r || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth;
  const h = c.clientHeight;
  c.width = w * dpr;
  c.height = h * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const bar = (w * RULES.step) / r.duration;
  r.risk.forEach((v, i) => {
    const tall = 5 + v * (h - 22);
    g.fillStyle = colour(v);
    g.beginPath();
    g.roundRect(i * bar, h - tall, Math.max(1, bar - (bar > 4 ? 1.5 : 0.4)), tall, bar > 4 ? [2, 2, 0, 0] : 0);
    g.fill();
  });
  g.fillStyle = '#fff';
  for (const t of r.cuts) g.fillRect((t / r.duration) * w - 1, 0, 2, 9);
}

function moveHead(t) {
  const d = state.result.duration;
  $('head').style.left = `${Math.min(100, (t / d) * 100)}%`;
  $('clock').textContent = secs(t);
  $('line').setAttribute('aria-valuenow', t.toFixed(1));
  $('line').setAttribute('aria-valuetext', secs(t));
}

function setMode(mode) {
  state.mode = mode;
  modes.forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  if (state.result) frameZoom();
}

function follow() {
  if (!state.result) return;
  let t = video.currentTime;
  if (state.mode === 'tight') {
    const d = state.result.dead.find(x => t >= x.from - 0.01 && t < x.to - 0.02);
    if (d && d.to >= state.result.duration) video.pause();
    else if (d) { video.currentTime = d.to; t = d.to; }
  }
  if (state.stopAt !== null && t >= state.stopAt) { video.pause(); state.stopAt = null; }
  frameZoom();
  moveHead(t);
  if (!video.paused) requestAnimationFrame(follow);
}

async function play(from) {
  if (from !== undefined) video.currentTime = from;
  try { await video.play(); } catch { /* a newer action replaced this one */ }
}

function atEnd() {
  const last = state.mode === 'tight' ? state.result.keep.at(-1).to : state.result.duration;
  return video.currentTime >= last - 0.08;
}

function playPart(f) {
  setMode('original');
  state.stopAt = Math.min(state.result.duration, f.to + 0.4);
  play(Math.max(0, f.from - 0.4));
}

function togglePlay() {
  state.stopAt = null;
  if (!video.paused) return video.pause();
  return play(atEnd() ? 0 : undefined);
}

function seekTo(t) {
  state.stopAt = null;
  video.currentTime = Math.min(state.result.duration - 0.01, Math.max(0, t));
  moveHead(video.currentTime);
}

async function save() {
  if (state.saving) return;
  state.saving = true;
  video.pause();
  $('save').disabled = true;
  $('again').disabled = true;
  try {
    const { blob, ext } = await saveTightened(state.url, state.result.keep, zoomsOn(), p => {
      $('status').textContent = `Saving, ${Math.round(p * 100)}%. Keep this tab open.`;
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.name}-tightened.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    $('status').textContent = 'Saved to your downloads.';
  } catch {
    $('status').textContent = "The video couldn't be saved in this browser. Try Chrome or Edge.";
  }
  $('save').disabled = false;
  $('again').disabled = false;
  state.saving = false;
}

async function copy() {
  const r = state.result;
  const text = [`${state.name}: pacing score ${r.score}${modes[1].disabled ? '' : `, ${tightScore()} tightened`}`,
    ...r.fixes.map(f => `${f.from.toFixed(1)} to ${secs(f.to)}: ${f.title}. ${f.why}`)].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('status').textContent = 'Fix list copied.';
  } catch {
    $('status').textContent = "The fix list couldn't be copied. Allow clipboard access and try again.";
  }
}

$('file').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) start(f, f.name);
});
const trySample = async () => {
  try {
    const res = await fetch('sample/sample-reel.mp4');
    if (!res.ok) throw new Error();
    start(await res.blob(), 'sample-reel');
  } catch { $('error').textContent = ERRORS.sample; }
};
document.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', trySample));

// The small graph on the sample is its real result, worked out ahead of time.
$('sample-bars').append(...SAMPLE_RISK.map(v => {
  const i = document.createElement('i');
  i.style.height = `${6 + v * 94}%`;
  i.style.background = colour(v);
  return i;
}));
demo.addEventListener('timeupdate', () => { $('sample-bars').firstChild.style.left = `${(demo.currentTime / (demo.duration || 1)) * 100}%`; });
playDemo();
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', e => {
  e.preventDefault();
  $('drop').classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f && document.body.dataset.view !== 'reading' && !state.saving) start(f, f.name);
});
$('again').addEventListener('click', () => { video.pause(); show('start'); });
$('play').addEventListener('click', togglePlay);
video.addEventListener('click', togglePlay);
$('zoom').addEventListener('change', renderTight);
$('save').addEventListener('click', save);
$('copy').addEventListener('click', copy);
modes.forEach(b => b.addEventListener('click', () => { setMode(b.dataset.mode); state.stopAt = null; play(0); }));
video.addEventListener('play', () => { $('play').textContent = 'Pause'; video.parentElement.classList.add('playing'); follow(); });
video.addEventListener('pause', () => { $('play').textContent = 'Play'; video.parentElement.classList.remove('playing'); });
video.addEventListener('seeked', () => { if (state.result) { frameZoom(); moveHead(video.currentTime); } });

const line = $('line');
const fromPointer = e => {
  const box = line.getBoundingClientRect();
  seekTo(((e.clientX - box.left) / box.width) * state.result.duration);
};
line.addEventListener('pointerdown', e => { line.setPointerCapture(e.pointerId); fromPointer(e); });
line.addEventListener('pointermove', e => { if (line.hasPointerCapture(e.pointerId)) fromPointer(e); });
line.addEventListener('keydown', e => {
  const by = { ArrowLeft: -0.25, ArrowRight: 0.25 }[e.key];
  if (by) { e.preventDefault(); seekTo(video.currentTime + by); }
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
});
new ResizeObserver(drawGraph).observe($('graph'));
