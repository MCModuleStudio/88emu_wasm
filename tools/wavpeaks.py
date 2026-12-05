"""Strongest spectral peaks of a 16-bit stereo WAV, over a time window.

    python -I tools/wavpeaks.py file.wav [start_s] [length_s] [count]
"""
import sys, wave
import numpy as np

path = sys.argv[1]
start = float(sys.argv[2]) if len(sys.argv) > 2 else 0.2
length = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
count = int(sys.argv[4]) if len(sys.argv) > 4 else 8

with wave.open(path) as w:
    rate, ch = w.getframerate(), w.getnchannels()
    data = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").reshape(-1, ch).astype(np.float64) / 32768
seg = data[int(start * rate):int((start + length) * rate)].mean(axis=1)
spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
freqs = np.fft.rfftfreq(len(seg), 1 / rate)
peaks = [i for i in range(1, len(spec) - 1) if spec[i] > spec[i - 1] and spec[i] >= spec[i + 1] and freqs[i] > 40]
peaks.sort(key=lambda i: -spec[i])
ref = spec[peaks[0]] if peaks else 1
print(f"{path}: {rate} Hz, window {start}-{start + length} s, rms {20 * np.log10(np.sqrt((seg ** 2).mean()) + 1e-12):.1f} dB")
for i in sorted(peaks[:count], key=lambda i: freqs[i]):
    # parabolic interpolation for a finer frequency
    a, b, c = np.log(spec[i - 1] + 1e-20), np.log(spec[i] + 1e-20), np.log(spec[i + 1] + 1e-20)
    off = 0.5 * (a - c) / (a - 2 * b + c)
    f = freqs[i] + off * (freqs[1] - freqs[0])
    note = 69 + 12 * np.log2(f / 440)
    print(f"  {f:8.1f} Hz  midi {note:6.2f}  {20 * np.log10(spec[i] / ref):6.1f} dB")
