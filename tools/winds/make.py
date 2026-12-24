# Turn VSCO-2 Community Edition sustained wind notes into the short loopable recordings the app plays.
#
#   python3 make.py <out>
#
# Reads raw/DCClar_susLong_*_v2_*.wav and raw/Oboe_Sus_*_v3_*.wav (from Woodwinds/Clarinet/susLong and
# Woodwinds/Oboe/Sus of https://github.com/sgossner/VSCO-2-CE, with "#" in a file name written "s"),
# and writes <out>/<instrument>/<midi>.wav (mono, 16-bit, 32 kHz) and <out>/loops.json
# {instrument: {midi: [loopStart, loopEnd, cents left over]}}; it prints the loop tables that go
# into apps/web/src/audio/winds.ts. Needs numpy, and ffmpeg on the path.
# What it does, and why, is told in apps/web/public/samples/README.md.
import glob, json, os, subprocess, sys, wave, numpy as np
SR = 32000
PCS = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype='<f4').astype(np.float64)
def rms_env(x, seconds):
    n = max(1, int(SR * seconds)); return np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'same'))
def a_weight(f):
    f2 = f ** 2
    ra = (12194 ** 2 * f2 ** 2) / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2) + 1e-30)
    return ra * 1.2589
def loudness(seg):
    S = np.fft.rfft(seg * np.hanning(len(seg))); f = np.fft.rfftfreq(len(seg), 1 / SR)
    return np.sqrt(np.sum((np.abs(S) * a_weight(f)) ** 2)) / len(seg)
def midi_of(name):   # the library names octaves one below the usual (its "D2" is D3)
    import re
    m = re.search(r'_([A-G])(s?)(\d)_', name); return (int(m.group(3)) + 2) * 12 + PCS[m.group(1)] + (1 if m.group(2) else 0)
def measured_midi(seg):
    n = 1 << 20
    S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), n))
    def fit(c): return sum(np.log(1e-9 + S[int(round(c * k * n / SR))]) for k in range(1, 6) if c * k < SR / 2 - 100)
    best = max(np.arange(100, 1700, 0.25), key=fit)
    best = max(np.arange(best - 0.6, best + 0.6, 0.01), key=fit)      # to a hundredth of a hertz
    return 69 + 12 * np.log2(best / 440)

def flat_level(seg):
    return np.sqrt(np.mean(seg ** 2))

from track import pitch_track

def lanczos(x, pos, a=4):
    """x at fractional sample positions, by windowed-sinc interpolation."""
    i = np.floor(pos).astype(int); frac = pos - i; out = np.zeros(len(pos))
    for k in range(-a + 1, a + 1):
        d = k - frac
        w = np.sinc(d) * np.sinc(d / a)
        out += w * x[np.clip(i + k, 0, len(x) - 1)]
    return out

def straighten(x, f):
    """Hold the note on its pitch from start to finish: these players drift a few cents as a note
    settles (some start several cents flat), which is heard on a short note."""
    hop, win = 0.01, 0.05
    cents = pitch_track(x, SR, f, hop, win)
    cents = np.clip(cents, -30, 30)
    med = np.array([np.median(cents[max(0, i - 2): i + 3]) for i in range(len(cents))])
    k = 5; smooth = np.convolve(np.pad(med, (k // 2, k // 2), mode='edge'), np.ones(k) / k, 'valid')
    centre = (np.arange(len(smooth)) * hop + win / 2 + 0.01) * SR          # where each reading belongs
    at = np.interp(np.arange(len(x)), centre, smooth)                       # (held at either end)
    rate = 2 ** (at / 1200)                                                 # how much too fast the recording runs
    out_time = np.concatenate([[0], np.cumsum(rate)[:-1]])                  # when each sample should sound
    return lanczos(x, np.interp(np.arange(0, out_time[-1]), out_time, np.arange(len(x))))

FADE = 0.045
def process(path, f):
    x = load(path)
    env = rms_env(x, 0.008)
    rough = np.argmax(env > 0.1 * env.max())
    sustain = np.median(env[rough + int(0.5 * SR): rough + int(2.5 * SR)])
    # These are long orchestral notes that swell in slowly (some take half a second to arrive).
    # A melody needs notes that speak at once: begin where the note has found its voice, and
    # hold its level still from there on. The player gives each note its own short start.
    on = np.argmax(env > 0.35 * sustain)
    x = x[max(0, on - int(0.010 * SR)):].copy()
    x = straighten(x[: int(4.5 * SR)], f)
    X = int(FADE * SR)
    e = rms_env(x, 0.03); k = int(0.03 * SR); e = np.convolve(e, np.ones(k) / k, 'same')
    e[: k] = np.maximum(e[: k], e[k])                       # (the window is half empty at the very start)
    ref = np.median(e[int(0.5 * SR): int(1.5 * SR)])
    x2 = x * np.clip(ref / np.maximum(e, 1e-9), 0.5, 4.0)
    # Try several places to start the loop and lengths for it; keep the pair of points where the
    # wave going out best matches the wave coming in (the same shape, in step).
    best = None
    for a in [int(t * SR) for t in (0.45, 0.55, 0.65, 0.75, 0.85)]:
        ref_w = x2[a - X:a]; rn = np.linalg.norm(ref_w)
        lo, hi = a + int(1.25 * SR), a + int(1.75 * SR)
        seg = x2[lo - X:hi]
        dots = np.correlate(seg, ref_w, 'valid')[: hi - lo]
        norms = np.sqrt(np.convolve(seg ** 2, np.ones(X), 'valid')[: hi - lo])
        c = dots / (rn * norms + 1e-12)
        i = int(np.argmax(c))
        if best is None or c[i] > best[0]: best = (float(c[i]), a, lo + i)
    corr, a, b = best
    y = x2[:b].copy(); w = np.linspace(0, 1, X, endpoint=False)
    y[b - X:b] = x2[b - X:b] * (1 - w) + x2[a - X:a] * w
    out = np.concatenate([y, x2[a:a + 64]])
    fade = int(0.002 * SR); out[:fade] *= np.linspace(0, 1, fade)
    return out, a, b, corr, measured_midi(out[a:b])

def write(path, x):
    w = wave.open(path, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()); w.close()

OUT = sys.argv[1]
SETS = {'clarinet': 'raw/DCClar_susLong_*_v2_*.wav', 'oboe': 'raw/Oboe_Sus_*_v3_*.wav'}
TARGET = 0.045      # the loudness every note is brought to
loops = {}
for inst, pattern in SETS.items():
    os.makedirs(f'{OUT}/{inst}', exist_ok=True); loops[inst] = {}
    for p in sorted(glob.glob(pattern), key=lambda q: midi_of(os.path.basename(q))):
        named = midi_of(os.path.basename(p))
        raw = load(p); lead = int(np.argmax(np.abs(raw) > 0.1 * np.abs(raw).max()))
        midi = int(round(measured_midi(raw[lead + int(0.6 * SR): lead + int(1.6 * SR)])))      # the note it is, whatever the file is called
        out, a, b, corr, heard = process(p, 440 * 2 ** ((midi - 69) / 12))
        # Loudness: half way (in dB) between the level as a meter reads it and the level weighted
        # for the ear at low volume (A-weighting), which counts low notes for much less. Either alone
        # leaves a dark-toned instrument uneven by the other; on a phone's speaker, which loses the
        # bottom of a low note, the weighted figure is the nearer one, on headphones the plain one.
        loud = np.sqrt(loudness(out[a:b]) * flat_level(out[a:b]) * 0.35)
        gain = TARGET / loud
        out *= gain
        peak = np.abs(out).max()
        write(f'{OUT}/{inst}/{midi}.wav', out)
        loops[inst][midi] = [round(a / SR, 6), round(b / SR, 6), round((heard - midi) * 100, 1)]
        print(f'{inst:8s} {os.path.basename(p):36s} -> {midi}.wav  named {named} heard {heard:6.2f}  loop {a/SR:.3f}-{b/SR:.4f}s  match {corr:.4f}  gain {20*np.log10(gain):+5.1f}dB  peak {20*np.log10(peak):5.1f}dB  {len(out)*2/1024:4.0f}K')
json.dump(loops, open(f'{OUT}/loops.json', 'w'))
for inst in loops:
    print(inst, '[' + ', '.join(f'[{m}, {v[0]:g}, {v[1]:g}, {v[2]:g}]' for m, v in loops[inst].items()) + ']')
