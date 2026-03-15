#include "firmware/serial_protocol.hpp"

#include <ctype.h>
#include <stdio.h>
#include <string.h>

#include "cJSON.h"

namespace {

bool is_safe_token(const char *value)
{
    for (const char *cursor = value; *cursor != '\0'; ++cursor) {
        if (!(isalnum(*cursor) || *cursor == '-' || *cursor == '_' || *cursor == '.')) {
            return false;
        }
    }
    return true;
}

void copy_string(char *target, size_t target_size, const char *source)
{
    if (target_size == 0) {
        return;
    }
    strncpy(target, source, target_size - 1);
    target[target_size - 1] = '\0';
}

bool extract_request_id(const cJSON *root, serial_message_t *message)
{
    const cJSON *request_id = cJSON_GetObjectItemCaseSensitive(root, "requestId");
    if (request_id == nullptr || cJSON_IsNull(request_id)) {
        return true;
    }
    if (!cJSON_IsString(request_id) || request_id->valuestring == nullptr || !is_safe_token(request_id->valuestring)) {
        copy_string(message->error, sizeof(message->error), "requestId must be a safe string");
        return false;
    }
    copy_string(message->request_id, sizeof(message->request_id), request_id->valuestring);
    return true;
}

bool extract_type(const cJSON *root, serial_message_t *message, const char **type)
{
    const cJSON *type_node = cJSON_GetObjectItemCaseSensitive(root, "type");
    if (!cJSON_IsString(type_node) || type_node->valuestring == nullptr) {
        copy_string(message->error, sizeof(message->error), "type is required");
        return false;
    }
    *type = type_node->valuestring;
    copy_string(message->command_name, sizeof(message->command_name), type_node->valuestring);
    return true;
}

bool set_input(controller_state_command_t *command, size_t index, const char *name)
{
    if (index >= controller_command_max_inputs) {
        return false;
    }
    if (!controller_input_from_name(name, &command->inputs[index])) {
        return false;
    }
    command->input = command->inputs[0];
    command->input_count = index + 1;
    return true;
}

bool extract_inputs(const cJSON *root, serial_message_t *message)
{
    const cJSON *inputs = cJSON_GetObjectItemCaseSensitive(root, "inputs");
    if (cJSON_IsArray(inputs)) {
        const int count = cJSON_GetArraySize(inputs);
        if (count <= 0) {
            copy_string(message->error, sizeof(message->error), "inputs must be a non-empty array");
            return false;
        }
        if (count > static_cast<int>(controller_command_max_inputs)) {
            copy_string(message->error, sizeof(message->error), "too many inputs");
            return false;
        }
        for (int index = 0; index < count; ++index) {
            const cJSON *input = cJSON_GetArrayItem(inputs, index);
            if (!cJSON_IsString(input) || input->valuestring == nullptr) {
                copy_string(message->error, sizeof(message->error), "inputs must contain only strings");
                return false;
            }
            if (!set_input(&message->command, static_cast<size_t>(index), input->valuestring)) {
                copy_string(message->error, sizeof(message->error), "unknown input");
                return false;
            }
        }
        return true;
    }

    const cJSON *input = cJSON_GetObjectItemCaseSensitive(root, "input");
    if (!cJSON_IsString(input) || input->valuestring == nullptr) {
        copy_string(message->error, sizeof(message->error), "input is required");
        return false;
    }
    if (!set_input(&message->command, 0, input->valuestring)) {
        copy_string(message->error, sizeof(message->error), "unknown input");
        return false;
    }
    return true;
}

bool extract_stick(const cJSON *root, serial_message_t *message)
{
    const cJSON *stick = cJSON_GetObjectItemCaseSensitive(root, "stick");
    const cJSON *x = cJSON_GetObjectItemCaseSensitive(root, "x");
    const cJSON *y = cJSON_GetObjectItemCaseSensitive(root, "y");

    if (!cJSON_IsString(stick) || stick->valuestring == nullptr) {
        copy_string(message->error, sizeof(message->error), "stick is required");
        return false;
    }
    if (!controller_stick_from_name(stick->valuestring, &message->command.stick)) {
        copy_string(message->error, sizeof(message->error), "unknown stick");
        return false;
    }
    if (!cJSON_IsNumber(x) || !cJSON_IsNumber(y)) {
        copy_string(message->error, sizeof(message->error), "x and y are required");
        return false;
    }
    message->command.x = static_cast<float>(x->valuedouble);
    message->command.y = static_cast<float>(y->valuedouble);
    return true;
}

void print_line(const char *line)
{
    puts(line);
    fflush(stdout);
}

}  // namespace

serial_message_t serial_parse_line(const char *line)
{
    serial_message_t message = {
        .kind = serial_message_kind_t::empty,
        .command = {
            .kind = controller_command_kind_t::reset_state,
            .input = controller_input_t::none,
            .inputs = {},
            .input_count = 0,
            .stick = controller_stick_id_t::left,
            .x = 0.0f,
            .y = 0.0f,
        },
        .request_id = {},
        .command_name = {},
        .alias = {},
        .error = {},
    };

    if (line == nullptr || line[0] == '\0') {
        return message;
    }

    if (line[0] != '{') {
        message.kind = serial_message_kind_t::compatibility_alias;
        copy_string(message.alias, sizeof(message.alias), line);
        copy_string(message.command_name, sizeof(message.command_name), "alias");
        return message;
    }

    cJSON *root = cJSON_Parse(line);
    if (root == nullptr) {
        message.kind = serial_message_kind_t::invalid;
        copy_string(message.error, sizeof(message.error), "invalid json");
        return message;
    }

    const char *type = nullptr;
    if (!extract_type(root, &message, &type) || !extract_request_id(root, &message)) {
        message.kind = serial_message_kind_t::invalid;
        cJSON_Delete(root);
        return message;
    }

    if (strcmp(type, "hello") == 0) {
        message.kind = serial_message_kind_t::hello;
    } else if (strcmp(type, "status") == 0) {
        message.kind = serial_message_kind_t::status;
    } else if (strcmp(type, "ping") == 0) {
        message.kind = serial_message_kind_t::ping;
    } else if (strcmp(type, "press") == 0) {
        message.kind = serial_message_kind_t::state_command;
        message.command.kind = controller_command_kind_t::press;
        if (!extract_inputs(root, &message)) {
            message.kind = serial_message_kind_t::invalid;
        }
    } else if (strcmp(type, "release") == 0) {
        message.kind = serial_message_kind_t::state_command;
        message.command.kind = controller_command_kind_t::release;
        if (!extract_inputs(root, &message)) {
            message.kind = serial_message_kind_t::invalid;
        }
    } else if (strcmp(type, "tap") == 0) {
        message.kind = serial_message_kind_t::state_command;
        message.command.kind = controller_command_kind_t::tap;
        if (!extract_inputs(root, &message)) {
            message.kind = serial_message_kind_t::invalid;
        }
    } else if (strcmp(type, "setStick") == 0) {
        message.kind = serial_message_kind_t::state_command;
        message.command.kind = controller_command_kind_t::set_stick;
        if (!extract_stick(root, &message)) {
            message.kind = serial_message_kind_t::invalid;
        }
    } else if (strcmp(type, "resetState") == 0) {
        message.kind = serial_message_kind_t::state_command;
        message.command.kind = controller_command_kind_t::reset_state;
    } else {
        message.kind = serial_message_kind_t::invalid;
        copy_string(message.error, sizeof(message.error), "unknown command");
    }

    cJSON_Delete(root);
    return message;
}

void serial_send_ready(bool connected, bool paired)
{
    char line[160];
    snprintf(
        line,
        sizeof(line),
        "{\"type\":\"ready\",\"protocolVersion\":1,\"connected\":%s,\"paired\":%s}",
        connected ? "true" : "false",
        paired ? "true" : "false"
    );
    print_line(line);
}

void serial_send_status(bool connected, bool paired)
{
    char line[160];
    snprintf(
        line,
        sizeof(line),
        "{\"type\":\"status\",\"connected\":%s,\"paired\":%s}",
        connected ? "true" : "false",
        paired ? "true" : "false"
    );
    print_line(line);
}

void serial_send_ok(const char *request_id, const char *command_name)
{
    char line[192];
    snprintf(
        line,
        sizeof(line),
        "{\"type\":\"ok\",\"requestId\":\"%s\",\"command\":\"%s\"}",
        request_id == nullptr ? "" : request_id,
        command_name == nullptr ? "" : command_name
    );
    print_line(line);
}

void serial_send_error(const char *request_id, const char *command_name, const char *message)
{
    char line[256];
    snprintf(
        line,
        sizeof(line),
        "{\"type\":\"error\",\"requestId\":\"%s\",\"command\":\"%s\",\"message\":\"%s\"}",
        request_id == nullptr ? "" : request_id,
        command_name == nullptr ? "" : command_name,
        message == nullptr ? "unknown error" : message
    );
    print_line(line);
}

void serial_send_event(const char *name, bool connected, bool paired)
{
    char line[192];
    snprintf(
        line,
        sizeof(line),
        "{\"type\":\"event\",\"name\":\"%s\",\"connected\":%s,\"paired\":%s}",
        name == nullptr ? "" : name,
        connected ? "true" : "false",
        paired ? "true" : "false"
    );
    print_line(line);
}
