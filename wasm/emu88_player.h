/*
 * The 88emuPlayer's song player (gearmulator jucePlayerLib/midiPlayer) as a C interface next to 88lib's: a playlist of
 * Standard MIDI and Recomposer files played into an emu88_context with sample-accurate timing, the device reset before
 * each song, a gap between songs and the tail of the last notes let ring.
 *
 * Use emu88_player_render_float() in place of emu88_render_float(); it renders the context with the songs' events
 * placed where they fall. Like the context, a player is not thread-safe.
 */
#ifndef EMU88_PLAYER_H
#define EMU88_PLAYER_H

#include "88lib/c_interface.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct emu88_player_data* emu88_player;

enum
{
	EMU88_PLAYER_STOPPED = 0,
	EMU88_PLAYER_PLAYING = 1,
	EMU88_PLAYER_PAUSED = 2
};

/* What goes to the device before each song (synthLib::midi::ResetMode). */
enum
{
	EMU88_SONG_RESET_OFF = 0,
	EMU88_SONG_RESET_GM = 1,
	EMU88_SONG_RESET_GS = 2,
	EMU88_SONG_RESET_MT32 = 3,
	EMU88_SONG_RESET_GM2 = 4
};

EMU88_EXPORT emu88_player emu88_player_create(void);
EMU88_EXPORT void emu88_player_free(emu88_player player);

/* The device the songs play on: how many inputs a song may address and which reset it understands. Stops playback. */
EMU88_EXPORT void emu88_player_set_device(emu88_player player, emu88_device_id device);
/* EMU88_SONG_RESET_*; GS unless set, as in the player. */
EMU88_EXPORT void emu88_player_set_reset_mode(emu88_player player, int mode);
/* Silence between two songs; 1000 ms unless set. */
EMU88_EXPORT void emu88_player_set_song_gap_ms(emu88_player player, uint32_t milliseconds);

/* Appends a .mid / .midi / .kar / .rcp / .r36 / .g36 file. Returns 1 when it can be played; 0 when it cannot, and
 * then emu88_player_get_error() says why. */
EMU88_EXPORT int emu88_player_add_file(emu88_player player, const char* path);
/* Why the last emu88_player_add_file() failed, as snprintf would copy it. */
EMU88_EXPORT size_t emu88_player_get_error(emu88_player player, char* buffer, size_t buffer_size);

EMU88_EXPORT uint32_t emu88_player_get_count(emu88_player player);
/* An entry's file name, as snprintf would copy it. */
EMU88_EXPORT size_t emu88_player_get_name(emu88_player player, uint32_t index, char* buffer, size_t buffer_size);
EMU88_EXPORT double emu88_player_get_duration(emu88_player player, uint32_t index);
EMU88_EXPORT int emu88_player_remove(emu88_player player, uint32_t index);
EMU88_EXPORT int emu88_player_move(emu88_player player, uint32_t from, uint32_t to);
EMU88_EXPORT int emu88_player_clear(emu88_player player);

EMU88_EXPORT void emu88_player_play(emu88_player player, uint32_t index);
EMU88_EXPORT void emu88_player_toggle(emu88_player player);
EMU88_EXPORT void emu88_player_stop(emu88_player player);

/* EMU88_PLAYER_* */
EMU88_EXPORT int emu88_player_get_state(emu88_player player);
/* The song playing or paused, -1 for none. */
EMU88_EXPORT int emu88_player_get_current(emu88_player player);
EMU88_EXPORT double emu88_player_get_position(emu88_player player);
/* Change when the list, or the state / current song, does. */
EMU88_EXPORT uint32_t emu88_player_get_playlist_revision(emu88_player player);
EMU88_EXPORT uint32_t emu88_player_get_status_revision(emu88_player player);

/* emu88_render_float() of the context, with the songs' events delivered at their sample offsets. A closed context
 * renders silence and holds the songs where they are. */
EMU88_EXPORT void emu88_player_render_float(emu88_player player, emu88_context context, float* stream, uint32_t length);

#ifdef __cplusplus
}
#endif

#endif /* EMU88_PLAYER_H */
