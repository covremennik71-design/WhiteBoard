cmake_minimum_required(VERSION 3.16)
project(fallmuz2_native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(fallmuz_geometry STATIC src/geometry.cpp)
target_include_directories(fallmuz_geometry PUBLIC include)
target_compile_options(fallmuz_geometry PRIVATE
  $<$<CXX_COMPILER_ID:GNU,Clang>:-Wall;-Wextra;-Wpedantic>
  $<$<CXX_COMPILER_ID:MSVC>:/W4>
)

add_executable(fallmuz-core src/main.cpp)
target_link_libraries(fallmuz-core PRIVATE fallmuz_geometry)

enable_testing()
add_executable(geometry-test tests/geometry_test.cpp)
target_link_libraries(geometry-test PRIVATE fallmuz_geometry)
add_test(NAME geometry-test COMMAND geometry-test)
add_test(
  NAME cli-smoke-test
  COMMAND ${CMAKE_COMMAND}
    -DPROGRAM=$<TARGET_FILE:fallmuz-core>
    -P ${CMAKE_CURRENT_SOURCE_DIR}/tests/cli_test.cmake
)
