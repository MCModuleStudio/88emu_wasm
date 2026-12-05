// jucePlayer::midiFile without JUCE. Upstream (jucePlayerLib/midiFile.cpp) reads the file through juce::File; this
// is the same check of the extension, the same decoders and the same messages, with std::filesystem and an ifstream.
#include "juce/jucePlayerLib/midiFile.h"

#include <algorithm>
#include <cctype>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iterator>

namespace jucePlayer::midiFile
{
	namespace
	{
		std::string extensionOf(const std::string& _path)
		{
			auto extension = std::filesystem::path(_path).extension().string();
			std::transform(extension.begin(), extension.end(), extension.begin(),
			               [](const unsigned char _c) { return static_cast<char>(std::tolower(_c)); });
			return extension;
		}

		// A karaoke .kar is a Standard MIDI File whose lyrics are text meta events, which the SMF reader skips.
		bool isSmf(const std::string& _extension)
		{
			return _extension == ".mid" || _extension == ".midi" || _extension == ".kar";
		}
	}

	bool isSupported(const std::string& _path)
	{
		const auto extension = extensionOf(_path);
		return isSmf(extension) || extension == ".rcp" || extension == ".r36" || extension == ".g36";
	}

	bool read(const std::string& _path, std::vector<synthLib::midi::Event>& _events, std::string& _error)
	{
		_events.clear();
		_error.clear();
		const auto name = std::filesystem::path(_path).filename().string();
		if(!isSupported(_path))
		{
			_error = name + ": expected a .mid, .midi, .kar, .rcp, .r36, or .g36 file";
			return false;
		}
		std::ifstream stream(_path, std::ios::binary);
		if(!stream)
		{
			_error = "Cannot read '" + _path + "'";
			return false;
		}
		const std::vector<uint8_t> data((std::istreambuf_iterator<char>(stream)), std::istreambuf_iterator<char>());
		if(stream.bad())
		{
			_error = "Cannot read '" + _path + "'";
			return false;
		}
		// A file the decoders cannot make sense of is a rejected entry, not a terminate handler.
		bool decoded;
		try
		{
			decoded = isSmf(extensionOf(_path)) ? synthLib::midi::readSmf(data, _events, _error)
			                                    : synthLib::midi::readRcp(data, _events, _error);
		}
		catch(const std::exception& e)
		{
			_events.clear();
			_error = name + ": " + e.what();
			return false;
		}
		if(!decoded)
		{
			_error = name + ": " + _error;
			return false;
		}
		return true;
	}
}
