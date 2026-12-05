"""Brings the part of a gearmulator checkout that 88emu's C interface needs into this tree.

    python -I tools/extract.py <gearmulator checkout> [<this project>]

The files are taken from the checkout's committed HEAD (and its dsp56300 submodule's), never from
its working tree, so local edits there do not leak in. Paths under src/ mirror gearmulator's
source/, so its #include lines resolve unchanged and a newer checkout can be extracted over this one.
What is taken:

  * 88lib: c_interface.cpp and its #include closure, plus the files that implement a reached
    header under another name (rom/romInventory.cpp, rom/romScanner.cpp). The GS / MT-32
    parameter models, tone catalogs and part activity are the player's UI and stay out.
  * The CPU cores and the custom chips whole (every top-level source of their folder, as their
    own CMake globs them), minus their tests and the asmjit back ends: this tree builds for
    WebAssembly, and natively on the interpreters (CHIPS_FORCE_NO_JIT).
  * The framework libraries (baseLib, synthLib, hardwareLib) and dsp56kBase file by file: what
    the closure reaches and the .cpp of the same name. mc68k is not reached at all.
  * The 88emuPlayer's song player (jucePlayerLib/midiPlayer) and synthLib's SMF / RCP decoders,
    without the JUCE file reader (wasm/player_midi_file.cpp replaces it).

Then patches/*.patch are applied in name order: what this project changes in those files.

For the web page's optional panel it also writes web/panel/assets/ (the 88emuPlayer artwork it
uses) and web/panel/gen/ (the SC-55 LCD font and the boards' switch numbers, as JavaScript).

Files under src/, web/panel/assets/ and web/panel/gen/ that are no longer produced are deleted.
"""
import io, os, re, subprocess, sys, tarfile

REPO = os.path.abspath(sys.argv[1])
DEST = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(REPO, "source")
SUB = "cpu/dsp56300"   # a submodule: archived from its own repository

INCLUDE_ROOTS = ["ronaldo/88emu", "ronaldo", "framework", "", "cpu", "cpu/dsp56300/source", "3rdparty"]

ROOTS = [
    "ronaldo/88emu/88lib/c_interface.cpp",
    "ronaldo/88emu/88lib/rom/romInventory.cpp",   # RomInventory of rom/romloader.h
    "ronaldo/88emu/88lib/rom/romScanner.cpp",     # RomLoader of rom/romloader.h
    # The player's song player and the file decoders it reads SMF and Recomposer files with.
    "framework/juce/jucePlayerLib/midiPlayer.cpp",
    "framework/synthLib/midi/smfReader.cpp", "framework/synthLib/midi/rcpDecoder.cpp",
    "framework/synthLib/midi/rcpTrack.cpp", "framework/synthLib/midi/rcpTempo.cpp",
]
WHOLE = [
    "cpu/h8500", "cpu/m6801", "cpu/mcs96", "cpu/sh2",
    "ronaldo/custom_chips/xp", "ronaldo/custom_chips/gp", "ronaldo/custom_chips/rcc",
    "ronaldo/custom_chips/tvf", "ronaldo/custom_chips/la32", "ronaldo/custom_chips/lp",
    "ronaldo/custom_chips/mt32reverb", "ronaldo/custom_chips/hg62e33b08f",
    "framework/wasmJit",
    "3rdparty/libresample/src", "3rdparty/libresample/include",
]
SOURCE_EXT = (".cpp", ".c", ".h", ".hpp", ".inc")
# The native JIT back ends and asmjit's register pool: never compiled here. Tests (they have a main). The player's
# file reader, which reads through JUCE: wasm/player_midi_file.cpp stands in for it.
EXCLUDE = re.compile(r"_jit_(x86|arm64)\.h$|/jit_x64_|_test\.(cpp|c)$|jucePlayerLib/midiFile\.cpp$")

# Copied as they are, next to what they cover (paths relative to source/; LICENSE.md is the repository's).
LICENSES = ["cpu/dsp56300/LICENSE.md", "3rdparty/libresample/LICENSE-BSD.txt", "3rdparty/libresample/LICENSE-LGPL.txt"]

PLAYER_ASSETS = "source/ronaldo/88emu/88emuplayer/assets"
PANEL_ASSETS = [
    # one artwork per bezel (see panel.js)
    "sc88_panel.png", "sc88vl_panel.png", "sc88pro_panel.png", "sc8850_panel.png", "sc55mk2_panel.png",
    "sc55_panel.png", "sc55pc_panel.png", "cm32p_panel.png", "cm32l_panel.png", "mt32_panel.png",
    "cm64_panel.png", "sc8820_panel.png", "sc880_panel.png", "sc88exp_panel.png", "mv30_panel.png",
    "proe_panel.png",
    # switch faces, lamps and knobs
    "button_all.svg", "button_led_on.svg", "button_round.svg", "button_plain.svg", "button_left.svg",
    "button_right.svg", "button_part_left.svg", "button_part_right.svg", "preview.svg",
    "selector_led_off.svg", "selector_led_on.svg", "efx_led_off.svg", "efx_led_on.svg",
    "efx_led_green.svg", "efx_led_amber.svg", "sc880_key.svg", "sc880_key_lit.svg",
    "sc8850_assets.png", "mv30_assets.png", "sc880_overlay.png", "cm_led_on.png",
    "knob.png", "cm_volume_knob.png", "value_knob.png",
    # the player's transport
    "player_play.svg", "player_pause.svg", "player_stop.svg",
    "player_play_dark.svg", "player_pause_dark.svg", "player_stop_dark.svg",
]
BUTTON_HEADERS = ["boards/sc88types.h", "boards/sc88pro.h", "boards/sc8850.h", "boards/laBoard.h", "boards/mv30types.h", "boards/proe.h"]

INC = re.compile(r'^\s*#\s*include\s*"([^"]+)"', re.M)


def run(*args, cwd=REPO, binary=False):
    r = subprocess.run(list(args), cwd=cwd, capture_output=True)
    if r.returncode:
        sys.exit(f"{' '.join(args[:3])} ...: {r.stderr.decode(errors='replace')}")
    return r.stdout if binary else r.stdout.decode().strip()


def rel(p):
    return os.path.relpath(p, SRC).replace("\\", "/")


def resolve(name, here):
    for base in [here] + [os.path.join(SRC, r) for r in INCLUDE_ROOTS]:
        p = os.path.normpath(os.path.join(base, name))
        if os.path.isfile(p):
            return p
    return None


def closure():
    """The file set, walked on the working tree (the include graph is the same as HEAD's unless
    someone is mid-edit; the contents come from HEAD below)."""
    todo = [os.path.join(SRC, r) for r in ROOTS]
    for d in WHOLE:
        full = os.path.join(SRC, d)
        todo += [os.path.join(full, f) for f in os.listdir(full)
                 if f.endswith(SOURCE_EXT) and os.path.isfile(os.path.join(full, f))]
    seen = set()
    while todo:
        f = os.path.normpath(todo.pop())
        if f in seen or EXCLUDE.search(rel(f)) or not os.path.isfile(f):
            continue
        seen.add(f)
        for name in INC.findall(open(f, "rb").read().decode("utf-8", "replace")):
            h = resolve(name, os.path.dirname(f))
            if h is None:
                continue
            todo.append(h)
            stem = os.path.splitext(h)[0]
            todo += [stem + e for e in (".cpp", ".c") if os.path.isfile(stem + e)]
    return sorted(rel(f) for f in seen)


def archive(repo, paths):
    """{path: bytes} of HEAD's version of each path (relative to repo)."""
    out = {}
    for i in range(0, len(paths), 150):     # keeps the command line short on Windows
        # The blobs' own bytes: without this, core.autocrlf would make the result depend on the machine.
        data = run("git", "-c", "core.autocrlf=false", "-c", "core.eol=lf", "archive", "--format=tar", "HEAD", "--",
                   *paths[i:i + 150], cwd=repo, binary=True)
        with tarfile.open(fileobj=io.BytesIO(data)) as t:
            for m in t.getmembers():
                if m.isfile():
                    out[m.name] = t.extractfile(m).read()
    missing = [p for p in paths if p not in out]
    if missing:
        sys.exit("not in HEAD (uncommitted?): " + ", ".join(missing))
    return out


def write_tree(root, files):
    """Makes root hold exactly files ({relative path: bytes}); returns (written, removed)."""
    written = removed = 0
    for r, data in files.items():
        d = os.path.join(root, r)
        os.makedirs(os.path.dirname(d), exist_ok=True)
        if not os.path.exists(d) or open(d, "rb").read() != data:
            open(d, "wb").write(data)
            written += 1
    if os.path.isdir(root):
        for dp, dn, fn in os.walk(root, topdown=False):
            for f in fn:
                r = os.path.relpath(os.path.join(dp, f), root).replace("\\", "/")
                if r not in files:
                    os.remove(os.path.join(dp, f))
                    removed += 1
            if not os.listdir(dp):
                os.rmdir(dp)
    return written, removed


def lcd_font_js(cpp):
    """hwLib::g_lcdFontSc55 (240 glyphs of 10 rows, from character code 16) as a JS module."""
    body = cpp.decode()
    m = re.search(r"g_lcdFontSc55\s*\[\s*(\d+)\s*\]\s*\[\s*(\d+)\s*\]\s*=\s*\{(.*?)\};", body, re.S)
    count, rows, values = int(m.group(1)), int(m.group(2)), re.findall(r"0x[0-9a-fA-F]+|\b\d+\b", m.group(3))
    if len(values) != count * rows:
        sys.exit(f"lcdFontSc55: {len(values)} values, expected {count * rows}")
    hexs = "".join(f"{int(v, 0):02x}" for v in values)
    return (f"// Generated by tools/extract.py from gearmulator framework/hardwareLib/lcdFontSc55.cpp (font data from\n"
            f"// Nuked-SC55, GPL-2.0-or-later). {count} glyphs of {rows} rows, character codes 16 and up.\n"
            f"const hex = '{hexs}';\n"
            f"export const ROWS = {rows};\n"
            f"export const FONT = new Uint8Array(hex.length / 2);\n"
            f"for (let i = 0; i < FONT.length; i++) FONT[i] = parseInt(hex.substr(i * 2, 2), 16);\n").encode()


def buttons_js(headers):
    """Every `enum class <Name>Button|<Name>Led` of the board headers as {Name: {member: value}}."""
    enums = {}
    for name, text in headers:
        text = re.sub(r"//[^\n]*", "", text.decode())
        for m in re.finditer(r"enum class (\w+)\s*:\s*\w+\s*\{(.*?)\}", text, re.S):
            if not re.search(r"(Button|Led)$", m.group(1)):
                continue
            value, members = -1, {}
            for item in m.group(2).split(","):
                item = item.strip()
                if not item:
                    continue
                key, _, explicit = item.partition("=")
                value = int(explicit.strip(), 0) if explicit.strip() else value + 1
                members[key.strip()] = value
            enums[m.group(1)] = members
    lines = ["// Generated by tools/extract.py from the 88lib board headers: the switch matrix positions and lamp bits.",
             "export const ENUMS = {"]
    for k in sorted(enums):
        lines.append(f"\t{k}: {{" + ", ".join(f"{n}: {v}" for n, v in enums[k].items()) + "},")
    lines.append("};\n")
    return "\n".join(lines).encode()


def main():
    files = closure()
    wanted = files + LICENSES
    main_paths = ["source/" + f for f in wanted if not f.startswith(SUB + "/")]
    sub_paths = [f[len(SUB) + 1:] for f in wanted if f.startswith(SUB + "/")]
    got = {k[len("source/"):] if k.startswith("source/") else k: v
           for k, v in archive(REPO, main_paths + [PLAYER_ASSETS + "/" + a for a in PANEL_ASSETS]
                               + ["source/framework/hardwareLib/lcdFontSc55.cpp", "LICENSE.md"]).items()}
    got.update({SUB + "/" + k: v for k, v in archive(os.path.join(SRC, SUB), sub_paths).items()})

    src = {f: got[f] for f in wanted}
    w, r = write_tree(os.path.join(DEST, "src"), src)
    print(f"src: {len(files)} files, {sum(len(src[f]) for f in files) // 1024} KiB; {w} written, {r} removed")
    open(os.path.join(DEST, "LICENSE.md"), "wb").write(got["LICENSE.md"])

    # The project's own changes to those files.
    patches = sorted(p for p in os.listdir(os.path.join(DEST, "patches")) if p.endswith(".patch")) \
        if os.path.isdir(os.path.join(DEST, "patches")) else []
    for p in patches:
        run("git", "apply", "-p1", "--whitespace=nowarn", os.path.join("patches", p), cwd=DEST)
        print("applied", p)

    assets = {a: got[PLAYER_ASSETS[len("source/"):] + "/" + a] for a in PANEL_ASSETS}
    w, r = write_tree(os.path.join(DEST, "web/panel/assets"), assets)
    print(f"web/panel/assets: {len(assets)} files, {sum(map(len, assets.values())) // 1024} KiB; {w} written, {r} removed")
    headers = [(h, got["ronaldo/88emu/88lib/" + h]) for h in BUTTON_HEADERS]
    gen = {"lcdfont.js": lcd_font_js(got["framework/hardwareLib/lcdFontSc55.cpp"]), "buttons.js": buttons_js(headers)}
    write_tree(os.path.join(DEST, "web/panel/gen"), gen)

    dirty = run("git", "status", "--porcelain", "--", "source")
    with open(os.path.join(DEST, "UPSTREAM.txt"), "w", encoding="utf-8", newline="\n") as o:
        o.write(f"gearmulator {run('git', 'rev-parse', 'HEAD')} ({run('git', 'log', '-1', '--format=%cd', '--date=short')})\n")
        o.write(f"dsp56300    {run('git', 'rev-parse', 'HEAD', cwd=os.path.join(SRC, SUB))}\n")
        o.write("taken from HEAD" + (" (the checkout had uncommitted changes, left out)" if dirty else "") + "\n")
        if patches:
            o.write("patches: " + ", ".join(patches) + "\n")
        o.write(f"\n{len(files)} files:\n" + "".join(f"  {f}\n" for f in files))


main()
