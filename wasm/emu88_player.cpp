#include "emu88_player.h"

#include "88lib/deviceModel.h"
#include "juce/jucePlayerLib/midiPlayer.h"

#include <algorithm>
#include <cstdio>
#include <string>
#include <vector>

struct emu88_player_data
{
	jucePlayer::MidiPlayer player{1, jucePlayer::MidiPlayer::ResetMode::Gs};
	std::string error;
	std::vector<synthLib::SMidiEvent> events;
};

namespace
{
	size_t copyOut(const std::string& _text, char* _buffer, const size_t _size)
	{
		if(_buffer && _size)
			std::snprintf(_buffer, _size, "%s", _text.c_str());
		return _text.size();
	}

	void deliver(const emu88_context _context, const synthLib::SMidiEvent& _event, const unsigned _ports)
	{
		const unsigned port = std::min<unsigned>(_event.port, _ports ? _ports - 1 : 0);
		if(!_event.sysex.empty())
			emu88_play_sysex_on_port(_context, port, _event.sysex.data(), static_cast<uint32_t>(_event.sysex.size()));
		else
			emu88_play_msg_on_port(_context, port, _event.a | (_event.b << 8) | (_event.c << 16));
	}
}

emu88_player emu88_player_create(void)
{
	auto* p = new emu88_player_data();
	p->player.setSongGapMs(1000);
	return p;
}

void emu88_player_free(const emu88_player _player)
{
	delete _player;
}

void emu88_player_set_device(const emu88_player _player, const emu88_device_id _device)
{
	if(!_player)
		return;
	_player->player.stop();
	const auto ports = emu88_get_device_midi_port_count(_device);
	_player->player.setPortCount(static_cast<uint8_t>(std::clamp(ports, 1, 16)));
	_player->player.setResetTarget(emu88Lib::resetTarget(static_cast<emu88Lib::DeviceModel>(_device)));
}

void emu88_player_set_reset_mode(const emu88_player _player, const int _mode)
{
	if(_player && synthLib::midi::isResetModeValue(_mode))
		_player->player.setResetMode(static_cast<jucePlayer::MidiPlayer::ResetMode>(_mode));
}

void emu88_player_set_song_gap_ms(const emu88_player _player, const uint32_t _milliseconds)
{
	if(_player)
		_player->player.setSongGapMs(_milliseconds);
}

int emu88_player_add_file(const emu88_player _player, const char* _path)
{
	if(!_player || !_path)
		return 0;
	const auto result = _player->player.addFiles({_path});
	_player->error = result.errors.empty() ? std::string() : result.errors.front();
	return result.added ? 1 : 0;
}

size_t emu88_player_get_error(const emu88_player _player, char* _buffer, const size_t _size)
{
	return _player ? copyOut(_player->error, _buffer, _size) : 0;
}

uint32_t emu88_player_get_count(const emu88_player _player)
{
	return _player ? static_cast<uint32_t>(_player->player.entries().size()) : 0;
}

size_t emu88_player_get_name(const emu88_player _player, const uint32_t _index, char* _buffer, const size_t _size)
{
	if(!_player)
		return 0;
	const auto entries = _player->player.entries();
	return _index < entries.size() ? copyOut(entries[_index].name, _buffer, _size) : 0;
}

double emu88_player_get_duration(const emu88_player _player, const uint32_t _index)
{
	if(!_player)
		return 0;
	const auto entries = _player->player.entries();
	return _index < entries.size() ? entries[_index].durationSeconds : 0;
}

int emu88_player_remove(const emu88_player _player, const uint32_t _index)
{
	return _player && _player->player.remove(_index) ? 1 : 0;
}

int emu88_player_move(const emu88_player _player, const uint32_t _from, const uint32_t _to)
{
	return _player && _player->player.move(_from, _to) ? 1 : 0;
}

int emu88_player_clear(const emu88_player _player)
{
	return _player && _player->player.clear() ? 1 : 0;
}

void emu88_player_play(const emu88_player _player, const uint32_t _index)
{
	if(_player)
		_player->player.play(_index);
}

void emu88_player_toggle(const emu88_player _player)
{
	if(_player)
		_player->player.togglePlayPause();
}

void emu88_player_stop(const emu88_player _player)
{
	if(_player)
		_player->player.stop();
}

int emu88_player_get_state(const emu88_player _player)
{
	if(!_player)
		return EMU88_PLAYER_STOPPED;
	switch(_player->player.status().state)
	{
	case jucePlayer::MidiPlayer::State::Playing: return EMU88_PLAYER_PLAYING;
	case jucePlayer::MidiPlayer::State::Paused: return EMU88_PLAYER_PAUSED;
	default: return EMU88_PLAYER_STOPPED;
	}
}

int emu88_player_get_current(const emu88_player _player)
{
	return _player ? _player->player.status().currentIndex : -1;
}

double emu88_player_get_position(const emu88_player _player)
{
	return _player ? _player->player.status().positionSeconds : 0;
}

uint32_t emu88_player_get_playlist_revision(const emu88_player _player)
{
	return _player ? static_cast<uint32_t>(_player->player.playlistRevision()) : 0;
}

uint32_t emu88_player_get_status_revision(const emu88_player _player)
{
	return _player ? static_cast<uint32_t>(_player->player.status().revision) : 0;
}

void emu88_player_render_float(const emu88_player _player, const emu88_context _context, float* _stream,
                               const uint32_t _length)
{
	if(!_stream || !_length)
		return;
	if(!_player)
	{
		emu88_render_float(_context, _stream, _length);
		return;
	}
	const auto rate = emu88_get_actual_stereo_output_samplerate(_context);
	auto& events = _player->events;
	events.clear();
	_player->player.processBlock(events, _length, rate ? rate : 48000.0, rate != 0);
	if(!rate)
	{
		emu88_render_float(_context, _stream, _length);	// silence, the songs held
		return;
	}
	std::stable_sort(events.begin(), events.end(),
	                 [](const synthLib::SMidiEvent& _a, const synthLib::SMidiEvent& _b) { return _a.offset < _b.offset; });
	// The context takes what is played with the next frame it renders: render up to each event's offset first.
	const unsigned ports = static_cast<unsigned>(std::max(1, emu88_get_midi_port_count(_context)));
	uint32_t done = 0;
	for(const auto& event : events)
	{
		const uint32_t at = std::min(event.offset, _length);
		if(at > done)
		{
			emu88_render_float(_context, _stream + static_cast<size_t>(done) * 2, at - done);
			done = at;
		}
		deliver(_context, event, ports);
	}
	if(done < _length)
		emu88_render_float(_context, _stream + static_cast<size_t>(done) * 2, _length - done);
}
