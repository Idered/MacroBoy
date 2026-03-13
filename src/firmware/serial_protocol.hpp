#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "firmware/controller_state.hpp"

enum class serial_message_kind_t : uint8_t {
    empty,
    hello,
    status,
    ping,
    state_command,
    compatibility_alias,
    invalid,
};

typedef struct {
    serial_message_kind_t kind;
    controller_state_command_t command;
    char request_id[32];
    char command_name[16];
    char alias[32];
    char error[96];
} serial_message_t;

serial_message_t serial_parse_line(const char *line);
void serial_send_ready(bool connected, bool paired);
void serial_send_status(bool connected, bool paired);
void serial_send_ok(const char *request_id, const char *command_name);
void serial_send_error(const char *request_id, const char *command_name, const char *message);
void serial_send_event(const char *name, bool connected, bool paired);
