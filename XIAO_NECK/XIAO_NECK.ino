// ⚠️ CHANGE THIS to the exact name of your downloaded Edge Impulse library
#include <rdheeraj965-project-1_inferencing.h> 

#include <ArduinoBLE.h>
#include "LSM6DS3.h"
#include "Wire.h"

// ⚠️ Change to "XIAO-BACK" for your second board
#define DEVICE_NAME "XIAO-NECK" 

BLEService postureService("181A"); 
// Changed to a byte characteristic since we are sending a simple state ID (0, 1, or 2)
BLEByteCharacteristic stateCharacteristic("2A56", BLERead | BLENotify); 

LSM6DS3 myIMU(I2C_MODE, 0x6A);

// Array to hold 2 seconds of X, Y, Z data (roughly 300 floats)
float features[EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE];

void setup() {
    Serial.begin(115200);
    // Wait for IMU to boot
    if (myIMU.begin() != 0) {
        Serial.println("IMU Error");
        while (1);
    }

    if (!BLE.begin()) {
        Serial.println("BLE Error");
        while (1);
    }

    BLE.setLocalName(DEVICE_NAME);
    BLE.setAdvertisedService(postureService);
    postureService.addCharacteristic(stateCharacteristic);
    BLE.addService(postureService);
    
    BLE.advertise();
    Serial.println("AI Node Active. Waiting for web app...");
}

void loop() {
    BLEDevice central = BLE.central();
    
    if (central) {
        Serial.print("Connected to web app: ");
        Serial.println(central.address());
        
        while (central.connected()) {
            
            // 1. FILL THE BUFFER (Gather 2 seconds of data at 50Hz)
            for (int i = 0; i < EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE; i += 3) {
                features[i + 0] = myIMU.readFloatAccelX();
                features[i + 1] = myIMU.readFloatAccelY();
                features[i + 2] = myIMU.readFloatAccelZ();
                delay(20); // 50Hz sample rate = 20ms delay
            }

            // 2. RUN THE AI
            signal_t signal;
            int err = numpy::signal_from_buffer(features, EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE, &signal);
            if (err != 0) continue;

            ei_impulse_result_t result = { 0 };
            // run_classifier runs the neural network. 'false' means we don't need debug info.
            err = run_classifier(&signal, &result, false);
            if (err != EI_IMPULSE_OK) continue;

            // 3. FIND THE WINNING CLASS
            int winning_index = 0;
            float highest_value = 0.0;
            
            for (uint16_t i = 0; i < EI_CLASSIFIER_LABEL_COUNT; i++) {
                if (result.classification[i].value > highest_value) {
                    highest_value = result.classification[i].value;
                    winning_index = i;
                }
            }

            // 4. BROADCAST THE RESULT OVER BLUETOOTH
            // The Edge Impulse labels are sorted alphabetically.
            // If your labels were: "Sitting", "Slouching", "Standing"
            // Index 0 = Sitting, Index 1 = Slouching, Index 2 = Standing
            
            // Print to serial for debugging
            Serial.print("Prediction: ");
            Serial.print(result.classification[winning_index].label);
            Serial.print(" (");
            Serial.print(highest_value * 100);
            Serial.println("%)");

            // Send the winning index to the web app
            stateCharacteristic.writeValue((uint8_t)winning_index); 
        }
        Serial.println("Disconnected.");
    }
}