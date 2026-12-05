"""Compares two interleaved float32 stereo renders sample by sample.

    python -I tools/cmpraw.py a.f32 b.f32
"""
import sys
import numpy as np

a = np.fromfile(sys.argv[1], dtype="<f4")
b = np.fromfile(sys.argv[2], dtype="<f4")
n = min(len(a), len(b))
if len(a) != len(b):
    print(f"lengths differ: {len(a)} vs {len(b)}")
d = a[:n] != b[:n]
if not d.any():
    print(f"identical: {n // 2} frames, peak {np.abs(a).max():.4f}")
    sys.exit(0)
first = int(np.argmax(d))
diff = np.abs(a[:n] - b[:n])
print(f"DIFFER: {int(d.sum())} of {n} samples, first at frame {first // 2} ({'LR'[first % 2]}), "
      f"max abs diff {diff.max():.3g}, rms diff {20 * np.log10(np.sqrt((diff ** 2).mean()) + 1e-20):.1f} dB")
sys.exit(1)
