// Reads pictures and sound from a video file inside the browser. Nothing is uploaded.
import { RULES, loudness } from './analyse.js';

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
    return db.some(v => v > -60) ? db : null;
  } catch {
    return null; // no sound track, or one the browser can't read
  }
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
  return { frames, db: await sound, duration, thumbs, width: videoWidth, height: videoHeight };
}
