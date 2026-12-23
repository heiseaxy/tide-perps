"""Explainer: the recorded app journey, waits removed, with captions.
TIDE_WORK=<scratch> python explainer_render.py OUT.mp4 AUDIO.wav [--still T ...]   (--plan prints the timing)"""
import bisect, json, sys
import numpy as np
from PIL import Image, ImageDraw
from film import *

REC = json.load(open(f"{WORK}/rec/log.json"))
MARKS, TIMES = dict(REC["marks"]), [f[1] for f in REC["frames"]]
# step of the recording, end step, shortest time on screen, caption, zoom (scale, x, y), zoom start
STEPS = [
    ("intro", "tvl", 4.5, "Go long or short on the money inside DeFi.", (1.0, .5, .5), 0),
    ("tvl", "pick", 6.0, "That money is called TVL: total value locked. It rises and falls like a tide.", (1.0, .5, .5), 0),
    ("pick", "chart", 4.0, "Pick a protocol. More are on the way.", (1.2, 0, 0), .5),
    ("chart", "connect", 4.5, "See a full year of its TVL.", (1.22, 0, .25), .5),
    ("connect", "funds", 4.0, "Connect a Stellar wallet.", (1.2, .5, .45), .6),
    ("funds", "side", 7.5, "Add funds. Only you can take them out.", (1.35, .5, .5), .2),
    ("side", "open", 6.0, "Long if it grows. Short if it shrinks. Up to 5×.", (1.5, 1.0, .45), .1),
    ("open", "position", 2.6, "Open the trade.", (1.5, 1.0, .85), 0),
    ("position", "close", 7.0, "Your entry and your liquidation level, on the chart. No funding. No expiry.", (1.22, 0, .7), 1.0),
    ("close", "withdraw", 5.0, "Close when you are ready.", (1.2, .4, .75), .2),
    ("withdraw", "end", 6.0, "And take your money back to your wallet.", (1.3, .55, .5), 1.2),
]
END = 4.0
AW, AH = 1680, 945  # the app window


def footage(a, b):
    """Recording times shown for this step at 30 fps, with the network waits taken out."""
    keep, t = [], MARKS[a]
    for w0, w1 in REC["waits"]:
        if MARKS[a] <= w0 < MARKS[b]:
            keep.append((t, w0)); t = w1
    if b != "end":  # the film leaves on the last click
        keep.append((t, MARKS[b]))
    return [x for s, e in keep for x in np.arange(s, e, 1 / FPS)]


PLAN, start = [], 0
for a, b, least, cap, zoom, at in STEPS:
    src = footage(a, b)
    count = max(len(src), round(least * FPS))
    PLAN.append((start, count, src, cap, zoom, at)); start += count
TOTAL = start + round(END * FPS)
DURATION = TOTAL / FPS
STARTS = [p[0] for p in PLAN]


def draw(n):
    if n >= start:
        u = (n - start) / FPS
        a = np.asarray(cover(still(frames("tide")[-1]), 1.02 + .02 * u)).astype(np.float32) * .5
        im = Image.fromarray(a.astype(np.uint8))
        im.paste(logo(190), (W // 2 - 300, 350), logo(190))
        text(im, (W // 2 - 75, 545), "TIDE", font("league-gothic", 270), BONE)
        text(im, (W // 2, 690), "Trade the tide", font("manrope", 62, 600), BONE, (u - .5) / .3, "ms")
        if u > END - .8:
            im = Image.fromarray((np.asarray(im) * max(0, (END - u) / .8)).astype(np.uint8))
        return finish(np.asarray(im).astype(np.float32), n, 4)
    k = bisect.bisect_right(STARTS, n) - 1
    s, count, src, cap, (z, cx, cy), at = PLAN[k]
    i, u, left = n - s, (n - s) / FPS, (s + count - n) / FPS
    t = src[min(i, len(src) - 1)]
    f = REC["frames"][max(0, bisect.bisect_right(TIMES, t) - 1)][0]
    push = min(smooth((u - at) / .9), smooth(left / .6))  # in, then back out before the next step
    app = cover(still(f"{WORK}/rec/{f}"), 1 + (z - 1) * push, cx, cy).resize((AW, AH), Image.LANCZOS)
    im = Image.new("RGB", (W, H), VOID)
    im.paste(app, ((W - AW) // 2, 24))
    d = ImageDraw.Draw(im)
    d.rectangle([(W - AW) // 2 - 1, 23, (W + AW) // 2, 24 + AH], outline=(70, 62, 50))
    # the caption has its own strip, so it never covers the app
    fnt = font("manrope", 46, 700)
    a = min(1, u / .2, left / .15)
    x = (W - AW) // 2
    d.rectangle([x, 1002, x + 8, 1054], fill=tuple(int(c * a) for c in ORANGE))
    text(im, (x + 34, 1044), cap, fnt, BONE, a)
    return np.asarray(im)


if __name__ == "__main__":
    if "--plan" in sys.argv:
        for s, c, src, cap, *_ in PLAN:
            print(f"{s/FPS:5.1f}-{(s+c)/FPS:5.1f}  footage {len(src)/FPS:4.1f}s  {cap}")
        print("total", DURATION)
    else:
        render(draw, TOTAL, sys.argv[1], sys.argv[2])
