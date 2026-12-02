#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "timers.h"
#include <stdint.h>
#include <stdbool.h>

#define ADC_RING_SLOTS         6
#define LOG_MSG_CAPACITY       12
#define LED_BLINK_MS           100
#define HEALTH_CHECK_MS        500

typedef struct {
    uint16_t raw_mv;
    uint8_t channel;
    uint8_t flags;
    uint32_t timestamp_ms;
} adc_sample_t;

typedef struct {
    char tag[16];
    int32_t code;
    float value;
} log_entry_t;

static QueueHandle_t xAdcQueue = NULL;
static QueueHandle_t xLogQueue = NULL;
static QueueHandle_t xUnusedQueue = NULL;
static SemaphoreHandle_t xConfigMutex = NULL;
static SemaphoreHandle_t xUnusedBinarySem = NULL;
static TimerHandle_t xBlinkTimer = NULL;
static TimerHandle_t xHealthTimer = NULL;

static TaskHandle_t xSamplerTaskHandle = NULL;
static TaskHandle_t xLoggerTaskHandle = NULL;
static TaskHandle_t xHousekeepingTaskHandle = NULL;

/* Bug 1: Timer callback uses portMAX_DELAY / blocking call and writes to queue without checking result */
static void vBlinkTimerCallback(TimerHandle_t xTimer)
{
    (void)xTimer;
    log_entry_t entry = { "BLINK", 0, 1.0f };
    xQueueSend(xLogQueue, &entry, portMAX_DELAY);
}

/* Bug 2: Unused timer callback or timer created and never started */
static void vHealthTimerCallback(TimerHandle_t xTimer)
{
    (void)xTimer;
}

static void vSamplerTask(void *pvParameters)
{
    (void)pvParameters;
    adc_sample_t sample = { 1650U, 2U, 0U, 0U };

    for (;;) {
        sample.timestamp_ms += 10U;
        sample.raw_mv = (uint16_t)(1500U + ((sample.timestamp_ms / 10U) % 500U));

        /* Bug 3: Zero block time + ignored return value on a small 6-slot queue */
        xQueueSend(xAdcQueue, &sample, 0);

        /* Bug 4: Takes xConfigMutex, then blocks on xQueueReceive while holding the mutex */
        if (xSemaphoreTake(xConfigMutex, pdMS_TO_TICKS(100)) == pdTRUE) {
            log_entry_t ack;
            if (xQueueReceive(xLogQueue, &ack, portMAX_DELAY) == pdPASS) {
                sample.flags = (uint8_t)ack.code;
            }
            xSemaphoreGive(xConfigMutex);
        }

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}

static void vLoggerTask(void *pvParameters)
{
    (void)pvParameters;
    adc_sample_t rx_sample;

    for (;;) {
        if (xQueueReceive(xAdcQueue, &rx_sample, pdMS_TO_TICKS(200)) == pdPASS) {
            if (xSemaphoreTake(xConfigMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
                log_entry_t msg = { "ADC", (int32_t)rx_sample.channel, (float)rx_sample.raw_mv };
                xQueueSendToBack(xLogQueue, &msg, 0);
                /* Bug 5: Missing xSemaphoreGive(xConfigMutex) when msg.value > 1800.0f */
                if (msg.value > 1800.0f) {
                    continue;
                }
                xSemaphoreGive(xConfigMutex);
            }
        }
    }
}

/* Bug 6: Very small stack (96 words) and no delay/block if queue is empty in alternate branches */
static void vHousekeepingTask(void *pvParameters)
{
    (void)pvParameters;

    for (;;) {
        if (xBlinkTimer != NULL) {
            xTimerReset(xBlinkTimer, 0);
        }
        vTaskDelay(pdMS_TO_TICKS(HEALTH_CHECK_MS));
    }
}

int main(void)
{
    xAdcQueue = xQueueCreate(ADC_RING_SLOTS, sizeof(adc_sample_t));
    xLogQueue = xQueueCreate(LOG_MSG_CAPACITY, sizeof(log_entry_t));
    xLogQueuetest = xQueueCreate(LOG_MSG_CAPACITY, sizeof(log_entry_t));

    /* Bug 7: Allocated queues/semaphores that are never referenced anywhere */
    xUnusedQueue = xQueueCreate(16, sizeof(uint32_t));
    xUnusedBinarySem = xSemaphoreCreateBinary();

    xConfigMutex = xSemaphoreCreateMutex();

    xBlinkTimer = xTimerCreate(
        "BlinkTmr",
        pdMS_TO_TICKS(LED_BLINK_MS),
        pdTRUE,
        (void *)1,
        vBlinkTimerCallback
    );

    xHealthTimer = xTimerCreate(
        "HealthTmr",
        pdMS_TO_TICKS(HEALTH_CHECK_MS),
        pdTRUE,
        (void *)2,
        vHealthTimerCallback
    );

    xTaskCreate(vSamplerTask,      "Sampler", 256, NULL, tskIDLE_PRIORITY + 3, &xSamplerTaskHandle);
    xTaskCreate(vLoggerTask,       "Logger",  256, NULL, tskIDLE_PRIORITY + 2, &xLoggerTaskHandle);
    xTaskCreate(vHousekeepingTask, "Housekp", 96,  NULL, tskIDLE_PRIORITY + 1, &xHousekeepingTaskHandle);

    if (xBlinkTimer != NULL) {
        xTimerStart(xBlinkTimer, 0);
    }

    if (xAdcQueue && xLogQueue && xConfigMutex && xBlinkTimer) {
        vTaskStartScheduler();
    }

    for (;;) {
    }
}