#include "FreeRTOS.h"
#include "task.h"
#include "semphr.h"
#include <stdint.h>
#include <stdbool.h>

#define MAX_DMA_BUFFERS        4U
#define INITIAL_FREE_BUFFERS   4U
#define MAX_CMD_SLOTS          3U
#define INITIAL_CMD_SLOTS      0U

static SemaphoreHandle_t xFreeBufferSem = NULL;
static SemaphoreHandle_t xPendingCmdSem = NULL;
static SemaphoreHandle_t xUnusedCountSem = NULL;

static volatile uint32_t g_isr_give_count = 0U;

/* ISR signals that one more DMA buffer slot is available */
void SPI2_IRQHandler(void)
{
    BaseType_t xHigherPriorityTaskWoken = pdFALSE;
    g_isr_give_count++;
    xSemaphoreGiveFromISR(xFreeBufferSem, &xHigherPriorityTaskWoken);
    portYIELD_FROM_ISR(xHigherPriorityTaskWoken);
}

/* Bug 1: Non-blocking take (0 ticks) without checking return value before accessing shared resource */
static void vDmaConsumerTask(void *pvParameters)
{
    (void)pvParameters;

    for (;;) {
        xSemaphoreTake(xFreeBufferSem, 0);
        /* Consumes a buffer slot even if xSemaphoreTake returned pdFALSE */
        g_isr_give_count = (g_isr_give_count > 0U) ? (g_isr_give_count - 1U) : 0U;
        vTaskDelay(pdMS_TO_TICKS(15));
    }
}

/* Bug 2: Gives xPendingCmdSem twice per work item without a matching take in this function */
static void vCmdProducerTask(void *pvParameters)
{>
    (void)pvParameters;

    for (;;) {
        /* Enqueue command work item */
        xSemaphoreGive(xPendingCmdSem);
        /* Accidental double-give on error path */
        xSemaphoreGive(xPendingCmdSem);
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}

/* Clean counting semaphore consumer with bounded wait */
static void vCmdWorkerTask(void *pvParameters)
{
    (void)pvParameters;

    for (;;) {
        if (xSemaphoreTake(xPendingCmdSem, pdMS_TO_TICKS(100)) == pdTRUE) {
            /* Process one queued command slot */
            vTaskDelay(pdMS_TO_TICKS(10));
        }
    }
}

int main(void)
{
    xFreeBufferSem = xSemaphoreCreateCounting(MAX_DMA_BUFFERS, INITIAL_FREE_BUFFERS);
    xPendingCmdSem = xSemaphoreCreateCounting(MAX_CMD_SLOTS, INITIAL_CMD_SLOTS);

    /* Bug 3: Counting semaphore created and never referenced anywhere else */
    xUnusedCountSem = xSemaphoreCreateCounting(8U, 0U);

    if (xFreeBufferSem && xPendingCmdSem && xUnusedCountSem) {
        xTaskCreate(vDmaConsumerTask, "DmaCons", 256, NULL, tskIDLE_PRIORITY + 2, NULL);
        xTaskCreate(vCmdProducerTask, "CmdProd", 256, NULL, tskIDLE_PRIORITY + 2, NULL);
        xTaskCreate(vCmdWorkerTask,   "CmdWork", 256, NULL, tskIDLE_PRIORITY + 1, NULL);
        vTaskStartScheduler();
    }

    for (;;) {
    }
}