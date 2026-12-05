// Native twin of wasm/test_node.mjs: boots a device, plays the same chord at the same frames, renders
// in the same 512-frame blocks and writes the interleaved float output raw, so the two can be compared
// sample by sample.
//
//   emu88render --rom DIR [--rom DIR ...] --device KEY --seconds N --raw out.f32
#include "88lib/c_interface.h"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

int main(int argc, char** argv)
{
	std::vector<std::string> roms;
	std::string device, raw;
	double seconds = 3;
	for(int i = 1; i < argc; ++i)
	{
		const std::string a = argv[i];
		if(a == "--rom" && i + 1 < argc) roms.emplace_back(argv[++i]);
		else if(a == "--device" && i + 1 < argc) device = argv[++i];
		else if(a == "--seconds" && i + 1 < argc) seconds = std::atof(argv[++i]);
		else if(a == "--raw" && i + 1 < argc) raw = argv[++i];
		else { std::fprintf(stderr, "unknown argument %s\n", a.c_str()); return 2; }
	}
	for(size_t i = 0; i < roms.size(); ++i)
		i == 0 ? emu88_set_rom_path(roms[i].c_str()) : emu88_add_rom_path(roms[i].c_str());

	emu88_device_id id = -1;
	for(int i = 0; i < emu88_get_device_count(); ++i)
	{
		const auto d = emu88_get_device_id(i);
		if(device == emu88_get_device_key(d) || device == std::to_string(d))
			id = d;
	}
	if(id < 0 || !emu88_is_device_available(id))
	{
		std::fprintf(stderr, "device %s not available\n", device.c_str());
		return 1;
	}

	auto* ctx = emu88_create_context();
	emu88_select_device(ctx, id);
	auto t0 = std::chrono::steady_clock::now();
	const auto rc = emu88_open_synth(ctx);
	const double boot = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
	const auto rate = emu88_get_actual_stereo_output_samplerate(ctx);
	std::printf("open %s: rc %d, boot %.2f s, %u Hz\n", device.c_str(), rc, boot, rate);
	if(rc != EMU88_RC_OK)
		return 1;

	const int ch = emu88_get_device_first_midi_channel(id);
	const auto msg = [&](int _st, int _d1, int _d2) { emu88_play_msg(ctx, _st | (_d1 << 8) | (_d2 << 16)); };
	for(int n : {60, 64, 67}) msg(0x90 | ch, n, 100);
	msg(0x99, 38, 110);

	const uint32_t frames = static_cast<uint32_t>(std::lround(seconds * rate));
	std::vector<float> out(static_cast<size_t>(frames) * 2);
	uint32_t rendered = 0;
	bool released = false;
	t0 = std::chrono::steady_clock::now();
	while(rendered < frames)
	{
		if(!released && rendered >= frames / 2.0)
		{
			for(int n : {60, 64, 67}) msg(0x80 | ch, n, 0);
			released = true;
		}
		const uint32_t n = std::min<uint32_t>(512, frames - rendered);
		emu88_render_float(ctx, out.data() + static_cast<size_t>(rendered) * 2, n);
		rendered += n;
	}
	const double took = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
	double peak = 0;
	for(float s : out) peak = std::max(peak, static_cast<double>(std::fabs(s)));
	std::printf("render %.1f s in %.2f s (%.2fx realtime), peak %.3f\n", seconds, took, seconds / took, peak);

	if(!raw.empty())
	{
		FILE* f = std::fopen(raw.c_str(), "wb");
		if(!f) return 1;
		std::fwrite(out.data(), sizeof(float), out.size(), f);
		std::fclose(f);
	}
	emu88_free_context(ctx);
	return 0;
}
