"""Lists the quoted #include lines under src/ that resolve to no file of the tree, with the
preprocessor lines just above each, to check that every one is a back end this build never selects."""
import os, re, sys

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src")
SRC = os.path.normpath(SRC)
ROOTS = ["ronaldo/88emu", "ronaldo", "framework", "", "cpu", "cpu/dsp56300/source", "3rdparty"]
INC = re.compile(r'^\s*#\s*include\s*"([^"]+)"')

bad = 0
for dp, dn, fn in os.walk(SRC):
    for f in fn:
        if not f.endswith((".cpp", ".c", ".h", ".hpp", ".inc")):
            continue
        p = os.path.join(dp, f)
        lines = open(p, encoding="utf-8", errors="replace").read().splitlines()
        for i, line in enumerate(lines):
            m = INC.match(line)
            if not m:
                continue
            name = m.group(1)
            bases = [dp] + [os.path.join(SRC, r) for r in ROOTS]
            if any(os.path.isfile(os.path.normpath(os.path.join(b, name))) for b in bases):
                continue
            ctx = [x.strip() for x in lines[max(0, i - 3):i] if x.strip().startswith("#")]
            print(os.path.relpath(p, SRC).replace(os.sep, "/"), i + 1, name, "|", " / ".join(ctx))
            bad += 1
print(bad, "dangling")
sys.exit(0)
