"""Explainer music: the teaser's instruments, kept low and steady. python explainer_audio.py OUT.wav SECONDS"""
import sys, wave
import numpy as np
import teaser_audio as A

dur = float(sys.argv[2])
n = A.N = int(A.SR * dur)
M, P = np.zeros(n), np.zeros(n)
end = np.floor((dur - 4) / 2) * 2  # last full bar before the end card
for t in np.arange(0, end, 2.0):
    root = A.ROOTS[int(t // 2) % 4]
    m = A.s(2.3)
    pad = A.norm(A.band(sum(A.saw(root * k, m, d) for k in (1, 1.5, 2) for d in (-.003, .003)), hi=520))
    A.put(M, pad * np.minimum(1, np.arange(m) / A.s(.25)) * np.minimum(1, (m - np.arange(m)) / A.s(.3)), t, .34)
    if t >= 4:
        for i in range(16):
            A.put(M, A.stab(root * 2 * 2 ** (A.RUN[i % 8] / 12)), t + i * .125, .13 if i % 4 == 0 else .08)
        for b, g in ((0, .5), (.75, .3), (1.0, .42), (1.5, .25)):
            A.put(P, A.drum(50, .2, .08), t + b, g)
        for i in range(8):
            A.put(P, A.tick(), t + i * .25, .05)
A.put(M, A.brass(A.D2 / 2, 3.6, .7), dur - 4, .6); A.put(P, A.hit(.9), dur - 4, .55)
x = M + P
x = np.tanh(1.2 * x / np.percentile(np.abs(x), 99.9)) * .8
f = A.s(1.0); x[-f:] *= np.linspace(1, 0, f)
with wave.open(sys.argv[1], "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(A.SR)
    w.writeframes((np.stack([x, x], 1) * 32767).astype("<i2").tobytes())
