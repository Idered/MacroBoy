#include "firmware/controller_state.hpp"

#include <math.h>
#include <string.h>

namespace {

switch_stick_t make_stick(uint16_t x, uint16_t y)
{
    switch_stick_t stick{};
    x &= 0x0fff;
    y &= 0x0fff;
    stick.raw[0] = static_cast<uint8_t>(x & 0xff);
    stick.raw[1] = static_cast<uint8_t>(((x >> 8) & 0x0f) | ((y & 0x0f) << 4));
    stick.raw[2] = static_cast<uint8_t>((y >> 4) & 0xff);
    return stick;
}

uint16_t normalize_axis(float value)
{
    if (value < -1.0f) {
        value = -1.0f;
    } else if (value > 1.0f) {
        value = 1.0f;
    }
    return static_cast<uint16_t>(lroundf(((value + 1.0f) * 4095.0f) / 2.0f));
}

switch_stick_t logical_to_left_stick(float x, float y)
{
    return make_stick(normalize_axis(x), normalize_axis(y));
}

switch_stick_t logical_to_right_stick(float x, float y)
{
    return make_stick(normalize_axis(x), normalize_axis(-y));
}

void set_button_state(switch_button_t *buttons, controller_input_t input, bool pressed)
{
    switch (input) {
    case controller_input_t::a:
        buttons->a = pressed;
        break;
    case controller_input_t::b:
        buttons->b = pressed;
        break;
    case controller_input_t::x:
        buttons->x = pressed;
        break;
    case controller_input_t::y:
        buttons->y = pressed;
        break;
    case controller_input_t::l:
        buttons->l = pressed;
        break;
    case controller_input_t::r:
        buttons->r = pressed;
        break;
    case controller_input_t::zl:
        buttons->zl = pressed;
        break;
    case controller_input_t::zr:
        buttons->zr = pressed;
        break;
    case controller_input_t::plus:
        buttons->plus = pressed;
        break;
    case controller_input_t::minus:
        buttons->minus = pressed;
        break;
    case controller_input_t::home:
        buttons->home = pressed;
        break;
    case controller_input_t::capture:
        buttons->capture = pressed;
        break;
    case controller_input_t::sl:
        buttons->lsl = pressed;
        buttons->rsl = pressed;
        break;
    case controller_input_t::sr:
        buttons->lsr = pressed;
        buttons->rsr = pressed;
        break;
    case controller_input_t::dpad_up:
        buttons->dpad_up = pressed;
        break;
    case controller_input_t::dpad_down:
        buttons->dpad_down = pressed;
        break;
    case controller_input_t::dpad_left:
        buttons->dpad_left = pressed;
        break;
    case controller_input_t::dpad_right:
        buttons->dpad_right = pressed;
        break;
    case controller_input_t::none:
        break;
    }
}

void apply_button_command(controller_state_t *state, const controller_state_command_t *command, bool pressed)
{
    if (command->input_count > 0) {
        for (size_t index = 0; index < command->input_count; ++index) {
            set_button_state(&state->buttons, command->inputs[index], pressed);
        }
        return;
    }
    set_button_state(&state->buttons, command->input, pressed);
}

void set_press_release_pair(
    compat_command_sequence_t *sequence,
    controller_input_t first,
    controller_input_t second = controller_input_t::none
)
{
    sequence->press_commands[0] = {
        .kind = controller_command_kind_t::press,
        .input = first,
        .stick = controller_stick_id_t::left,
        .x = 0.0f,
        .y = 0.0f,
    };
    sequence->release_commands[0] = {
        .kind = controller_command_kind_t::release,
        .input = first,
        .stick = controller_stick_id_t::left,
        .x = 0.0f,
        .y = 0.0f,
    };
    sequence->press_count = 1;
    sequence->release_count = 1;
    if (second != controller_input_t::none) {
        sequence->press_commands[1] = {
            .kind = controller_command_kind_t::press,
            .input = second,
            .stick = controller_stick_id_t::left,
            .x = 0.0f,
            .y = 0.0f,
        };
        sequence->release_commands[1] = {
            .kind = controller_command_kind_t::release,
            .input = second,
            .stick = controller_stick_id_t::left,
            .x = 0.0f,
            .y = 0.0f,
        };
        sequence->press_count = 2;
        sequence->release_count = 2;
    }
}

}  // namespace

controller_state_t controller_state_neutral()
{
    controller_state_t state{};
    state.left_stick = logical_to_left_stick(0.0f, 0.0f);
    state.right_stick = logical_to_right_stick(0.0f, 0.0f);
    return state;
}

bool controller_input_from_name(const char *name, controller_input_t *input)
{
    struct {
        const char *name;
        controller_input_t input;
    } const button_names[] = {
        {"A", controller_input_t::a},
        {"B", controller_input_t::b},
        {"X", controller_input_t::x},
        {"Y", controller_input_t::y},
        {"L", controller_input_t::l},
        {"R", controller_input_t::r},
        {"ZL", controller_input_t::zl},
        {"ZR", controller_input_t::zr},
        {"PLUS", controller_input_t::plus},
        {"MINUS", controller_input_t::minus},
        {"HOME", controller_input_t::home},
        {"CAPTURE", controller_input_t::capture},
        {"SL", controller_input_t::sl},
        {"SR", controller_input_t::sr},
        {"UP", controller_input_t::dpad_up},
        {"DOWN", controller_input_t::dpad_down},
        {"LEFT", controller_input_t::dpad_left},
        {"RIGHT", controller_input_t::dpad_right},
    };

    for (const auto &entry : button_names) {
        if (strcmp(name, entry.name) == 0) {
            *input = entry.input;
            return true;
        }
    }
    return false;
}

bool controller_stick_from_name(const char *name, controller_stick_id_t *stick)
{
    if (strcmp(name, "left") == 0) {
        *stick = controller_stick_id_t::left;
        return true;
    }
    if (strcmp(name, "right") == 0) {
        *stick = controller_stick_id_t::right;
        return true;
    }
    return false;
}

bool controller_compat_sequence_from_name(const char *name, compat_command_sequence_t *sequence)
{
    *sequence = {};
    sequence->hold_ticks = pdMS_TO_TICKS(80);

    if (strcmp(name, "w") == 0) {
        sequence->press_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = 1.0f};
        sequence->release_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = 0.0f};
        sequence->press_count = 1;
        sequence->release_count = 1;
        return true;
    }
    if (strcmp(name, "a") == 0) {
        sequence->press_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = -1.0f, .y = 0.0f};
        sequence->release_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = 0.0f};
        sequence->press_count = 1;
        sequence->release_count = 1;
        return true;
    }
    if (strcmp(name, "s") == 0) {
        sequence->press_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = -1.0f};
        sequence->release_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = 0.0f};
        sequence->press_count = 1;
        sequence->release_count = 1;
        return true;
    }
    if (strcmp(name, "d") == 0) {
        sequence->press_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 1.0f, .y = 0.0f};
        sequence->release_commands[0] = {.kind = controller_command_kind_t::set_stick, .input = controller_input_t::none, .stick = controller_stick_id_t::left, .x = 0.0f, .y = 0.0f};
        sequence->press_count = 1;
        sequence->release_count = 1;
        return true;
    }
    if (strcmp(name, "j") == 0 || strcmp(name, "A") == 0) {
        set_press_release_pair(sequence, controller_input_t::a);
        return true;
    }
    if (strcmp(name, "k") == 0 || strcmp(name, "B") == 0) {
        set_press_release_pair(sequence, controller_input_t::b);
        return true;
    }
    if (strcmp(name, "u") == 0 || strcmp(name, "X") == 0) {
        set_press_release_pair(sequence, controller_input_t::x);
        return true;
    }
    if (strcmp(name, "i") == 0 || strcmp(name, "Y") == 0) {
        set_press_release_pair(sequence, controller_input_t::y);
        return true;
    }
    if (strcmp(name, "q") == 0 || strcmp(name, "L") == 0) {
        set_press_release_pair(sequence, controller_input_t::l);
        return true;
    }
    if (strcmp(name, "e") == 0 || strcmp(name, "R") == 0) {
        set_press_release_pair(sequence, controller_input_t::r);
        return true;
    }
    if (strcmp(name, "z") == 0 || strcmp(name, "ZL") == 0) {
        set_press_release_pair(sequence, controller_input_t::zl);
        return true;
    }
    if (strcmp(name, "c") == 0 || strcmp(name, "ZR") == 0) {
        set_press_release_pair(sequence, controller_input_t::zr);
        return true;
    }
    if (strcmp(name, "o") == 0 || strcmp(name, "PLUS") == 0) {
        set_press_release_pair(sequence, controller_input_t::plus);
        return true;
    }
    if (strcmp(name, "m") == 0 || strcmp(name, "MINUS") == 0) {
        set_press_release_pair(sequence, controller_input_t::minus);
        return true;
    }
    if (strcmp(name, "h") == 0 || strcmp(name, "HOME") == 0) {
        set_press_release_pair(sequence, controller_input_t::home);
        return true;
    }
    if (strcmp(name, "v") == 0 || strcmp(name, "CAPTURE") == 0) {
        set_press_release_pair(sequence, controller_input_t::capture);
        return true;
    }
    if (strcmp(name, "UP") == 0) {
        set_press_release_pair(sequence, controller_input_t::dpad_up);
        return true;
    }
    if (strcmp(name, "DOWN") == 0) {
        set_press_release_pair(sequence, controller_input_t::dpad_down);
        return true;
    }
    if (strcmp(name, "LEFT") == 0) {
        set_press_release_pair(sequence, controller_input_t::dpad_left);
        return true;
    }
    if (strcmp(name, "RIGHT") == 0) {
        set_press_release_pair(sequence, controller_input_t::dpad_right);
        return true;
    }
    if (strcmp(name, "1") == 0 || strcmp(name, "SL") == 0) {
        set_press_release_pair(sequence, controller_input_t::sl);
        return true;
    }
    if (strcmp(name, "2") == 0 || strcmp(name, "SR") == 0) {
        set_press_release_pair(sequence, controller_input_t::sr);
        return true;
    }
    if (strcmp(name, "p") == 0 || strcmp(name, "P") == 0 || strcmp(name, "LR") == 0 || strcmp(name, "L+R") == 0) {
        set_press_release_pair(sequence, controller_input_t::l, controller_input_t::r);
        return true;
    }
    if (strcmp(name, "n") == 0 || strcmp(name, "J") == 0 || strcmp(name, "SLSR") == 0 || strcmp(name, "SL+SR") == 0) {
        set_press_release_pair(sequence, controller_input_t::sl, controller_input_t::sr);
        return true;
    }
    return false;
}

void controller_state_apply(controller_state_t *state, const controller_state_command_t *command)
{
    switch (command->kind) {
    case controller_command_kind_t::press:
        apply_button_command(state, command, true);
        break;
    case controller_command_kind_t::release:
        apply_button_command(state, command, false);
        break;
    case controller_command_kind_t::tap:
        break;
    case controller_command_kind_t::set_stick:
        if (command->stick == controller_stick_id_t::left) {
            state->left_stick = logical_to_left_stick(command->x, command->y);
        } else {
            state->right_stick = logical_to_right_stick(command->x, command->y);
        }
        break;
    case controller_command_kind_t::reset_state:
        *state = controller_state_neutral();
        break;
    }
}
