"""Draws the sample reel, with mistakes on purpose: a dead start, two pauses, one long still shot.
Usage: python tools/make_sample.py <folder with v0.wav..v4.wav> <output.mp4>   (needs Pillow, numpy, ffmpeg)"""
import math, subprocess, sys, wave, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

voice_dir, out = sys.argv[1], sys.argv[2]
W, H, FPS, SR = 540, 960, 30, 22050
FONT = os.path.join(os.environ.get("WINDIR", "C:/Windows"), "Fonts", "seguibl.ttf")
font = lambda s: ImageFont.truetype(FONT, s)
INK, WHITE = (20, 32, 43), (255, 255, 255)

def load(i):
    with wave.open(f"{voice_dir}/v{i}.wav") as w:
        x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    loud = np.where(np.abs(x) > 0.01)[0]
    return x[max(0, loud[0] - 400):loud[-1] + 1200]

v = [load(i) for i in range(5)]
L = [len(x) / SR for x in v]
# (kind, seconds, voice, words, background)
shots = [
    ("title", 1.6, None, "", (47, 143, 131)),
    ("clips", L[0], 0, "Your reel is losing people", (47, 143, 131)),
    ("bars", L[1], 1, "You start too slow", (255, 90, 54)),
    ("hold", 1.3, None, "You start too slow", (255, 90, 54)),
    ("still", L[2], 2, "You hold every shot too long", (241, 196, 83)),
    ("still", 1.2, None, "You hold every shot too long", (241, 196, 83)),
    ("clips", L[3], 3, "You leave the pauses in", (72, 84, 196)),
    ("bars", L[4], 4, "Cut them and people stay", (47, 143, 131)),
    ("hold", 1.4, None, "Cut them and people stay", (47, 143, 131)),
]
ease = lambda x: 1 - (1 - min(1, max(0, x))) ** 3

def words(d, text, t, secs, settled):
    ws, size = text.split(), 84
    lines, line = [], []
    for w in ws:
        if line and d.textlength(" ".join(line + [w]), font=font(size)) > W - 70:
            lines.append(line); line = []
        line.append(w)
    lines.append(line)
    y, n = 150, 0
    for ln in lines:
        x = 38
        for w in ln:
            p = 1 if settled else ease((t - n * min(.32, secs * .8 / len(ws))) / .22)
            if p > 0:
                d.text((x, y + (1 - p) * 60), w, font=font(size), fill=WHITE if p > .5 else INK)
            x += d.textlength(w + " ", font=font(size)); n += 1
        y += 96

def scene(kind, t, secs, text, bg):
    im = Image.new("RGB", (W, H), bg); d = ImageDraw.Draw(im)
    if kind == "title":
        d.rounded_rectangle((70, 380, 470, 580), 28, fill=INK); d.text((118, 440), "my reel", font=font(72), fill=WHITE)
        return im
    frozen = kind in ("hold", "still")
    k = secs if kind == "hold" else 0 if kind == "still" else t
    if kind == "clips":
        for r in range(4):
            off = (k * (260 + 90 * r) * (1 if r % 2 else -1)) % 330
            for c in range(-2, 4):
                x = c * 165 + off * (1 if r % 2 else 1) - 165
                col = [(255, 255, 255), INK, (255, 210, 120)][(r + c) % 3]
                d.rounded_rectangle((x, 560 + r * 88, x + 148, 632 + r * 88), 14, fill=col)
    else:
        for i in range(9):
            a = .25 + .75 * abs(math.sin(i * 1.7 + (0 if frozen else k * 7)))
            d.rounded_rectangle((40 + i * 52, 900 - 330 * a, 78 + i * 52, 900), 12, fill=INK if i % 3 else WHITE)
    words(d, text, t, secs, frozen)
    return im

total = sum(s[1] for s in shots)
mix = np.zeros(int(total * SR) + SR, np.float32)
at = 0.0
for kind, secs, vi, _, _ in shots:
    if vi is not None:
        i = int(at * SR)
        mix[i:i + len(v[vi])] += v[vi] * .9
        for b in np.arange(0, secs, .46):  # a light beat under the voice
            n = int(.12 * SR); tt = np.arange(n) / SR; j = i + int(b * SR)
            mix[j:j + n] += .22 * np.sin(2 * np.pi * (90 - 200 * tt) * tt) * np.exp(-tt * 28)
    at += secs
with wave.open(f"{voice_dir}/mix.wav", "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(mix[:int(total * SR)], -1, 1) * 32767).astype(np.int16).tobytes())

enc = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
    "-i", f"{voice_dir}/mix.wav", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-g", "15", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
f = 0; at = 0.0
for kind, secs, _, text, bg in shots:
    while f / FPS < at + secs:
        enc.stdin.write(scene(kind, f / FPS - at, secs, text, bg).tobytes()); f += 1
    at += secs
enc.stdin.close(); sys.exit(enc.wait())
