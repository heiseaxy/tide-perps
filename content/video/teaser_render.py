"""Teaser picture. TIDE_WORK=<scratch> python teaser_render.py OUT.mp4 AUDIO.wav [--still T ...]"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
from film import *
import timeline as T

MOVES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "chart_data.json")))
REC = json.load(open(f"{WORK}/rec/log.json"))
MARKS = dict(REC["marks"])


def clip(name, t, lut, zoom=1.0, cx=.5, cy=.5, gain=1.0, lift=0):
    f = frames("shots/" + name)
    return tone(cover(still(f[min(len(f) - 1, max(0, int(t * FPS)))]), zoom, cx, cy), lut, gain, lift)


def rec(mark, dt):
    want = MARKS[mark] + dt
    return still(f"{WORK}/rec/" + min(REC["frames"], key=lambda f: abs(f[1] - want))[0])


def words(im, t, lines, size, times, y=None, x=110, colours=None):
    """Big type. Each line lands on its own beat with a short push."""
    f = font("league-gothic", size)
    step = int(size * .92)
    y = y or (H + step * len(lines)) // 2 - int(size * .1)
    for i, s in enumerate(lines):
        u = (t - times[i]) / .16
        if u > 0:
            text(im, (x, y - step * (len(lines) - 1 - i) + int(26 * (1 - ease(u)))), s, f, (colours or {}).get(i, BONE), min(1, u))


def candles(t):
    im = Image.new("RGB", (W, H), VOID)
    d = ImageDraw.Draw(im)
    r = MOVES["token"][-70:]
    p = np.cumsum(r); lo, hi = p.min() - 6, p.max() + 6
    Y = lambda v: H - (v - lo) / (hi - lo) * H
    for i in range(1, len(p)):
        x = i * W / 69 - 14
        c = TEAL if p[i] > p[i - 1] else RED
        d.line([(x, Y(max(p[i], p[i - 1]) + 1.6)), (x, Y(min(p[i], p[i - 1]) - 1.6))], fill=c, width=3)
        d.rectangle([x - 9, Y(max(p[i], p[i - 1])), x + 9, Y(min(p[i], p[i - 1])) + 2], fill=c)
    return np.asarray(cover(im, 1.05 + .25 * t)).astype(np.float32) * .62


def water(t):
    """Real TVL of the markets on Tide over the past year, filling like a tide."""
    v = np.array(MOVES["all_tvl"], float)
    v = np.interp(np.linspace(0, len(v) - 1, W), np.arange(len(v)), v)
    top = 1080 - (v - v.min() * .55) / (v.max() - v.min() * .55) * 640 * (.55 + .45 * ease(t / .7))
    depth = (yy - top[None, :]).astype(np.float32)
    shade = np.interp(yy, [420, 1080], [.8, .12])[..., None]
    a = np.where(depth[..., None] > 0, np.array(TEAL, np.float32) * shade, np.array(VOID, np.float32))
    return np.where(np.abs(depth)[..., None] < 3.5, np.array(BONE, np.float32), a).astype(np.float32)


def calm(t):
    im = Image.new("RGB", (W, H), VOID)
    d = ImageDraw.Draw(im)
    big, num, lab, mono = font("league-gothic", 128), font("league-gothic", 190), font("manrope", 34, 600), font("jetbrains-mono", 22, 500)
    text(im, (110, 170), "A CALMER NUMBER TO TRADE", big, BONE, min(1, t / .16))
    n = len(MOVES["token"])
    for y, key, c, name, val, start in ((410, "token", RED, "Uniswap token price", "2.4%", .35), (770, "tvl", TEAL, "Uniswap TVL", "1.0%", 1.0)):
        u = smooth((t - start) / .9)
        if u <= 0:
            continue
        for i in range(int(n * u)):
            x = 110 + i * 1230 / n
            m = MOVES[key][i] * 10  # same scale for both rows
            m = max(-165, min(165, m))
            d.rectangle([x, y - max(m, 0), x + 2, y - min(m, 0) + 1], fill=c)
        a = min(1, (t - start) / .3)
        text(im, (1420, y + 40), val, num, c, a)
        text(im, (1420, y + 92), name, lab, BONE, a)
    text(im, (110, 1010), "Typical daily move over the past year (median). Data: DefiLlama", mono, (160, 155, 140), min(1, t / .5))
    return np.asarray(im).astype(np.float32)


def app(mark, dt, t, word, colour):
    # push in on the order ticket of the real app
    z = 1.75 + .22 * smooth(t / 2)
    a = np.asarray(cover(rec(mark, dt), z, 1.0, .52)).astype(np.float32) * np.interp(xx / W, [.1, .72], [.22, 1])[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    text(im, (110, 700 + int(30 * (1 - ease(t / .16)))), word, font("league-gothic", 420), colour, min(1, t / .1))
    return im


def draw(n):
    t = n / FPS
    if t < T.BUT:
        a = clip("crowd", 3 + t * .8, WARM, 1.02 + .05 * t, gain=1.05) * VIGNETTE * FLOOR
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        words(im, t, ["PEOPLE HAVE ALWAYS", "HAD CONVICTIONS"], 210, [.3, 1.0], y=1000)
    elif t < T.NOISE:
        u = t - T.BUT
        a = clip("paper", .3 + u, WARM, 1.0 + .05 * u, gain=1.45) * VIGNETTE * FLOOR
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        words(im, u, ["BUT TO TRADE ONE,", "YOU TRADED THE NOISE"], 210, [0, 1.0], y=1000, colours={1: ORANGE})
    elif t < T.SILENCE:
        if t < T.RUSH:
            k = int((t - T.NOISE) / .5); u = (t - T.NOISE) % .5; word = T.NOISE_CARDS[k][1]
        else:  # the same four again, twice as fast and closer
            k = int((t - T.RUSH) / .25); u = (t - T.RUSH) % .25; word = T.NOISE_CARDS[k][1]
        z = 1.25 + .3 * u + (.35 if t >= T.RUSH else 0)
        a = [lambda: clip("paper", 2.6 + u, WARM, z + .3, .6, .4, 1.45), lambda: tone(cover(still(f"{WORK}/pics/01.jpg"), z + .25 * u, .5, .3), WARM, 1.1),
             lambda: clip("crowd", 3.5 + 2 * u, HOT, z + .2), lambda: candles(u)][k]() * VIGNETTE * .72
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        text(im, (W // 2, 660), word, font("league-gothic", 380), BONE, 1, "ms")
    elif t < T.HERE:
        return finish(np.full((H, W, 3), 7, np.float32), n, 3)
    elif t < T.TVL:
        u = t - T.HERE
        f = frames("tide")
        a = np.asarray(cover(still(f[min(len(f) - 1, int(u * FPS))]), 1.0)).astype(np.float32) * LEFT_SHADE
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        words(im, u, ["NOW TRADE", "WHAT PEOPLE DO", "WITH THEIR MONEY"], 215, [0, .5, 1.0])
    elif t < T.CALM:
        u = t - T.TVL
        if u < 1.5:
            a = clip("shore", 3.6 + 3.4 * u, COOL, 1.05 + .06 * u); w, c = "MONEY IN", BONE
        elif u < 3:
            a = clip("shore", 17 + 4 * (u - 1.5), HOT, 1.05); w, c = "MONEY OUT", BONE
        else:
            a = water(u - 3); w, c = "THAT IS TVL", BONE
        a = a * VIGNETTE * .7 if u < 3 else a
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        words(im, u % 1.5 if u < 3 else u - 3, [w], 400, [0], y=640 if u < 3 else 390, colours={0: c})
    elif t < T.LONG:
        im = calm(t - T.CALM)
        im = Image.fromarray(im.astype(np.uint8))
    elif t < T.SHORT:
        im = app("position", 2.0, t - T.LONG, "LONG", TEAL)
    elif t < T.MOUTH:
        im = app("side", T_SHORT, t - T.SHORT, "SHORT", RED)
    elif t < T.LOGO:
        u = t - T.MOUTH
        a = clip("hands", u * 1.4, WARM, 1.05 + .06 * u, gain=1.5) * VIGNETTE * FLOOR
        im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        words(im, u, ["PUT YOUR MONEY", "WHERE YOUR MOUTH IS"], 225, [0, 1.0], y=1000, colours={1: ORANGE})
    else:
        u = t - T.LOGO
        a = np.asarray(cover(still(frames("tide")[-1]), 1.02 + .02 * u)).astype(np.float32) * .5
        im = Image.fromarray(a.astype(np.uint8))
        s = 190
        im.paste(logo(s), (W // 2 - 300, 350), logo(s))
        text(im, (W // 2 - 75, 545), "TIDE", font("league-gothic", 270), BONE)
        text(im, (W // 2, 690), "Trade the tide", font("manrope", 62, 600), BONE, (u - .8) / .3, "ms")
        if u > 3:
            im = Image.fromarray((np.asarray(im) * max(0, 1 - (u - 3) / .9)).astype(np.uint8))
    return finish(np.asarray(im).astype(np.float32), n)


T_SHORT = 1.05  # seconds into the "side" step when Short is selected

if __name__ == "__main__":
    render(draw, int(T.DURATION * FPS), sys.argv[1], sys.argv[2])
