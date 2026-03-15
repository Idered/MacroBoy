#include <stdio.h>
#include <string.h>

#include "esp_bt.h"
#include "esp_bt_device.h"
#include "esp_bt_main.h"
#include "esp_gap_bt_api.h"
#include "esp_hidd_api.h"
#include "esp_log.h"
#include "firmware/controller_state.hpp"
#include "firmware/serial_protocol.hpp"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "nvs_flash.h"
#include "switch_joycon_protocol.hpp"

#define STATE_QUEUE_DEPTH 32
#define SERIAL_COMMAND_MAX_LEN 512
#define HID_CONNECT_DELAY_MS 100
#define TAP_HOLD_MS 30
#define TAP_POST_DELAY_MS 30

static const char *TAG = "switch2";
static const char *BT_DEVICE_NAME = "Pro Controller";

typedef struct {
    bool connected;
    bool paired;
    bool connect_in_progress;
    esp_hidd_protocol_mode_t protocol_mode;
    esp_bd_addr_t host_address;
} bt_state_t;

static QueueHandle_t s_state_queue;
static TaskHandle_t s_hid_connect_task;
static controller_state_t s_controller_state = controller_state_neutral();
static bt_state_t s_bt = {
    .connected = false,
    .paired = false,
    .connect_in_progress = false,
    .protocol_mode = ESP_HIDD_REPORT_MODE,
    .host_address = {},
};

static void send_switch_report(uint16_t len, const uint8_t *data);
static bool enqueue_checked_command(
    const controller_state_command_t &command,
    const char *request_id,
    const char *command_name
);
static void queue_compat_sequence(const char *alias);
static SwitchJoyconProtocol s_protocol(send_switch_report);

static char *trim_line(char *value)
{
    char *end = value + strlen(value);
    while (end > value && (*(end - 1) == '\r' || *(end - 1) == '\n' || *(end - 1) == ' ')) {
        --end;
    }
    *end = '\0';
    return value;
}

static void handle_serial_line(char *line)
{
    trim_line(line);
    serial_message_t message = serial_parse_line(line);
    switch (message.kind) {
    case serial_message_kind_t::empty:
        break;
    case serial_message_kind_t::hello:
        serial_send_ready(s_bt.connected, s_bt.paired);
        break;
    case serial_message_kind_t::status:
        serial_send_status(s_bt.connected, s_bt.paired);
        break;
    case serial_message_kind_t::ping:
        serial_send_ok(message.request_id, message.command_name);
        break;
    case serial_message_kind_t::state_command:
        enqueue_checked_command(message.command, message.request_id, message.command_name);
        break;
    case serial_message_kind_t::compatibility_alias:
        queue_compat_sequence(message.alias);
        break;
    case serial_message_kind_t::invalid:
        serial_send_error(message.request_id, message.command_name, message.error);
        ESP_LOGW(TAG, "invalid serial command: %s", message.error);
        break;
    }
}

static void send_switch_report(uint16_t len, const uint8_t *data)
{
    if (!s_bt.connected || len < 2) {
        return;
    }

    esp_err_t err = esp_bt_hid_device_send_report(
        ESP_HIDD_REPORT_TYPE_INTRDATA,
        data[0],
        len - 1,
        const_cast<uint8_t *>(data + 1)
    );
    if (err != ESP_OK) {
        ESP_LOGW(TAG, "send report failed: %s", esp_err_to_name(err));
    }
}

static void send_current_state()
{
    if (!s_bt.connected) {
        return;
    }
    s_protocol.send_buttons(
        s_controller_state.buttons,
        s_controller_state.left_stick,
        s_controller_state.right_stick
    );
}

static bool enqueue_state_command(const controller_state_command_t &command)
{
    if (xQueueSend(s_state_queue, &command, 0) != pdTRUE) {
        ESP_LOGW(TAG, "dropping input, queue full");
        return false;
    }
    return true;
}

static bool enqueue_checked_command(
    const controller_state_command_t &command,
    const char *request_id,
    const char *command_name
)
{
    if (command.kind != controller_command_kind_t::reset_state && !s_bt.connected) {
        serial_send_error(request_id, command_name, "switch disconnected");
        return false;
    }
    if (!enqueue_state_command(command)) {
        serial_send_error(request_id, command_name, "controller queue full");
        return false;
    }
    serial_send_ok(request_id, command_name);
    return true;
}

static void controller_task(void *arg)
{
    controller_state_command_t command;

    while (true) {
        if (xQueueReceive(s_state_queue, &command, portMAX_DELAY) != pdTRUE) {
            continue;
        }
        if (command.kind == controller_command_kind_t::tap) {
            controller_state_command_t press = command;
            press.kind = controller_command_kind_t::press;
            controller_state_apply(&s_controller_state, &press);
            send_current_state();
            vTaskDelay(pdMS_TO_TICKS(TAP_HOLD_MS));

            controller_state_command_t release = command;
            release.kind = controller_command_kind_t::release;
            controller_state_apply(&s_controller_state, &release);
            send_current_state();
            vTaskDelay(pdMS_TO_TICKS(TAP_POST_DELAY_MS));
            continue;
        }
        controller_state_apply(&s_controller_state, &command);
        send_current_state();
    }
}

static void queue_compat_sequence(const char *alias)
{
    compat_command_sequence_t sequence{};
    if (!controller_compat_sequence_from_name(alias, &sequence)) {
        serial_send_error("", "alias", "unsupported command");
        ESP_LOGW(TAG, "unsupported command: %s", alias);
        return;
    }
    for (size_t index = 0; index < sequence.press_count; ++index) {
        if (!enqueue_checked_command(sequence.press_commands[index], "", "alias")) {
            return;
        }
    }
    vTaskDelay(sequence.hold_ticks);
    for (size_t index = 0; index < sequence.release_count; ++index) {
        if (!enqueue_checked_command(sequence.release_commands[index], "", "alias")) {
            return;
        }
    }
    ESP_LOGI(TAG, "queued command: %s", alias);
}

static void hid_connect_task(void *arg)
{
    esp_bd_addr_t address = {};

    while (true) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);

        if (s_bt.connected || s_bt.connect_in_progress) {
            continue;
        }

        memcpy(address, s_bt.host_address, sizeof(esp_bd_addr_t));
        if (memcmp(address, "\0\0\0\0\0\0", sizeof(esp_bd_addr_t)) == 0) {
            continue;
        }

        vTaskDelay(pdMS_TO_TICKS(HID_CONNECT_DELAY_MS));
        if (s_bt.connected || s_bt.connect_in_progress) {
            continue;
        }

        esp_err_t err = esp_bt_hid_device_connect(address);
        if (err == ESP_OK) {
            s_bt.connect_in_progress = true;
            ESP_LOGI(TAG, "initiating HID virtual cable to %02x:%02x:%02x:%02x:%02x:%02x",
                     address[0], address[1], address[2], address[3], address[4], address[5]);
        } else {
            ESP_LOGW(TAG, "esp_bt_hid_device_connect failed: %s", esp_err_to_name(err));
        }
    }
}

static void serial_command_task(void *arg)
{
    char chunk[SERIAL_COMMAND_MAX_LEN];
    char pending[SERIAL_COMMAND_MAX_LEN] = {};
    size_t pending_len = 0;

    ESP_LOGI(TAG, "USB serial control ready");
    ESP_LOGI(TAG, "Compatibility aliases: w a s d j k u i q e z c o m h v p n");
    serial_send_ready(s_bt.connected, s_bt.paired);

    while (true) {
        if (fgets(chunk, sizeof(chunk), stdin) == nullptr) {
            vTaskDelay(pdMS_TO_TICKS(20));
            continue;
        }

        const size_t chunk_len = strlen(chunk);
        if (pending_len + chunk_len >= sizeof(pending)) {
            pending_len = 0;
            pending[0] = '\0';
            serial_send_error("", "", "serial command too long");
            ESP_LOGW(TAG, "serial command exceeded %u bytes", static_cast<unsigned>(sizeof(pending) - 1));
            continue;
        }

        memcpy(pending + pending_len, chunk, chunk_len + 1);
        pending_len += chunk_len;

        char *line_start = pending;
        char *newline = nullptr;
        while ((newline = strchr(line_start, '\n')) != nullptr) {
            *newline = '\0';
            handle_serial_line(line_start);
            line_start = newline + 1;
        }

        if (line_start != pending) {
            const size_t remainder_len = strlen(line_start);
            memmove(pending, line_start, remainder_len + 1);
            pending_len = remainder_len;
        }
    }
}

static void set_discoverable(bool enabled)
{
    esp_bt_gap_set_scan_mode(
        enabled ? ESP_BT_CONNECTABLE : ESP_BT_NON_CONNECTABLE,
        enabled ? ESP_BT_GENERAL_DISCOVERABLE : ESP_BT_NON_DISCOVERABLE
    );
    serial_send_event(enabled ? "discoverable" : "hidden", s_bt.connected, s_bt.paired);
}

static void bt_gap_callback(esp_bt_gap_cb_event_t event, esp_bt_gap_cb_param_t *param)
{
    switch (event) {
    case ESP_BT_GAP_AUTH_CMPL_EVT:
        ESP_LOGI(TAG, "auth complete status=%d for %02x:%02x:%02x:%02x:%02x:%02x",
                 param->auth_cmpl.stat,
                 param->auth_cmpl.bda[0], param->auth_cmpl.bda[1], param->auth_cmpl.bda[2],
                 param->auth_cmpl.bda[3], param->auth_cmpl.bda[4], param->auth_cmpl.bda[5]);
        break;
    case ESP_BT_GAP_MODE_CHG_EVT:
        ESP_LOGI(TAG, "mode change mode=%d for %02x:%02x:%02x:%02x:%02x:%02x",
                 param->mode_chg.mode,
                 param->mode_chg.bda[0], param->mode_chg.bda[1], param->mode_chg.bda[2],
                 param->mode_chg.bda[3], param->mode_chg.bda[4], param->mode_chg.bda[5]);
        break;
    case ESP_BT_GAP_ACL_CONN_CMPL_STAT_EVT:
        if (param->acl_conn_cmpl_stat.stat == ESP_BT_STATUS_SUCCESS) {
            memcpy(s_bt.host_address, param->acl_conn_cmpl_stat.bda, sizeof(esp_bd_addr_t));
            if (s_hid_connect_task != nullptr) {
                xTaskNotifyGive(s_hid_connect_task);
            }
        }
        break;
    case ESP_BT_GAP_ACL_DISCONN_CMPL_STAT_EVT:
        s_bt.connect_in_progress = false;
        break;
    case ESP_BT_GAP_PIN_REQ_EVT: {
        esp_bt_pin_code_t pin_code = {'1', '2', '3', '4'};
        esp_bt_gap_pin_reply(param->pin_req.bda, true, 4, pin_code);
        break;
    }
    default:
        break;
    }
}

static void bt_hidd_callback(esp_hidd_cb_event_t event, esp_hidd_cb_param_t *param)
{
    static char app_name[50] = "Pro Controller";
    static char app_description[50] = "Nintendo Switch Pro Controller";
    static char app_provider[50] = "Nintendo";
    static esp_hidd_app_param_t app_param = {
        .name = app_name,
        .description = app_description,
        .provider = app_provider,
        .subclass = ESP_HID_CLASS_GPD,
        .desc_list = const_cast<uint8_t *>(kSwitchProDescriptor),
        .desc_list_len = kSwitchProDescriptorLength,
    };
    static esp_hidd_qos_param_t qos = {};

    switch (event) {
    case ESP_HIDD_INIT_EVT:
        if (param->init.status == ESP_HIDD_SUCCESS) {
            ESP_ERROR_CHECK(esp_bt_hid_device_register_app(&app_param, &qos, &qos));
            const uint8_t *address = esp_bt_dev_get_address();
            if (address != nullptr) {
                s_protocol.set_bt_address(address);
            }
            ESP_LOGI(TAG, "bluetooth HID initialized as %s", BT_DEVICE_NAME);
        }
        break;
    case ESP_HIDD_REGISTER_APP_EVT:
        ESP_LOGI(TAG, "bluetooth discoverable, open Switch > Controllers > Change Grip/Order");
        set_discoverable(true);
        break;
    case ESP_HIDD_OPEN_EVT:
        s_bt.connect_in_progress = (param->open.status == ESP_HIDD_SUCCESS &&
                                    param->open.conn_status == ESP_HIDD_CONN_STATE_CONNECTING);
        s_bt.connected = (param->open.status == ESP_HIDD_SUCCESS &&
                          param->open.conn_status == ESP_HIDD_CONN_STATE_CONNECTED);
        if (s_bt.connect_in_progress) {
            ESP_LOGI(TAG, "switch connecting");
            serial_send_event("switchConnecting", s_bt.connected, s_bt.paired);
        }
        if (s_bt.connected) {
            ESP_LOGI(TAG, "switch connected");
            set_discoverable(false);
            send_current_state();
            serial_send_event("switchConnected", s_bt.connected, s_bt.paired);
        }
        break;
    case ESP_HIDD_CLOSE_EVT:
        s_bt.connected = false;
        s_bt.paired = false;
        s_bt.connect_in_progress = false;
        ESP_LOGI(TAG, "switch disconnected");
        set_discoverable(true);
        serial_send_event("switchDisconnected", s_bt.connected, s_bt.paired);
        break;
    case ESP_HIDD_SET_PROTOCOL_EVT:
        s_bt.protocol_mode = param->set_protocol.protocol_mode;
        break;
    case ESP_HIDD_INTR_DATA_EVT: {
        bool was_paired = s_bt.paired;
        s_protocol.handle_interrupt_data(param->intr_data.report_id, param->intr_data.len, param->intr_data.data);
        s_bt.paired = s_protocol.paired();
        if (!was_paired && s_bt.paired) {
            serial_send_event("paired", s_bt.connected, s_bt.paired);
        }
        break;
    }
    default:
        break;
    }
}

static void start_bluetooth()
{
    esp_err_t err = ESP_OK;
    if (BTDM_CONTROLLER_MODE_EFF == ESP_BT_MODE_CLASSIC_BT) {
        err = esp_bt_controller_mem_release(ESP_BT_MODE_BLE);
        if (err != ESP_OK) {
            ESP_LOGW(TAG, "BLE memory release skipped: %s", esp_err_to_name(err));
        }
    }

    esp_bt_controller_config_t bt_config = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
    err = esp_bt_controller_init(&bt_config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_controller_init failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bt_controller_enable(BTDM_CONTROLLER_MODE_EFF);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_controller_enable failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bluedroid_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bluedroid_init failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bluedroid_enable();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bluedroid_enable failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bt_gap_set_device_name(BT_DEVICE_NAME);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_gap_set_device_name failed: %s", esp_err_to_name(err));
        return;
    }

    esp_bt_cod_t cod = {};
    cod.service = 0x01;
    cod.major = ESP_BT_COD_MAJOR_DEV_PERIPHERAL;
    cod.minor = ESP_BT_COD_MINOR_PERIPHERAL_GAMEPAD;
    err = esp_bt_gap_set_cod(cod, ESP_BT_SET_COD_ALL);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_gap_set_cod failed: %s", esp_err_to_name(err));
        return;
    }

    esp_bt_pin_code_t pin_code = {'1', '2', '3', '4'};
    err = esp_bt_gap_register_callback(bt_gap_callback);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_gap_register_callback failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bt_gap_set_pin(ESP_BT_PIN_TYPE_FIXED, 4, pin_code);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_gap_set_pin failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bt_hid_device_register_callback(bt_hidd_callback);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_hid_device_register_callback failed: %s", esp_err_to_name(err));
        return;
    }
    err = esp_bt_hid_device_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_bt_hid_device_init failed: %s", esp_err_to_name(err));
    }
}

extern "C" void app_main(void)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_LOGW(TAG, "nvs init failed: %s, erasing nvs partition", esp_err_to_name(err));
        err = nvs_flash_erase();
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "nvs erase failed: %s", esp_err_to_name(err));
            return;
        }
        err = nvs_flash_init();
    }
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "nvs init failed: %s", esp_err_to_name(err));
        return;
    }

    s_state_queue = xQueueCreate(STATE_QUEUE_DEPTH, sizeof(controller_state_command_t));
    configASSERT(s_state_queue != NULL);
    xTaskCreate(controller_task, "controller_task", 4096, NULL, 5, NULL);
    xTaskCreate(serial_command_task, "serial_command_task", 4096, NULL, 4, NULL);
    xTaskCreate(hid_connect_task, "hid_connect_task", 3072, NULL, 4, &s_hid_connect_task);

    start_bluetooth();
}
