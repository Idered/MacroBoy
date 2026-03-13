#pragma once

#include <stddef.h>
#include <stdint.h>

#include "freertos/FreeRTOS.h"
#include "switch_joycon_protocol.hpp"

enum class controller_command_kind_t : uint8_t {
    press,
    release,
    set_stick,
    reset_state,
};

enum class controller_input_t : uint8_t {
    none,
    a,
    b,
    x,
    y,
    l,
    r,
    zl,
    zr,
    plus,
    minus,
    home,
    capture,
    sl,
    sr,
    dpad_up,
    dpad_down,
    dpad_left,
    dpad_right,
};

enum class controller_stick_id_t : uint8_t {
    left,
    right,
};

typedef struct {
    switch_button_t buttons;
    switch_stick_t left_stick;
    switch_stick_t right_stick;
} controller_state_t;

typedef struct {
    controller_command_kind_t kind;
    controller_input_t input;
    controller_stick_id_t stick;
    float x;
    float y;
} controller_state_command_t;

typedef struct {
    controller_state_command_t press_commands[2];
    size_t press_count;
    controller_state_command_t release_commands[2];
    size_t release_count;
    TickType_t hold_ticks;
} compat_command_sequence_t;

controller_state_t controller_state_neutral();
bool controller_input_from_name(const char *name, controller_input_t *input);
bool controller_stick_from_name(const char *name, controller_stick_id_t *stick);
bool controller_compat_sequence_from_name(const char *name, compat_command_sequence_t *sequence);
void controller_state_apply(controller_state_t *state, const controller_state_command_t *command);
