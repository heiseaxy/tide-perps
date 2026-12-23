"""Shared by both films: fonts, colours, one grade and one grain over everything, parallel rendering."""
import os, re, subprocess, sys
from functools import lru_cache
from multiprocessing import get_context
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
WORK = os.environ["TIDE_WORK"]  # scratch folder: clips/, fonts/, tide/, rec/
VOID, BONE, ORANGE, TEAL, RED = (7, 7, 7), (243, 237, 216), (253, 138, 70), (95, 208, 191), (255, 98, 82)


@lru_cache(None)
def font(name, size, weight=None):
    f = ImageFont.truetype(f"{WORK}/fonts/{name}.ttf", size)
    if weight:
        f.set_variation_by_axes([weight])
    return f


def ramp(mid):
    """Shadows go to void, mid-tones to one brand colour, highlights to bone."""
    x = np.arange(256) / 255
    return np.stack([np.interp(x, [0, .12, .58, 1], [VOID[c], VOID[c] + 3, mid[c] * .78, BONE[c]]) for c in range(3)], 1).astype(np.float32)


WARM, COOL, HOT = ramp(ORANGE), ramp(TEAL), ramp(RED)


def cover(im, zoom=1.0, cx=.5, cy=.5):
    w, h = im.size
    s = min(w / W, h / H) / zoom
    cw, ch = W * s, H * s
    x, y = (w - cw) * cx, (h - ch) * cy
    return im.resize((W, H), Image.BICUBIC, box=(x, y, x + cw, y + ch))


@lru_cache(maxsize=90)
def still(path):
    return Image.open(path).convert("RGB")


@lru_cache(None)
def frames(folder):
    return sorted(f"{WORK}/{folder}/{f}" for f in os.listdir(f"{WORK}/{folder}") if f.endswith(".jpg"))


def tone(im, lut, gain=1.0, lift=0):
    g = np.asarray(im.convert("L")).astype(np.float32)
    return lut[np.clip((g - lift) * gain, 0, 255).astype(np.uint8)]


yy, xx = np.mgrid[0:H, 0:W]
VIGNETTE = (1 - .42 * (((xx / W - .5) / .62) ** 2 + ((yy / H - .5) / .62) ** 2)).clip(.35, 1)[..., None].astype(np.float32)
LEFT_SHADE = np.interp(xx / W, [0, .75], [.42, 1])[..., None].astype(np.float32)
FLOOR = np.interp(yy / H, [.34, .62], [1, .13])[..., None].astype(np.float32)  # dark floor for type
GRAIN = [np.random.default_rng(i).normal(0, 1, (H, W, 1)).astype(np.float32) for i in range(6)]


def finish(a, n, grain=4.5):
    return np.clip(a + GRAIN[n % 6] * grain, 0, 255).astype(np.uint8)


def text(im, xy, s, f, fill, a=1.0, anchor="ls"):
    if a <= 0:
        return
    if a >= 1:
        ImageDraw.Draw(im).text(xy, s, font=f, fill=fill, anchor=anchor)
        return
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).text(xy, s, font=f, fill=int(255 * a), anchor=anchor)
    im.paste(Image.new("RGB", im.size, fill), (0, 0), m)


def ease(u):
    u = min(1, max(0, u))
    return 1 - (1 - u) ** 3


def smooth(u):
    u = min(1, max(0, u))
    return u * u * (3 - 2 * u)


def logo(size, colour=BONE):
    """client/public/tide.svg, drawn at any size."""
    k = size * 3 / 40
    im = Image.new("RGBA", (size * 3, size * 3), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.pieslice([9 * k, 9 * k, 31 * k, 31 * k], 180, 360, fill=ORANGE)
    for y in (26, 34):
        pts = []
        for x0, up in ((2, 1), (20, -1)):
            p = [(x0, y), (x0 + 6, y - 7), (x0 + 12, y + 5), (x0 + 18, y)]
            for i in range(41):
                t = i / 40
                b = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3]
                pts.append((sum(b[j] * p[j][0] for j in range(4)) * k, sum(b[j] * p[j][1] for j in range(4)) * k))
        d.line(pts, fill=colour, width=int(3.6 * k), joint="curve")
    return im.resize((size, size), Image.LANCZOS)


def render(draw, total, out, audio, workers=4):
    """draw(n) gives frame n. Stills: pass --still 1.5 9 ... Whole film: split across processes, then joined."""
    if "--still" in sys.argv:
        for t in sys.argv[sys.argv.index("--still") + 1:]:
            Image.fromarray(draw(int(float(t) * FPS))).save(f"{WORK}/still_{float(t):05.1f}.png")
        return

    def part(k, a, b):
        p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                              "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-maxrate", "14M", "-bufsize", "28M", "-pix_fmt", "yuv420p", "-threads", "2", f"{WORK}/part{k}.mp4"], stdin=subprocess.PIPE)
        for n in range(a, b):
            p.stdin.write(draw(n).tobytes())
        p.stdin.close()
        if p.wait():
            sys.exit(1)

    cuts = [round(total * i / workers) for i in range(workers + 1)]
    ps = [get_context("fork").Process(target=part, args=(k, cuts[k], cuts[k + 1])) for k in range(workers)]
    [p.start() for p in ps]; [p.join() for p in ps]
    if any(p.exitcode for p in ps):
        sys.exit("a part failed")
    with open(f"{WORK}/parts.txt", "w") as f:
        f.writelines(f"file 'part{k}.mp4'\n" for k in range(workers))
    log = subprocess.run(["ffmpeg", "-nostats", "-i", audio, "-af", "ebur128=framelog=quiet", "-f", "null", "-"], capture_output=True, text=True).stderr
    gain = -14 - float(re.findall(r"I:\s+(-[\d.]+) LUFS", log)[-1])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-i", f"{WORK}/parts.txt", "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                    "-af", f"volume={gain:.1f}dB,alimiter=limit=-1.5dB:level=false,aresample=48000", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-shortest", out], check=True)
    for k in range(workers):
        os.remove(f"{WORK}/part{k}.mp4")
    print("wrote", out)
