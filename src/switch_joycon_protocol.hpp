#pragma once

#include <stdint.h>

typedef void (*switch_report_sender_t)(uint16_t len, const uint8_t *data);

typedef struct {
    bool dpad_down;
    bool dpad_up;
    bool dpad_right;
    bool dpad_left;
    bool lsr;
    bool lsl;
    bool l;
    bool zl;
    bool minus;
    bool plus;
    bool rs;
    bool ls;
    bool home;
    bool capture;
    bool unused0;
    bool charging_grip;
    bool y;
    bool x;
    bool b;
    bool a;
    bool rsr;
    bool rsl;
    bool r;
    bool zr;
} switch_button_t;

typedef union {
    struct {
        uint16_t x : 12;
        uint16_t y : 12;
    };
    uint8_t raw[3];
} switch_stick_t;

class SwitchJoyconProtocol {
public:
    explicit SwitchJoyconProtocol(switch_report_sender_t sender);

    void set_bt_address(const uint8_t *address);
    void handle_interrupt_data(uint8_t report_id, uint16_t len, uint8_t *data);
    void send_buttons(const switch_button_t &buttons, const switch_stick_t &left_stick, const switch_stick_t &right_stick);
    bool paired() const;

    static switch_stick_t centered_stick();

private:
    void parse_subcommand(const uint8_t *packet);
    void send_packet(uint16_t len, uint8_t *data);

private:
    switch_report_sender_t m_sender;
    uint8_t m_timer;
    bool m_paired;
    uint8_t m_player_leds;
};

extern const uint8_t kSwitchProDescriptor[];
extern const uint16_t kSwitchProDescriptorLength;
