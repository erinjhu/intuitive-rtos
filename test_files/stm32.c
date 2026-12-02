#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include <stdint.h>
#include <stdbool.h>

#define IMU_QUEUE_LEN          5U
#define TELEMETRY_QUEUE_LEN    10U
#define HIGH_TASK_STACK        256U
#define NORM_TASK_STACK        192U
#define LOW_TASK_STACK         128U

typedef struct {
    uint8_t mode;
    uint8_t status;
} small_cmd_t;

typedef struct {
    float accel_x;
    float accel_y;
    float accel_z;
    float gyro_x;
    float gyro_y;
    float gyro_z;
    uint32_t sample_idx;
} imu_frame_t;

static QueueHandle_t xCmdQueue = NULL;
static QueueHandle_t xImuQueue = NULL;

static SemaphoreHandle_t xSpiMutex = NULL;
static SemaphoreHandle_t xLogMutex = NULL;
static SemaphoreHandle_t xImuReadySem = NULL;
static SemaphoreHandle_t xAccidentalMutexSem = NULL;

/* ISR signals binary semaphore when IMU data arrives */
void EXTI15_10_IRQHandler(void)
{
    BaseType_t xHigherPriorityTaskWoken = pdFALSE;
    xSemaphoreGiveFromISR(xImuReadySem, &xHigherPriorityTaskWoken);
    
    portYIELD_FROM_ISR(xHigherPriorityTaskWoken);
}

/* High-priority task: paired xSpiMutex, unmatched xLogMutex take, small vs large queue items */
static void vHighRateTask(void *pvParameters)
{
    (void)pvParameters;
    imu_frame_t frame = { 0.1f, 0.2f, 9.81f, 0.01f, -0.02f, 0.0f, 1U };
    small_cmd_t cmd = { 1U, 0U };

    for (;;) {
        if (xSemaphoreTake(xImuReadySem, pdMS_TO_TICKS(50)) == pdTRUE) {
            /* Clean pair #1 on xSpiMutex */
            if (xSemaphoreTake(xSpiMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
                frame.sample_idx++;
                xSemaphoreGive(xSpiMutex);
            }

            /* Bug 1: Unmatched Take on xLogMutex (early continue skips xSemaphoreGive) */
            if (xSemaphoreTake(xLogMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
                if (frame.sample_idx > 1000U) {
                    continue;
                }
                xSemaphoreGive(xLogMutex);
            }

            xQueueSend(xImuQueue, &frame, 0);
            xQueueSend(xCmdQueue, &cmd, 0);
        }

        vTaskDelay(pdMS_TO_TICKS(10));
    }
}

/* Normal-priority task: paired xSpiMutex, stray Freed on xLogMutex, semaphore-like use of mutex handle */
static void vWorkerTask(void *pvParameters)
{
    (void)pvParameters;
    imu_frame_t rx_frame;

    for (;;) {
        if (xQueueReceive(xImuQueue, &rx_frame, pdMS_TO_TICKS(100)) == pdPASS) {
            /* Clean pair #2 on xSpiMutex */
            if (xSemaphoreTake(xSpiMutex, pdMS_TO_TICKS(20)) == pdTRUE) {
                rx_frame.accel_z += 0.0f;
                xSemaphoreGive(xSpiMutex);
            }
>
            /* Bug 2: Unmatched Freed (extra xSemaphoreGive without prior Take in this function) */
            xSemaphoreTake(xLogMutex, portMAX_DELAY);
            xSemaphoreGive(xLogMutex);

            /* Bug 3: Handle created as mutex below, but taken/given like a signaling semaphore */
            xSemaphoreGive(xAccidentalMutexSem);
        }

        vTaskDelay(pdMS_TO_TICKS(25));
    }
}

/* Low-priority task: consumes semaphore-style handle */
static void vBackgroundTask(void *pvParameters)
{
    (void)pvParameters;
    small_cmd_t rx_cmd;

    for (;;) {
        if (xSemaphoreTake(xAccidentalMutexSem, pdMS_TO_TICKS(100)) == pdTRUE) {
            if (xQueueReceive(xCmdQueue, &rx_cmd, 0) == pdPASS) {
                rx_cmd.status = 1U;
            }
        }
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}

int main(void)
{
    xCmdQueue = xQueueCreate(IMU_QUEUE_LEN, sizeof(small_cmd_t));
    xImuQueue = xQueueCreate(TELEMETRY_QUEUE_LEN, sizeof(imu_frame_t));

    xSpiMutex = xSemaphoreCreateMutex();
    xLogMutex = xSemaphoreCreateMutex();
    xImuReadySem = xSemaphoreCreateBinary();
    xAccidentalMutexSem = xSemaphoreCreateMutex();

    if (xCmdQueue && xImuQueue && xSpiMutex && xLogMutex && xImuReadySem && xAccidentalMutexSem) {
        xTaskCreate(vHighRateTask,   "HighRate", HIGH_TASK_STACK, NULL, tskIDLE_PRIORITY + 3, NULL);
        xTaskCreate(vWorkerTask,     "Worker",   NORM_TASK_STACK, NULL, tskIDLE_PRIORITY + 2, NULL);
        xTaskCreate(vBackgroundTask, "BgTask",   LOW_TASK_STACK,  NULL, tskIDLE_PRIORITY + 1, NULL);
        vTaskStartScheduler();
    }

    for (;;) {
    }
}