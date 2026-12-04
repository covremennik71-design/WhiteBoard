cmake_minimum_required(VERSION 3.16)
project(WhiteBoardMBC_native LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(whiteboardmbc_geometry STATIC src/geometry.cpp)
target_include_directories(whiteboardmbc_geometry PUBLIC include)
target_compile_options(whiteboardmbc_geometry PRIVATE
  $<$<CXX_COMPILER_ID:GNU,Clang>:-Wall;-Wextra;-Wpedantic>
  $<$<CXX_COMPILER_ID:MSVC>:/W4>
)

add_executable(whiteboardmbc-core src/main.cpp)
target_link_libraries(whiteboardmbc-core PRIVATE whiteboardmbc_geometry)

enable_testing()
add_executable(geometry-test tests/geometry_test.cpp)
target_link_libraries(geometry-test PRIVATE whiteboardmbc_geometry)
add_test(NAME geometry-test COMMAND geometry-test)
add_test(
  NAME cli-smoke-test
  COMMAND ${CMAKE_COMMAND}
    -DPROGRAM=$<TARGET_FILE:whiteboardmbc-core>
    -P ${CMAKE_CURRENT_SOURCE_DIR}/tests/cli_test.cmake
)
