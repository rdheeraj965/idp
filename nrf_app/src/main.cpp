#include <zephyr/kernel.h>
#include <zephyr/device.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/i2c.h>
#include <zephyr/drivers/adc.h> // NEW: For Battery Reading
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/bluetooth/gatt.h>
#include <stdio.h>
#include <math.h> 
#include <zephyr/usb/usb_device.h>
#include <zephyr/init.h> 

#include "edge-impulse-sdk/classifier/ei_run_classifier.h"

// --- RGB LED DEVICE TREE MAPPINGS ---
static const struct gpio_dt_spec led_red = GPIO_DT_SPEC_GET(DT_ALIAS(led0), gpios);
static const struct gpio_dt_spec led_green = GPIO_DT_SPEC_GET(DT_ALIAS(led1), gpios);
static const struct gpio_dt_spec led_blue = GPIO_DT_SPEC_GET(DT_ALIAS(led2), gpios);

// --- BATTERY ADC DEVICE TREE MAPPING ---
#if DT_NODE_HAS_STATUS(DT_PATH(vbatt), okay)
static const struct adc_dt_spec batt_adc = ADC_DT_SPEC_GET(DT_PATH(vbatt));
#endif

// Custom Posture Service (181A)
static struct bt_uuid_16 posture_svc_uuid = BT_UUID_INIT_16(0x181A);
static struct bt_uuid_16 state_char_uuid  = BT_UUID_INIT_16(0x2A56);
static uint8_t ble_payload[3] = {0, 0, 0};

// Standard Battery Service (180F)
static struct bt_uuid_16 bas_svc_uuid = BT_UUID_INIT_16(0x180F);
static struct bt_uuid_16 bat_char_uuid = BT_UUID_INIT_16(0x2A19);
static uint8_t battery_level = 100;

#define CTRL1_XL 0x10
#define OUTX_L_XL 0x28
#define IMU_NODE DT_NODELABEL(lsm6ds3tr_c)
static const struct i2c_dt_spec imu_i2c = I2C_DT_SPEC_GET(IMU_NODE);

// Global state for BLE connection
bool ble_connected = false;

void set_led_color(bool r, bool g, bool b) {
    // XIAO LEDs are active low: 0 = ON, 1 = OFF
    gpio_pin_set_dt(&led_red, r ? 0 : 1);
    gpio_pin_set_dt(&led_green, g ? 0 : 1);
    gpio_pin_set_dt(&led_blue, b ? 0 : 1);
}

// --- NEW: Background Timer for Blinking White LED ---
static bool blink_state = false;
void led_timer_handler(struct k_timer *dummy) {
    if (!ble_connected) {
        blink_state = !blink_state;
        set_led_color(blink_state, blink_state, blink_state); // Blink White
    }
}
K_TIMER_DEFINE(led_timer, led_timer_handler, NULL);

// Posture & Battery Callbacks
static ssize_t read_state(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf, uint16_t len, uint16_t offset) {
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &ble_payload, sizeof(ble_payload));
}
static ssize_t read_battery(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf, uint16_t len, uint16_t offset) {
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &battery_level, sizeof(battery_level));
}

// --- NEW: BLE Connection Status Callbacks ---
static void connected(struct bt_conn *conn, uint8_t err) {
    if (err) return;
    ble_connected = true;
    set_led_color(false, false, true); // Solid Blue immediately upon connection
}
static void disconnected(struct bt_conn *conn, uint8_t reason) {
    ble_connected = false;
}
BT_CONN_CB_DEFINE(conn_callbacks) = {
    .connected = connected,
    .disconnected = disconnected,
};

BT_GATT_SERVICE_DEFINE(posture_svc,
    BT_GATT_PRIMARY_SERVICE(&posture_svc_uuid), 
    BT_GATT_CHARACTERISTIC(&state_char_uuid.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_READ, read_state, NULL, &ble_payload),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE) 
);

BT_GATT_SERVICE_DEFINE(bas_svc,
    BT_GATT_PRIMARY_SERVICE(&bas_svc_uuid),
    BT_GATT_CHARACTERISTIC(&bat_char_uuid.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_READ, read_battery, NULL, &battery_level),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE)
);

static const struct bt_data ad[] = {
    BT_DATA_BYTES(BT_DATA_FLAGS, (BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR)),
    BT_DATA_BYTES(BT_DATA_UUID16_ALL, 0x1a, 0x18, 0x0f, 0x18), 
};
static const struct bt_data sd[] = {
    BT_DATA(BT_DATA_NAME_COMPLETE, CONFIG_BT_DEVICE_NAME, sizeof(CONFIG_BT_DEVICE_NAME) - 1),
};

static int enable_imu_power(void) {
    const struct device *pwr_port = DEVICE_DT_GET(DT_NODELABEL(gpio1));
    if (device_is_ready(pwr_port)) {
        gpio_pin_configure(pwr_port, 8, GPIO_OUTPUT_ACTIVE);
        gpio_pin_set(pwr_port, 8, 1);
        k_busy_wait(100000); 
    }
    return 0;
}
SYS_INIT(enable_imu_power, POST_KERNEL, 10);


int main(void) {
    k_msleep(3000); 
    printk("\n--- Booting Zephyr Edge AI Node ---\n");

    // Initialize LEDs
    if (device_is_ready(led_red.port)) gpio_pin_configure_dt(&led_red, GPIO_OUTPUT_INACTIVE);
    if (device_is_ready(led_green.port)) gpio_pin_configure_dt(&led_green, GPIO_OUTPUT_INACTIVE);
    if (device_is_ready(led_blue.port)) gpio_pin_configure_dt(&led_blue, GPIO_OUTPUT_INACTIVE);

    // Start background white blinking timer (every 500ms)
    k_timer_start(&led_timer, K_MSEC(500), K_MSEC(500));

    // Initialize Battery ADC
    #if DT_NODE_HAS_STATUS(DT_PATH(vbatt), okay)
    if (device_is_ready(batt_adc.dev)) {
        adc_channel_setup_dt(&batt_adc);
    }
    #endif

    if (!i2c_is_ready_dt(&imu_i2c)) {
        printk("FATAL: I2C bus not ready!\n");
        set_led_color(true, false, false); 
        while(1) k_msleep(1000);
    }

    uint8_t init_data[2] = {CTRL1_XL, 0x40};
    if (i2c_write_dt(&imu_i2c, init_data, 2) != 0) {
        printk("FATAL: IMU not responding!\n");
        set_led_color(true, false, false); 
        while(1) k_msleep(1000);
    }

    int err = bt_enable(NULL);
    err = bt_le_adv_start(BT_LE_ADV_PARAM(BT_LE_ADV_OPT_CONN, BT_GAP_ADV_FAST_INT_MIN_2, BT_GAP_ADV_FAST_INT_MAX_2, NULL),
                          ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));
    
    printk("BLE Active. Broadcasting as %s\n", CONFIG_BT_DEVICE_NAME);

    float features[EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE];
    int half_buffer = EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE / 2;

    for (int i = 0; i < half_buffer; i += 3) {
        uint8_t reg = OUTX_L_XL;
        uint8_t data[6];
        if (i2c_write_read_dt(&imu_i2c, &reg, 1, data, 6) == 0) {
            features[i]   = ((int16_t)((data[1] << 8) | data[0]) * 0.061f) / 1000.0f;
            features[i+1] = ((int16_t)((data[3] << 8) | data[2]) * 0.061f) / 1000.0f;
            features[i+2] = ((int16_t)((data[5] << 8) | data[4]) * 0.061f) / 1000.0f;
        }
        k_msleep(20); 
    }

    while (1) {
        float sum_x = 0, sum_y = 0, sum_z = 0;
        int count = 0;

        for (int i = 0; i < half_buffer; i++) features[i] = features[i + half_buffer];

        for (int i = half_buffer; i < EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE; i += 3) {
            uint8_t reg = OUTX_L_XL;
            uint8_t data[6];
            if (i2c_write_read_dt(&imu_i2c, &reg, 1, data, 6) == 0) {
                features[i]   = ((int16_t)((data[1] << 8) | data[0]) * 0.061f) / 1000.0f;
                features[i+1] = ((int16_t)((data[3] << 8) | data[2]) * 0.061f) / 1000.0f;
                features[i+2] = ((int16_t)((data[5] << 8) | data[4]) * 0.061f) / 1000.0f;
                
                sum_x += features[i]; sum_y += features[i+1]; sum_z += features[i+2];
                count++;
            }
            k_msleep(20); 
        }

        float avg_x = sum_x / count; float avg_y = sum_y / count; float avg_z = sum_z / count;
        int8_t pitch = (int8_t)(atan2(avg_x, sqrt(avg_y*avg_y + avg_z*avg_z)) * 180.0 / M_PI);
        int8_t roll  = (int8_t)(atan2(avg_y, sqrt(avg_x*avg_x + avg_z*avg_z)) * 180.0 / M_PI);

        signal_t signal;
        numpy::signal_from_buffer(features, EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE, &signal);
        ei_impulse_result_t result = { 0 };
        run_classifier(&signal, &result, false);

        int winning_index = 0;
        float highest_value = 0.0;
        for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
            if (result.classification[i].value > highest_value) {
                highest_value = result.classification[i].value;
                winning_index = i;
            }
        }

        // --- NEW: Dynamic LED Feedback ---
        if (ble_connected) {
            if (strcmp(result.classification[winning_index].label, "Slouching") == 0) {
                set_led_color(true, false, false); // RED: Bad Posture
            } 
            else if (strcmp(result.classification[winning_index].label, "Sitting") == 0) {
                set_led_color(false, true, false); // GREEN: Optimal Posture
            }
            else {
                set_led_color(false, false, true); // BLUE: Standing / Base Connected State
            }
        }

        ble_payload[0] = (uint8_t)winning_index;
        ble_payload[1] = (uint8_t)pitch; 
        ble_payload[2] = (uint8_t)roll;

        // --- NEW: Read Real Battery Voltage ---
        #if DT_NODE_HAS_STATUS(DT_PATH(vbatt), okay)
        uint16_t adc_buf;
        struct adc_sequence seq = {
            .buffer = &adc_buf,
            .buffer_size = sizeof(adc_buf),
        };
        adc_sequence_init_dt(&batt_adc, &seq);
        if (adc_read_dt(&batt_adc, &seq) == 0) {
            int32_t val_mv = adc_buf;
            adc_raw_to_millivolts_dt(&batt_adc, &val_mv);
            
            // The XIAO BLE has a 1M and 510K voltage divider.
            // Actual Battery Voltage = Measured Pin Voltage * (1510 / 510)
            int32_t vbat_mv = val_mv * 1510 / 510;
            
            // Map typical LiPo range (3.3V empty, 4.2V full) to 0-100%
            int percentage = (vbat_mv - 3300) / 9; 
            if (percentage > 100) percentage = 100;
            if (percentage < 0) percentage = 0;
            
            battery_level = (uint8_t)percentage;
        }
        #endif

        printk("AI: %s | Pitch: %d° | Roll: %d° | Battery: %d%%\n", result.classification[winning_index].label, pitch, roll, battery_level);
        bt_gatt_notify(NULL, &posture_svc.attrs[2], &ble_payload, sizeof(ble_payload));
        bt_gatt_notify(NULL, &bas_svc.attrs[2], &battery_level, sizeof(battery_level));
    }
    return 0;
}