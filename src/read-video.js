// Reads pictures and sound from a video file inside the browser. Nothing is uploaded.
import { RULES, loudness } from './analyse.js';
import { blurriness } from './content.js';

const W = 36;
const H = 64;
export const MAX_SECONDS = 180;

const once = (el, ok) => new Promise((resolve, reject) => {
  const done = () => { off(); resolve(); };
  const fail = () => { off(); reject(new Error('unreadable')); };
  const off = () => { el.removeEventListener(ok, done); el.removeEventListener('error', fail); };
  el.addEventListener(ok, done);
  el.addEventListener('error', fail);
});

export async function seek(video, t) {
  if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return;
  const ready = once(video, 'seeked');
  video.currentTime = t;
  await ready;
}

export async function openVideo(url) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const ready = once(video, 'loadeddata');
  video.src = url;
  await ready;
  return video;
}

async function readSound(blob, count) {
  try {
    const ctx = new OfflineAudioContext(1, 1, 22050);
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const mix = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < data.length; i++) mix[i] += data[i] / buf.numberOfChannels;
    }
    const db = loudness(mix, buf.sampleRate, count);
    if (!db.some(v => v > -60)) return null;
    let limit = 0;
    for (const v of mix) if (Math.abs(v) >= 0.99) limit++;
    const loudDb = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.9)];
    return { db, loudDb, clipped: limit / mix.length };
  } catch {
    return null; // no sound track, or one the browser can't read
  }
}

/** Frames per second, measured by playing a moment of the video. Null when the browser can't tell. */
async function frameRate(video) {
  if (!video.requestVideoFrameCallback) return null;
  const times = [];
  // Browsers only report frames for a video that is on the page.
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none';
  document.body.append(video);
  video.playbackRate = 0.5;
  const enough = new Promise(resolve => {
    const next = (_, m) => {
      times.push(m.mediaTime);
      if (times.length < 14) video.requestVideoFrameCallback(next); else resolve();
    };
    video.requestVideoFrameCallback(next);
  });
  try {
    await seek(video, 0);
    await video.play();
    await Promise.race([enough, new Promise(r => setTimeout(r, 1500))]);
  } catch { /* measured below from whatever arrived */ }
  video.pause();
  video.remove();
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter(d => d > 0.004).sort((a, b) => a - b);
  if (gaps.length < 5) return null;
  return Math.round(10 / gaps[gaps.length >> 1]) / 10;
}

/** Judged on the clearest of a few larger frames, so one blurry moment doesn't decide it. */
async function blurOf(video) {
  const c = document.createElement('canvas');
  const scale = Math.min(1, 540 / Math.min(video.videoWidth, video.videoHeight));
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  const found = [];
  for (const at of [0.15, 0.32, 0.5, 0.68, 0.85]) {
    await seek(video, video.duration * at);
    g.drawImage(video, 0, 0, c.width, c.height);
    const p = g.getImageData(0, 0, c.width, c.height).data;
    const grey = new Uint8Array(c.width * c.height);
    for (let i = 0; i < grey.length; i++) grey[i] = (p[i * 4] * 54 + p[i * 4 + 1] * 183 + p[i * 4 + 2] * 19) >> 8;
    const blur = blurriness(grey, c.width, c.height);
    if (blur !== null) found.push(blur);
  }
  return found.sort((a, b) => a - b)[Math.min(1, found.length - 1)] ?? null;
}

export async function readVideo(blob, url, onProgress = () => {}) {
  const video = await openVideo(url);
  const { duration, videoWidth, videoHeight } = video;
  if (!Number.isFinite(duration) || duration < 1 || !videoWidth) throw new Error('unreadable');
  if (duration > MAX_SECONDS) throw new Error('too-long');

  const count = Math.floor(duration / RULES.step);
  const small = document.createElement('canvas');
  small.width = W;
  small.height = H;
  const g = small.getContext('2d', { willReadFrequently: true });

  const thumbs = [];
  const thumbEvery = Math.max(1, Math.floor(count / 16));
  const sound = readSound(blob, count);
  const frames = [];

  for (let i = 0; i < count; i++) {
    await seek(video, Math.min(duration - 0.02, i * RULES.step + 0.01));
    g.drawImage(video, 0, 0, W, H);
    const rgba = g.getImageData(0, 0, W, H).data;
    const pixels = new Uint8Array(W * H * 3);
    let light = 0;
    for (let p = 0, q = 0; p < rgba.length; p += 4) {
      pixels[q++] = rgba[p];
      pixels[q++] = rgba[p + 1];
      pixels[q++] = rgba[p + 2];
      light += 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
    }
    frames.push({ pixels, brightness: light / (W * H) / 255 });
    if (i % thumbEvery === 0) {
      const c = document.createElement('canvas');
      c.height = 112;
      c.width = Math.round((112 * videoWidth) / videoHeight);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      thumbs.push(c);
    }
    onProgress((i + 1) / count);
  }
  const heard = await sound;
  const blur = await blurOf(video);
  const fps = await frameRate(video);
  const facts = {
    width: videoWidth,
    height: videoHeight,
    fps,
    blur,
    brightness: frames.reduce((s, f) => s + f.brightness, 0) / frames.length,
    loudDb: heard ? heard.loudDb : null,
    clipped: heard ? heard.clipped : 0,
  };
  return { frames, db: heard ? heard.db : null, duration, thumbs, facts, width: videoWidth, height: videoHeight };
}
