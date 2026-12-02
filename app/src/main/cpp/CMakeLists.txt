cmake_minimum_required(VERSION 3.18)
project(wabotroma)

set(LIBNODE ${CMAKE_SOURCE_DIR}/../../../libnode)
add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES IMPORTED_LOCATION ${LIBNODE}/bin/${ANDROID_ABI}/libnode.so)
include_directories(${LIBNODE}/include)

add_library(native-lib SHARED native-lib.cpp)
target_link_libraries(native-lib node log)
