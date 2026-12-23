"""Make the teaser's score and effects from nothing (no samples, no licences).
Usage: python teaser_audio.py OUT.wav"""
import sys, wave
import numpy as np
import timeline as T

SR, BEAT = 44100, 60 / T.BPM
N = int(SR * T.DURATION)
rng = np.random.default_rng(11)
s = lambda t: int(round(t * SR))
decay = lambda n, d: np.exp(-np.arange(n) / (d * SR))


def put(bus, x, t, g=1.0):
    i = s(t)
    j = min(len(bus), i + len(x))
    if 0 <= i < j:
        bus[i:j] += g * x[: j - i]


def band(x, lo=0, hi=0):
    f = np.fft.rfftfreq(len(x), 1 / SR)
    m = np.ones_like(f)
    if lo: m /= 1 + (lo / np.maximum(f, 1)) ** 4
    if hi: m /= 1 + (f / hi) ** 4
    return np.fft.irfft(np.fft.rfft(x) * m, len(x))


def norm(x):
    return x / (np.abs(x).max() + 1e-9)


def sweep(dur, f0, f1, q=0.4, block=2048):
    n = s(dur); out = np.zeros(n + block); win = np.hanning(block); f = np.fft.rfftfreq(block, 1 / SR)
    for a in range(0, n, block // 2):
        c = f0 * (f1 / f0) ** (a / n)
        seg = np.fft.irfft(np.fft.rfft(rng.standard_normal(block) * win) * np.exp(-0.5 * ((f - c) / (c * q)) ** 2), block)
        out[a:a + block] += seg * win
    return norm(out[:n])


def saw(f, n, det=0.0, top=9000):
    t = np.arange(n) / SR
    return sum(np.sin(2 * np.pi * f * (1 + det) * h * t + h) / h for h in range(1, int(min(40, top / f)) + 1))


def brass(root, dur, power=1.0):
    """The braam: stacked low saws that open up, then close."""
    n = s(dur); x = np.zeros(n)
    for r, g in ((1, 1), (1.5, .55), (2, .7), (3, .25), (.5, .9)):
        for d in (-.006, 0, .007):
            x += g * saw(root * r, n, d, 3500)
    bright, dark = band(x, hi=1900), band(x, hi=260)
    u = np.arange(n) / SR
    opening = np.minimum(1, u / .06) * np.exp(-u / (dur * .3))
    x = norm(dark) * .8 + norm(bright) * opening * power
    return np.tanh(1.7 * x) * np.minimum(1, u / .012) * np.minimum(1, (dur - u) / (dur * .45)) ** 1.3


def drum(f, d=.35, crack=.35):
    n = s(d * 4); t = np.arange(n) / SR
    body = np.sin(2 * np.pi * np.cumsum(f * (1 + 1.6 * np.exp(-t / .025))) / SR) * decay(n, d)
    return np.tanh(1.8 * (body + crack * band(rng.standard_normal(n), 200, 3200) * decay(n, .03)))


def hit(d=1.1):
    n = s(3.2); t = np.arange(n) / SR
    boom = np.sin(2 * np.pi * np.cumsum(28 + 95 * np.exp(-t / .06)) / SR) * decay(n, d)
    return np.tanh(1.6 * (boom + .7 * band(rng.standard_normal(n), hi=3000) * decay(n, .07)))


def stab(f, d=.11):
    n = s(.24); return norm(band(saw(f, n, -.004) + saw(f, n, .004), 180, 3400)) * decay(n, d) * np.minimum(1, np.arange(n) / s(.004))


def tick():
    n = s(.03); return norm(band(rng.standard_normal(n), 3500, 10000)) * decay(n, .004)


D2 = 73.42
ROOTS = [D2, D2, D2 * 2 ** (-4 / 12), D2 * 2 ** (-2 / 12)]  # D D Bb C, a bar each
RUN = [0, 0, 12, 0, 7, 0, 3, 7]  # string figure, in semitones


def build():
    M, P, FX = np.zeros(N), np.zeros(N), np.zeros(N)

    def strings(a, b, g0, g1):
        for i, t in enumerate(np.arange(a, b - 1e-6, .125)):
            root = ROOTS[int(t // 2) % 4]
            g = g0 + (g1 - g0) * (t - a) / (b - a)
            put(M, stab(root * 2 * 2 ** (RUN[i % 8] / 12)), t, g * (1.0 if i % 4 == 0 else .62))

    def drums(a, b, g=1.0):
        for i, t in enumerate(np.arange(a, b - 1e-6, .25)):
            k = i % 8
            if k in (0, 3, 6): put(P, drum(52, .32), t, .95 * g)
            if k in (2, 5): put(P, drum(98, .16, .5), t, .5 * g)
            if k == 4: put(P, drum(78, .22, .8), t, .8 * g)
            put(P, tick(), t, .10 * g); put(P, tick(), t + .125, .05 * g)

    def chords(a, b, g):
        for t in np.arange(a, b - 1e-6, 2.0):
            put(M, brass(ROOTS[int(t // 2) % 4], min(2.0, b - t) + .3, .55), t, g)

    # act 1: a held low note and a heartbeat
    n = s(T.SILENCE); drone = norm(band(saw(D2 / 2, n) + saw(D2, n, .003), hi=240))
    put(M, drone * np.linspace(.35, 1, n) ** 1.5, 0, .30)
    for t in np.arange(0, T.NOISE, 1.0):
        put(P, drum(46, .2, .1), t, .55); put(P, drum(46, .16, .05), t + .22, .3)
    strings(T.BUT, T.SILENCE, .10, .42)
    put(FX, hit(.5), T.BUT, .5)
    # noise: one hit per card, then a rush of them
    for t, _ in T.NOISE_CARDS:
        put(P, drum(60, .25, .9), t, .95); put(FX, sweep(.18, 900, 5000), t - .1, .28)
    for i, t in enumerate(np.arange(T.RUSH, T.SILENCE, .125)):
        put(P, drum(70 + 7 * i, .12, .9), t, .45 + .06 * i)
    r = sweep(T.SILENCE - T.BUT, 60, 2600, .6); put(FX, r * np.linspace(0, 1, len(r)) ** 2.6, T.BUT, .5)
    # act 2: the drop
    put(M, brass(D2 / 2, 3.2, 1.2), T.HERE, .95); put(FX, hit(1.3), T.HERE, 1.0)
    drums(T.HERE + 2, T.CALM); strings(T.HERE + 1, T.CALM, .2, .34); chords(T.HERE + 2, T.CALM, .42)
    put(FX, hit(.7), T.TVL, .6)
    # calm: the drums leave, so the numbers are heard
    n = s(T.LONG - T.CALM); calm = norm(band(sum(saw(D2 * k, n, d) for k in (1, 1.5, 2) for d in (-.003, .003)), hi=620))
    put(M, calm * np.minimum(1, np.arange(n) / s(.3)), T.CALM, .62)
    strings(T.CALM + 1, T.LONG, .14, .4)
    r = sweep(2.0, 300, 7000, .7); put(FX, r * np.linspace(0, 1, len(r)) ** 2.4, T.LONG - 2, .34)
    # act 3: full power
    for t, root in ((T.LONG, D2 / 2), (T.SHORT, D2 * 2 ** (-4 / 12) / 2)):
        put(M, brass(root, 2.1, 1.2), t, .85); put(FX, hit(.8), t, .85); put(FX, sweep(.5, 300, 2600), t - .3, .3)
    drums(T.LONG, T.LOGO, 1.1); strings(T.LONG, T.LOGO, .32, .46); chords(T.MOUTH, T.LOGO, .5)
    put(FX, hit(.6), T.MOUTH, .6)
    for i, t in enumerate(np.arange(T.LOGO - .5, T.LOGO - 1e-6, .125)):
        put(P, drum(80 + 8 * i, .12, .9), t, .5 + .1 * i)
    put(M, brass(D2 / 2, 4.0, 1.3), T.LOGO, 1.0); put(FX, hit(1.5), T.LOGO, 1.0)

    dry = M + P + FX
    n = s(2.6)
    def verb(seed):
        ir = band(np.random.default_rng(seed).standard_normal(n), 150, 5000) * decay(n, .6)
        m = 1 << int(np.ceil(np.log2(N + n)))
        return np.fft.irfft(np.fft.rfft(.5 * M + .7 * FX + .3 * P, m) * np.fft.rfft(ir, m), m)[:N]
    wet = np.stack([verb(1), verb(2)], 1); wet *= .30 * np.abs(dry).max() / np.abs(wet).max()
    out = dry[:, None] + wet
    a, b = s(T.SILENCE), s(T.HERE)  # near silence: only a short tail
    out[a:b] *= np.maximum(0, 1 - np.arange(b - a) / s(.35))[:, None] ** 2
    out = np.tanh(1.5 * out / np.percentile(np.abs(out), 99.9)) * .92
    f = s(1.2); out[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
    return out


if __name__ == "__main__":
    x = build()
    with wave.open(sys.argv[1], "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())
