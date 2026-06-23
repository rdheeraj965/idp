cmake_minimum_required(VERSION 3.20.0)

# Initialize Zephyr
find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(ai_posture_node)

# Add our main application file
target_sources(app PRIVATE src/main.cpp)

# 1. FIXED INCLUDE PATH: Added the project root to the include directories
target_include_directories(app PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}
    ${CMAKE_CURRENT_SOURCE_DIR}/edge-impulse-sdk
    ${CMAKE_CURRENT_SOURCE_DIR}/model-parameters
    ${CMAKE_CURRENT_SOURCE_DIR}/tflite-model
)

# 2. Find all C/C++ source files in the Edge Impulse folders
file(GLOB_RECURSE EI_CXX_SOURCES
    "edge-impulse-sdk/*.cpp"
    "edge-impulse-sdk/*.cc"
    "edge-impulse-sdk/*.c"
    "tflite-model/*.cpp"
    "tflite-model/*.c"
)

# 3. LINKER FIX: Exclude conflicting porting files for other platforms
list(FILTER EI_CXX_SOURCES EXCLUDE REGEX "edge-impulse-sdk/porting/(arduino|mbed|mingw32|posix|silabs|stm32-cubeai|ti)/.*")

# 4. Add them to the application build target
target_sources(app PRIVATE ${EI_CXX_SOURCES})

# 5. Add compiler flags required by Edge Impulse to suppress 3rd party warnings
target_compile_options(app PRIVATE -w)