#include <zephyr/kernel.h>
#include <zephyr/device.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/i2c.h>
#include <zephyr/bluetooth/bluetooth.h>
#include <zephyr/bluetooth/uuid.h>
#include <zephyr/bluetooth/gatt.h>
#include <stdio.h>
#include <zephyr/usb/usb_device.h>
#include <zephyr/init.h> 

// Edge Impulse SDK
#include "edge-impulse-sdk/classifier/ei_run_classifier.h"

// Custom BLE Service (181A) and Characteristic (2A56)
static struct bt_uuid_16 posture_svc_uuid = BT_UUID_INIT_16(0x181A);
static struct bt_uuid_16 state_char_uuid  = BT_UUID_INIT_16(0x2A56);
static uint8_t ai_state_val = 0;

// IMU Settings
#define CTRL1_XL 0x10
#define OUTX_L_XL 0x28

// GRAB THE EXACT HARDWARE SPECS DIRECTLY FROM DEVICETREE
#define IMU_NODE DT_NODELABEL(lsm6ds3tr_c)
static const struct i2c_dt_spec imu_i2c = I2C_DT_SPEC_GET(IMU_NODE);

// BLE Read Callback
static ssize_t read_state(struct bt_conn *conn, const struct bt_gatt_attr *attr,
                          void *buf, uint16_t len, uint16_t offset) {
    return bt_gatt_attr_read(conn, attr, buf, len, offset, &ai_state_val, sizeof(ai_state_val));
}

static void posture_ccc_cfg_changed(const struct bt_gatt_attr *attr, uint16_t value) {
    printk("BLE Notifications %s\n", (value == BT_GATT_CCC_NOTIFY) ? "enabled" : "disabled");
}

BT_GATT_SERVICE_DEFINE(posture_svc,
    BT_GATT_PRIMARY_SERVICE(&posture_svc_uuid), 
    BT_GATT_CHARACTERISTIC(&state_char_uuid.uuid, 
                           BT_GATT_CHRC_READ | BT_GATT_CHRC_NOTIFY,
                           BT_GATT_PERM_READ,
                           read_state, NULL, &ai_state_val),
    BT_GATT_CCC(posture_ccc_cfg_changed, BT_GATT_PERM_READ | BT_GATT_PERM_WRITE) 
);

static const struct bt_data ad[] = {
    BT_DATA_BYTES(BT_DATA_FLAGS, (BT_LE_AD_GENERAL | BT_LE_AD_NO_BREDR)),
    BT_DATA_BYTES(BT_DATA_UUID16_ALL, 0x1a, 0x18),
};

static const struct bt_data sd[] = {
    BT_DATA(BT_DATA_NAME_COMPLETE, CONFIG_BT_DEVICE_NAME, sizeof(CONFIG_BT_DEVICE_NAME) - 1),
};

// --- SYSTEM INIT HOOK (Powers IMU before anything else boots) ---
static int enable_imu_power(void) {
    const struct device *pwr_port = DEVICE_DT_GET(DT_NODELABEL(gpio1));
    if (device_is_ready(pwr_port)) {
        gpio_pin_configure(pwr_port, 8, GPIO_OUTPUT_ACTIVE);
        gpio_pin_set(pwr_port, 8, 1);
        k_busy_wait(100000); // Wait 100ms for silicon to boot
    }
    return 0;
}
SYS_INIT(enable_imu_power, POST_KERNEL, 10);

int main(void) {
    k_msleep(3000); // Give PC time to connect USB Terminal

    int err;
    printk("\n========================================\n");
    printk("--- Booting Zephyr Edge AI Node ---\n");
    printk("========================================\n");

    // 1. Check if the Devicetree I2C Bus is alive
    if (!i2c_is_ready_dt(&imu_i2c)) {
        printk("FATAL: I2C bus %s not ready!\n", imu_i2c.bus->name);
        while(1) k_msleep(1000);
    }

    // 2. Wake up the IMU
    uint8_t init_data[2] = {CTRL1_XL, 0x40};
    if (i2c_write_dt(&imu_i2c, init_data, 2) != 0) {
        printk("FATAL: IMU not responding at %s, address 0x%02X!\n", imu_i2c.bus->name, imu_i2c.addr);
        
        // --- HARDWARE DIAGNOSTIC SCANNER ---
        printk("--- RUNNING I2C DIAGNOSTIC SCAN ---\n");
        int devices_found = 0;
        for (uint8_t i = 8; i < 120; i++) {
            uint8_t dummy;
            if (i2c_read(imu_i2c.bus, &dummy, 1, i) == 0) {
                printk(">> SUCCESS: FOUND HARDWARE DEVICE AT ADDRESS: 0x%02X\n", i);
                devices_found++;
            }
        }
        if (devices_found == 0) {
            printk(">> ERROR: BUS IS COMPLETELY DEAD. (Power issue or damaged board)\n");
        }
        while(1) k_msleep(1000);
    }
    printk("IMU Initialized successfully via Devicetree I2C.\n");

    // 3. Initialize Bluetooth
    err = bt_enable(NULL);
    if (err) {
        printk("FATAL: Bluetooth init failed (err %d)\n", err);
        while(1) k_msleep(1000);
    }
    
    err = bt_le_adv_start(BT_LE_ADV_PARAM(BT_LE_ADV_OPT_CONN,
                                          BT_GAP_ADV_FAST_INT_MIN_2,
                                          BT_GAP_ADV_FAST_INT_MAX_2,
                                          NULL),
                          ad, ARRAY_SIZE(ad), sd, ARRAY_SIZE(sd));
    if (err) {
        printk("FATAL: Advertising failed to start (err %d)\n", err);
        while(1) k_msleep(1000);
    }
    printk("BLE Peripheral Active. Broadcasting as %s\n", CONFIG_BT_DEVICE_NAME);

    float features[EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE];
    int half_buffer = EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE / 2;

    // --- PRE-FILL THE FIRST HALF OF THE BUFFER ---
    printk("Pre-filling AI Buffer...\n");
    for (int i = 0; i < half_buffer; i += 3) {
        uint8_t reg = OUTX_L_XL;
        uint8_t data[6];
        if (i2c_write_read_dt(&imu_i2c, &reg, 1, data, 6) == 0) {
            int16_t x_raw = (int16_t)((data[1] << 8) | data[0]);
            int16_t y_raw = (int16_t)((data[3] << 8) | data[2]);
            int16_t z_raw = (int16_t)((data[5] << 8) | data[4]);
            features[i + 0] = (x_raw * 0.061f) / 1000.0f;
            features[i + 1] = (y_raw * 0.061f) / 1000.0f;
            features[i + 2] = (z_raw * 0.061f) / 1000.0f;
        } else {
            features[i + 0] = 0; features[i + 1] = 0; features[i + 2] = 0;
        }
        k_msleep(20); 
    }

    // 4. Main AI Loop (1-Second Sliding Window)
    printk("Starting Edge AI Classification Loop...\n");
    while (1) {
        
        // SHIFT BUFFER: Move the newest 1-second of data to the "old" half of the buffer
        for (int i = 0; i < half_buffer; i++) {
            features[i] = features[i + half_buffer];
        }

        // FILL BUFFER: Collect 1-second of brand new data
        for (int i = half_buffer; i < EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE; i += 3) {
            uint8_t reg = OUTX_L_XL;
            uint8_t data[6];

            if (i2c_write_read_dt(&imu_i2c, &reg, 1, data, 6) == 0) {
                int16_t x_raw = (int16_t)((data[1] << 8) | data[0]);
                int16_t y_raw = (int16_t)((data[3] << 8) | data[2]);
                int16_t z_raw = (int16_t)((data[5] << 8) | data[4]);

                features[i + 0] = (x_raw * 0.061f) / 1000.0f;
                features[i + 1] = (y_raw * 0.061f) / 1000.0f;
                features[i + 2] = (z_raw * 0.061f) / 1000.0f;
            } else {
                features[i + 0] = 0; features[i + 1] = 0; features[i + 2] = 0;
            }
            k_msleep(20); 
        }

        // Run the Neural Network
        signal_t signal;
        int err_ei = numpy::signal_from_buffer(features, EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE, &signal);
        if (err_ei != 0) continue;

        ei_impulse_result_t result = { 0 };
        err_ei = run_classifier(&signal, &result, false);
        if (err_ei != EI_IMPULSE_OK) continue;

        int winning_index = 0;
        float highest_value = 0.0;
        for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
            if (result.classification[i].value > highest_value) {
                highest_value = result.classification[i].value;
                winning_index = i;
            }
        }

        printk("AI Prediction: %s (%.1f%%)\n", result.classification[winning_index].label, highest_value * 100);

        // Notify Web App 
        ai_state_val = (uint8_t)winning_index;
        bt_gatt_notify(NULL, &posture_svc.attrs[2], &ai_state_val, sizeof(ai_state_val));
    }
    return 0;
}