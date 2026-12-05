cmake_minimum_required(VERSION 3.15)

# 88emu without the player: gearmulator's 88lib with the cores and chips it needs, extracted by
# tools/extract.py (see UPSTREAM.txt for the commit). One static library; the host talks to it
# through src/ronaldo/88emu/88lib/c_interface.h.
project(emu88wasm VERSION 2.2.31 LANGUAGES C CXX)

if(NOT CMAKE_BUILD_TYPE)
	set(CMAKE_BUILD_TYPE Release)
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(S ${CMAKE_CURRENT_SOURCE_DIR}/src)
file(GLOB_RECURSE EMU88_SOURCES CONFIGURE_DEPENDS ${S}/*.cpp ${S}/*.c)
if(NOT EMSCRIPTEN)
	list(FILTER EMU88_SOURCES EXCLUDE REGEX "/framework/wasmJit/")
endif()

add_library(emu88 STATIC ${EMU88_SOURCES})

if(MINGW)
	# Upstream builds these sources on Windows with MSVC only: shlobj_core.h is forwarded to
	# shlobj.h, and path::u8string() keeps returning std::string as it does before C++20.
	target_include_directories(emu88 PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/compat/mingw)
	target_compile_options(emu88 PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-fno-char8_t>)
endif()

# The include roots gearmulator's targets export, in the order its sources rely on.
target_include_directories(emu88 PUBLIC
	${S}/ronaldo/88emu ${S}/ronaldo ${S}/framework ${S} ${S}/cpu ${S}/cpu/dsp56300/source ${S}/3rdparty)

target_compile_definitions(emu88 PRIVATE
	EMU88_VERSION_STRING="${PROJECT_VERSION}"
	$<$<NOT:$<CONFIG:Debug>>:NDEBUG>)

if(EMSCRIPTEN)
	# The chips' JITs emit WebAssembly through src/framework/wasmJit; the final link needs table growth.
	# std::filesystem reports through exceptions: native WebAssembly ones, on every object.
	target_compile_options(emu88 PUBLIC -fwasm-exceptions -msimd128)
	target_link_options(emu88 INTERFACE -fwasm-exceptions -sALLOW_TABLE_GROWTH=1)

	# emu88.js + emu88.wasm: the C interface and the song player's, nothing else. Every emu88_* function of
	# c_interface.h and wasm/emu88_player.h is exported under its C name with a leading underscore, as Emscripten does.
	file(READ ${S}/ronaldo/88emu/88lib/c_interface.h EMU88_HEADER)
	file(READ ${CMAKE_CURRENT_SOURCE_DIR}/wasm/emu88_player.h EMU88_PLAYER_HEADER)
	# a function added to either header is exported by the next build, which configures again
	set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
		${S}/ronaldo/88emu/88lib/c_interface.h ${CMAKE_CURRENT_SOURCE_DIR}/wasm/emu88_player.h)
	string(REGEX MATCHALL "emu88_[a-z0-9_]+\\(" EMU88_CALLS "${EMU88_HEADER}${EMU88_PLAYER_HEADER}")
	list(REMOVE_DUPLICATES EMU88_CALLS)
	set(EMU88_EXPORTS _malloc _free)
	foreach(c IN LISTS EMU88_CALLS)
		string(REPLACE "(" "" c "${c}")
		list(APPEND EMU88_EXPORTS _${c})
	endforeach()
	list(JOIN EMU88_EXPORTS "," EMU88_EXPORTS)

	add_executable(emu88wasm wasm/emu88_wasm.cpp wasm/emu88_player.cpp wasm/player_midi_file.cpp)
	target_link_libraries(emu88wasm PRIVATE emu88)
	set_target_properties(emu88wasm PROPERTIES OUTPUT_NAME emu88 SUFFIX ".js" RUNTIME_OUTPUT_DIRECTORY ${CMAKE_CURRENT_BINARY_DIR}/site)
	# WORKERFS lets the web page's worker mount the user's ROM files without reading them whole.
	target_link_options(emu88wasm PRIVATE
		--no-entry
		-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createEmu88
		-sENVIRONMENT=web,worker,node
		-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=1MB
		-sFORCE_FILESYSTEM=1 -lworkerfs.js
		-sEXPORTED_FUNCTIONS=${EMU88_EXPORTS}
		-sEXPORTED_RUNTIME_METHODS=FS,WORKERFS,UTF8ToString,stringToUTF8,lengthBytesUTF8,HEAPU8,HEAP16,HEAPU32,HEAPF32)

	# The web page next to the module: <build>/site is the folder to serve or deploy.
	add_custom_command(TARGET emu88wasm POST_BUILD
		COMMAND ${CMAKE_COMMAND} -E copy_directory ${CMAKE_CURRENT_SOURCE_DIR}/web ${CMAKE_CURRENT_BINARY_DIR}/site
		COMMENT "Copying web/ next to emu88.js")
	# Changes to the page alone: cmake --build build-web --target web
	add_custom_target(web
		COMMAND ${CMAKE_COMMAND} -E copy_directory ${CMAKE_CURRENT_SOURCE_DIR}/web ${CMAKE_CURRENT_BINARY_DIR}/site)
else()
	# The asmjit back ends are not in this tree: native builds run the chips on their interpreters,
	# which are the bit-exact reference.
	target_compile_definitions(emu88 PUBLIC CHIPS_FORCE_NO_JIT=1)

	# Renders what wasm/test_node.mjs renders, for a sample-by-sample comparison with the wasm build.
	add_executable(emu88render tools/emu88render.cpp)
	target_link_libraries(emu88render PRIVATE emu88)
	if(MINGW)
		target_link_options(emu88render PRIVATE -static)
	endif()
endif()
