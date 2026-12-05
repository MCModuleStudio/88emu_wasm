// The WebAssembly module is the C interface of 88lib as it is (src/ronaldo/88emu/88lib/c_interface.h);
// CMakeLists.txt exports every emu88_* function. This file only gives the executable target a source.
//
// From JavaScript: write the ROM images into the module's file system, point the library at them,
// then drive a context like mt32emu's:
//
//   const m = await createEmu88();
//   m.FS.mkdir('/roms'); m.FS.writeFile('/roms/a.bin', bytes); ...
//   m._emu88_set_rom_path(cstring('/roms'));
//   const ctx = m._emu88_create_context();
//   m._emu88_select_device(ctx, 2);          // EMU88_DEVICE_SC88PRO
//   m._emu88_open_synth(ctx);                // boots the firmware: blocks for a while
//   m._emu88_play_msg(ctx, 0x7f3c90);        // note on
//   m._emu88_render_float(ctx, ptr, frames); // interleaved stereo
#include "88lib/c_interface.h"
