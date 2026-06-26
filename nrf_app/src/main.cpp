#include <zephyr/kernel.h>
#include <zephyr/device.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/i2c.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/bluetooth/gatt.h>
#include <stdio.h>
#include <math.h> 
#include <zephyr/usb/usb_device.h>
#include <zephyr/init.h> 

#include "edge-impulse-sdk/classifier/ei_run_classifier.h"

// Custom Posture Service (181A)
static struct bt_uuid_16 posture_svc_uuid = BT_UUID_INIT_16(0x181A);
static struct bt_uuid_16 state_char_uuid  = BT_UUID_INIT_16(0x2A56);
static uint8_t ble_payload[3] = {0, 0, 0};

// NEW: Standard Battery Service (180F)
static struct bt_uuid_16 bas_svc_uuid = BT_UUID_INIT_16(0x180F);
static struct bt_uuid_16 bat_char_uuid = BT_UUID_INIT_16(0x2A19);
static uint8_t battery_level = 100;

#define CTRL1_XL 0x10
#define OUTX_L_XL 0x28
#define IMU_NODE DT_NODELABEL(lsm6ds3tr_c)
static const struct i2c_dt_spec imu_i2c = I2C_DT_SPEC_GET(IMU_NODE);

// Posture Callback
static ssize_t read_state(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf, uint16_t len, uint16_t offset) {
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &ble_payload, sizeof(ble_payload));
}

// Battery Callback
static ssize_t read_battery(struct bt_conn *conn, const struct bt_gatt_attr *attr, void *buf, uint16_t len, uint16_t offset) {
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &battery_level, sizeof(battery_level));
}

static void posture_ccc_cfg_changed(const struct bt_gatt_attr *attr, uint16_t value) {
    printk("Notifications %s\n", (value == BT_GATT_CCC_NOTIFY) ? "enabled" : "disabled");
}

BT_GATT_SERVICE_DEFINE(posture_svc,
    BT_GATT_PRIMARY_SERVICE(&posture_svc_uuid), 
    BT_GATT_CHARACTERISTIC(&state_char_uuid.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_READ, read_state, NULL, &ble_payload),
    BT_GATT_CCC(posture_ccc_cfg_changed, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE) 
);

// Register the Battery Service alongside the Posture Service
BT_GATT_SERVICE_DEFINE(bas_svc,
    BT_GATT_PRIMARY_SERVICE(&bas_svc_uuid),
    BT_GATT_CHARACTERISTIC(&bat_char_uuid.uuid, BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY, BT_GATT_PERM_READ, read_battery, NULL, &battery_level),
    BT_GATT_CCC(NULL, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE)
);

static const struct bt_data ad[] = {
    BT_DATA_BYTES(BT_DATA_FLAGS, (BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR)),
    BT_DATA_BYTES(BT_DATA_UUID16_ALL, 0x1a, 0x18, 0x0f, 0x18), // Advertising both 181A and 180F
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
    int err;
    printk("\n--- Booting Zephyr Edge AI Node ---\n");

    if (!i2c_is_ready_dt(&imu_i2c)) {
        printk("FATAL: I2C bus not ready!\n");
        while(1) k_msleep(1000);
    }

    uint8_t init_data[2] = {CTRL1_XL, 0x40};
    if (i2c_write_dt(&imu_i2c, init_data, 2) != 0) {
        printk("FATAL: IMU not responding!\n");
        while(1) k_msleep(1000);
    }

    err = bt_enable(NULL);
    err = bt_le_adv_start(BT_LE_ADV_PARAM(BT_LE_ADV_OPT_CONN, BT_GAP_ADV_FAST_INT_MIN_2, BT_GAP_ADV_FAST_INT_MAX_2, NULL),
                          ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));
    
    printk("BLE Active. Broadcasting as %s\n", CONFIG_BT_DEVICE_NAME);

    float features[EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE];
    int half_buffer = EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE / 2;
    int loop_counter = 0;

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

        ble_payload[0] = (uint8_t)winning_index;
        ble_payload[1] = (uint8_t)pitch; 
        ble_payload[2] = (uint8_t)roll;

        printk("AI: %s | Pitch: %d° | Roll: %d° | Battery: %d%%\n", result.classification[winning_index].label, pitch, roll, battery_level);
        bt_gatt_notify(NULL, &posture_svc.attrs[2], &ble_payload, sizeof(ble_payload));

        // Fake battery drain for the presentation (drops 1% roughly every 60 seconds)
        loop_counter++;
        if (loop_counter % 60 == 0 && battery_level > 1) {
            battery_level--;
            bt_gatt_notify(NULL, &bas_svc.attrs[2], &battery_level, sizeof(battery_level));
        }
    }
    return 0;
}