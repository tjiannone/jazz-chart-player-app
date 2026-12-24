import json, wave, numpy as np
def pitch_track(x, sr, f, hop=0.01, win=0.05):
    """Cents from f, every hop seconds, by autocorrelation several periods apart."""
    n = int(win * sr); out = []
    mult = max(1, int(round(0.02 * f)))                 # periods spanned by the lag: about 20 ms
    k0 = sr / f * mult
    for i in range(0, len(x) - n - int(k0 * 1.05) - 2, int(hop * sr)):
        a = x[i:i + n]; best = None
        lo, hi = int(k0 / 1.012), int(k0 * 1.012) + 2
        c = np.array([np.dot(a, x[i + k:i + k + n]) for k in range(lo - 1, hi + 1)])
        j = 1 + int(np.argmax(c[1:-1])); d = (c[j - 1] - c[j + 1]) / (2 * (c[j - 1] - 2 * c[j] + c[j + 1]) + 1e-12)
        out.append(1200 * np.log2((sr * mult / (lo - 1 + j + d)) / f))
    return np.array(out)
if __name__ == '__main__':
    loops = json.load(open('out/loops.json'))
    for inst in loops:
        for midi, (a, b, sharp) in loops[inst].items():
            w = wave.open(f'out/{inst}/{midi}.wav'); sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2') / 32768.0
            f = 440 * 2 ** ((int(midi) - 69) / 12)
            t = pitch_track(x, sr, f)
            at = lambda s0, s1: np.median(t[int(s0 / 0.01):int(s1 / 0.01)])
            print(f'{inst:8s} {midi:>3s}: cents sharp at 0.03-0.10s {at(0.03, 0.10):+5.1f}, 0.10-0.25s {at(0.10, 0.25):+5.1f}, 0.25-0.5s {at(0.25, 0.5):+5.1f}, in the loop {at(a, b - 0.08):+5.1f} (moves {t[int(a/0.01):int((b-0.08)/0.01)].max() - t[int(a/0.01):int((b-0.08)/0.01)].min():.1f}); listed {sharp:+.1f}')
