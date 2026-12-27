// Records the kept parts of a video into a new file, in the browser, in real time.
import { zoomAt } from './analyse.js';
import { openVideo, seek } from './read-video.js';

export const ZOOM = 1.12;
export const ZOOM_Y = 0.42; // a little above the middle, where faces usually are

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

export async function saveTightened(url, keep, zooms, onProgress = () => {}) {
  const type = window.MediaRecorder && TYPES.find(t => MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('unsupported');

  const video = await openVideo(url);
  video.muted = false;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const g = canvas.getContext('2d');
  const draw = () => {
    const { width: w, height: h } = canvas;
    const z = zoomAt(zooms, video.currentTime) ? ZOOM : 1;
    g.drawImage(video, (w - w / z) / 2, (h - h / z) * ZOOM_Y, w / z, h / z, 0, 0, w, h);
  };
  const audio = new AudioContext();
  await audio.resume();
  const out = audio.createMediaStreamDestination();
  audio.createMediaElementSource(video).connect(out); // to the file only, not the speakers

  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...out.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 });
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const stopped = new Promise(r => { rec.onstop = r; });

  const total = keep.reduce((s, k) => s + k.to - k.from, 0);
  let done = 0;
  let running = false;
  // Browsers stop drawing hidden tabs, so wait until the person comes back.
  const onVisibility = () => {
    if (!running) return;
    if (document.hidden) { rec.pause(); video.pause(); }
    else video.play().then(() => rec.state === 'paused' && running && rec.resume()).catch(() => {});
  };
  document.addEventListener('visibilitychange', onVisibility);
  try {
    for (const k of keep) {
      await seek(video, k.from);
      draw();
      await video.play();
      if (rec.state === 'inactive') rec.start(250); else rec.resume();
      running = true;
      if (document.hidden) onVisibility();
      await new Promise(resolve => {
        const tick = () => {
          draw();
          onProgress(Math.min(1, (done + video.currentTime - k.from) / total));
          if (video.currentTime >= k.to - 0.015 || video.ended) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      });
      running = false;
      rec.pause();
      video.pause();
      done += k.to - k.from;
    }
  } finally {
    document.removeEventListener('visibilitychange', onVisibility);
    if (rec.state !== 'inactive') { rec.stop(); await stopped; }
    audio.close();
    video.removeAttribute('src');
    video.load();
  }
  return { blob: new Blob(chunks, { type: type.split(';')[0] }), ext: type.startsWith('video/mp4') ? 'mp4' : 'webm' };
}
