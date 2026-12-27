import { analyse, RULES, zoomAt } from './analyse.js';
import { breakdown, openingNotes, quality, swipeRisk } from './content.js';
import { ambient } from './ambient.js';
import { SAMPLE_RISK } from './sample-risk.js';
import { openVideo, readVideo, seek } from './read-video.js';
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
    drawCover();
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
  $('no-fixes').hidden = r.fixes.length > 0;
  renderContent(data);
  pickTab('fixes');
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
  renderSwipe(changes);
  $('save').hidden = !changes;
  if (!changes) setMode('original');
  frameZoom();
}

function frameZoom() {
  const on = state.mode === 'tight' && zoomAt(zoomsOn(), video.currentTime);
  video.style.transform = on ? `scale(${ZOOM})` : '';
}

const MARKS = {
  good: 'M5 10.5l3.4 3.4L15 7',
  okay: 'M10 5v6M10 14.6v.1',
  bad: 'M6 6l8 8M14 6l-8 8',
};
const WORDS = { good: 'Good', okay: 'Could be better', bad: 'Needs fixing' };

/** Builds an element from a tag, a class and its children. Text is always added as text, never as HTML. */
function el(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}

function markOf(state) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', `mark ${state}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', WORDS[state]);
  const p = document.createElementNS(svg.namespaceURI, 'path');
  for (const [k, v] of Object.entries({ d: MARKS[state], fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
  svg.append(p);
  return svg;
}

function renderSwipe(changes) {
  const r = state.result;
  const now = swipeRisk(r.risk);
  const then = swipeRisk($('zoom').checked ? r.riskZoom : r.riskCut);
  for (const [id, app] of [['ig', 'instagram'], ['yt', 'youtube']]) {
    const after = !changes ? '' : then[app].level === now[app].level
      ? el('span', '', 'Same when tightened')
      : el('span', '', el('b', then[app].level, then[app].level), ' when tightened');
    $(id).replaceChildren(el('b', now[app].level, now[app].level), after);
  }
}

function renderContent(data) {
  const r = state.result;
  $('notes').replaceChildren(...openingNotes(r).map(n => el('li', '', markOf(n.good ? 'good' : 'bad'), n.text)));

  const q = quality(data.facts);
  state.quality = q;
  $('verdict').textContent = `${q.verdict}.`;
  $('checks').replaceChildren(...q.checks.map(c => el('li', '', markOf(c.state), el('b', '', c.name), el('span', '', c.value), el('span', '', c.note))));

  const b = breakdown(data, r);
  state.cover = b.cover;
  $('decoded').textContent = `${b.shots.length === 1 ? 'One shot' : `${b.shots.length} shots, ${secs(b.averageShot)} each on average`}. Something moves ${b.moving}% of the time, and there is sound ${b.heard}% of the time.`;
  $('shots').replaceChildren(...b.shots.map((s, i) => {
    const btn = el('button', s.risk >= RULES.risky ? 'bad' : s.risk >= 0.3 ? 'okay' : 'good', el('b', '', `Shot ${i + 1}`), el('span', '', `${secs(s.to - s.from)} long`));
    btn.addEventListener('click', () => playPart(s, 0));
    return el('li', '', btn);
  }));
  $('colours').replaceChildren(...b.colours.map(c => { const i = el('i'); i.style.background = c; return i; }));
  $('cover-at').textContent = `At ${secs(b.cover)}`;
}

async function drawCover() {
  const url = state.url;
  try {
    const v = await openVideo(url);
    await seek(v, state.cover);
    if (url !== state.url) return; // another reel was opened meanwhile
    const c = $('cover');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
  } catch { /* the frame stays empty, the rest of the report still works */ }
}

const tabs = [...document.querySelectorAll('[role=tab]')];
function pickTab(name, focus) {
  for (const t of tabs) {
    const on = t.id === `tab-${name}`;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
    if (on && focus) t.focus();
  }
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

function playPart(f, lead = 0.4) {
  setMode('original');
  state.stopAt = Math.min(state.result.duration, f.to + (lead || -0.03));
  play(Math.max(0, f.from - lead));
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
  const swipe = swipeRisk(r.risk);
  const text = [`${state.name}: pacing score ${r.score}${modes[1].disabled ? '' : `, ${tightScore()} tightened`}`,
    `Swipe risk: Instagram ${swipe.instagram.level}, YouTube ${swipe.youtube.level}`,
    `Quality: ${state.quality.verdict}`,
    ...state.quality.checks.filter(c => c.state !== 'good').map(c => `${c.name}, ${c.value}: ${c.note}`),
    ...r.fixes.map(f => `${f.from.toFixed(1)} to ${secs(f.to)}: ${f.title}. ${f.why}`)].join('\n');
  try {
    await navigator.clipboard.writeText(text);
    $('status').textContent = 'Report copied.';
  } catch {
    $('status').textContent = "The report couldn't be copied. Allow clipboard access and try again.";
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
$('save-cover').addEventListener('click', () => $('cover').toBlob(blob => {
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${state.name}-cover.jpg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  $('status').textContent = 'Cover saved to your downloads.';
}, 'image/jpeg', 0.94));
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pickTab(t.id.slice(4)));
  t.addEventListener('keydown', e => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pickTab(tabs[(to + tabs.length) % tabs.length].id.slice(4), true);
  });
});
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
