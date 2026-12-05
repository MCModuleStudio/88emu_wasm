# 88emu_wasm

[88emu](https://github.com/dsp56300/gearmulator) — the Roland module emulator of The Usual Suspects' gearmulator
(Sound Canvas SC-55 to SC-8850, SC-880, SK-88Pro, MT-32 and CM series, MV-30, PRO-E, JV-1080/2080, XV-3080) —
built as WebAssembly, with a web page that plays it from Web MIDI and from MIDI / Recomposer files through an
AudioWorklet, under the device's front panel as 88emuPlayer draws it.

**Try it: https://mcmodulestudio.github.io/88emu_wasm/** (Chrome or Edge for Web MIDI)

No ROMs are included. The page reads dumps of your own devices from your disk and never uploads them.

## Layout

| Path | What |
| --- | --- |
| `src/` | gearmulator's sources that 88lib's C interface needs, paths as in gearmulator's `source/`. Generated: do not edit, see below |
| `patches/` | this project's changes to those sources, applied after extraction |
| `tools/extract.py` | brings `src/` and the panel artwork up to a gearmulator checkout |
| `wasm/` | the module's entry, the song player's C interface (`emu88_player.h`) and `test_node.mjs` (boots a device in Node, renders a chord) |
| `web/` | the page: `app.js`, `emu-worker.js` (the emulation), `emu-worklet.js` (audio out) and the optional `panel/` |
| `compat/mingw/` | what upstream's MSVC-only Windows code needs from MinGW |
| `tools/emu88render.cpp` | native twin of `test_node.mjs`, for sample-by-sample comparison |

## Building

WebAssembly (Emscripten in the shell):

```
emcmake cmake -B build-web -G "MinGW Makefiles"     # or Ninja / Unix Makefiles
cmake --build build-web -j 4
python tools/serve.py                                # http://127.0.0.1:8670/ serves build-web/site
```

`build-web/site` is the whole site: `index.html`, the scripts, `emu88.js` + `emu88.wasm` and `panel/`. After changing
only files in `web/`, `cmake --build build-web --target web` copies them again.

Every push to `main` builds the page with Emscripten 7.0.1 and publishes it on GitHub Pages
(`.github/workflows/pages.yml`).

Native (any C++20 compiler; the custom chips run on their interpreters, the bit-exact reference):

```
cmake -B build-native && cmake --build build-native -j 4
```

Check that both builds render the same samples:

```
node wasm/test_node.mjs --rom <rom folder> --device sc88pro --raw wasm.f32
build-native/emu88render --rom <rom folder> --device sc88pro --raw native.f32
python tools/cmpraw.py native.f32 wasm.f32
```

## The page

- **ROM**: pick a folder or files, or drop them on the page. A file with a board's standard name and the right size is
  used as that ROM (so a patched image works), anything else is identified by content; the worker mounts the files
  (Emscripten WORKERFS) and reads only what a device needs.
- **Device**: every model 88emu knows. One whose ROMs were not found can still be chosen: the page lists the files it
  needs, by name and size. Booting runs the firmware for a moment (about 1 s for an SC-88Pro, 7 s for an XV-3080).
- **MIDI**: as 88emuPlayer's MIDI settings: an output for the device's MIDI OUT (replies to data requests and the
  like), and every Web MIDI input with the part groups A-D it plays (the device's inputs: two on the SC-88 family,
  four on the SC-8850), SysEx included. An input with no group lit is closed, as every input starts; a lamp shows
  its traffic. Chrome and Edge have Web MIDI; it needs `localhost` or https.
- **Panel and player** (optional, off and not even loaded when unchecked): the device's front panel as 88emuPlayer
  draws it, with its display, switches, lamps and knobs and the player's keyboard shortcuts, and its playlist:
  `.mid` / `.kar` and Recomposer `.rcp` / `.r36` / `.g36` files, added with the folder button or dropped on the page.
  Click a song to play it; X removes it, drag to reorder, right-click to clear. The device is reset (GS Reset, or the
  LA boards' own) before each song, with a second between songs, as in 88emuPlayer.
- **Buffer**: how far the worker renders ahead of the audio output.

Audio: the worker renders blocks of 256 frames at the audio context's rate (88lib resamples from the device's
32 kHz) and transfers them to the AudioWorklet over a MessagePort of their own; the worklet reports what it played and
the worker keeps the queue at the chosen size. No SharedArrayBuffer, so no cross-origin isolation headers are needed.

## Following upstream

```
python -I tools/extract.py <gearmulator checkout>
```

takes the files from the checkout's committed `HEAD` (and its dsp56300 submodule's), rewrites `src/`, applies
`patches/*.patch`, copies the panel artwork to `web/panel/assets/` and regenerates `web/panel/gen/` (the SC-55 LCD
font and the boards' switch numbers). `UPSTREAM.txt` records the commits and the file list. What is taken: 88lib's
`c_interface.cpp` and its include closure, the CPU cores and custom chips it uses whole, and the framework files it
reaches, plus 88emuPlayer's song player (`jucePlayerLib/midiPlayer`) and synthLib's SMF / Recomposer decoders; not
the player's UI, the GS/MT-32 parameter models, mc68k or the asmjit JIT back ends (the WebAssembly ones are used
instead). The files come byte for byte from the blobs, whatever the machine's `core.autocrlf`.

`patches/0001-c-interface-panel-state.patch` adds to the C interface what a host needs to draw the panel: the
display contents (`emu88_get_screen`, `emu88_get_display_revision`) and the PRO-E's and MV-30's switch sets.
`patches/0002-song-player-without-juce.patch` takes JUCE out of the song player; `wasm/player_midi_file.cpp` stands
in for its JUCE file reader. `patches/0003-c-interface-midi-out.patch` keeps what the device sends on its MIDI OUT
for `emu88_read_midi_out` (the C interface rendered it and dropped it).

## License

GPL-3.0, as gearmulator (`LICENSE.md`). The SC-55 LCD font and panel renderer derive from Nuked-SC55 (GPL-2.0 or
later), libresample is LGPL/BSD, the panel artwork is 88emuPlayer's. Roland, Sound Canvas and the model names are
trademarks of Roland Corporation; this project is not affiliated with Roland.
