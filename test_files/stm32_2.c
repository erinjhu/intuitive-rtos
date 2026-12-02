#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "timers.h"
#include "cmsis_os2.h"
#include <stdint.h>
#include <stdbool.h>

#define TELEM_QUEUE_DEPTH      8U
#define CMD_QUEUE_DEPTH        4U
#define TX_POOL_MAX            3U
#define TX_POOL_INIT           3U

typedef enum {
    SYS_MODE_IDLE = 0U,
    SYS_MODE_ACTIVE = 1U,
    SYS_MODE_FAULT = 2U
} sys_mode_t;

typedef struct {
    float    bus_voltage_v;
    float    current_a;
    uint16_t temp_decideg_c;
    uint8_t  fault_flags;
} power_sample_t;

typedef struct {
    uint8_t  cmd_id;
    int32_t  param;
} host_cmd_t;

osMessageQueueId_t xPowerQueueHandle = NULL;
const osMessageQueueAttr_t xPowerQueue_attributes = {
    .name = "xPowerQueue"
};

osMessageQueueId_t xCmdQueueHandle = NULL;
const osMessageQueueAttr_t xCmdQueue_attributes = {
    .name = "xCmdQueue"
};

osMutexId_t xBusMutexHandle = NULL;
const osMutexAttr_t xBusMutex_attributes = {
    .name = "xBusMutex"
};

osSemaphoreId_t xDrdySemHandle = NULL;
const osSemaphoreAttr_t xDrdySem_attributes = {
    .name = "xDrdySem"
};

osSemaphoreId_t xTxSlotSemHandle = NULL;
const osSemaphoreAttr_t xTxSlotSem_attributes = {
    .name = "xTxSlotSem"
};

osTimerId_t xWatchdogTmrHandle = NULL;
const osTimerAttr_t xWatchdogTmr_attributes = {
    .name = "xWatchdogTmr"
};

osThreadId_t xControlTaskHandle = NULL;
const osThreadAttr_t xControlTask_attributes = {
    .name = "xControlTask",
    .stack_size = 256U * 4U,
    .priority = (osPriority_t) osPriorityHigh,
};

osThreadId_t xTelemTaskHandle = NULL;
const osThreadAttr_t xTelemTask_attributes = {
    .name = "xTelemTask",
    .stack_size = 320U * 4U,
    .priority = (osPriority_t) osPriorityNormal,
};

osThreadId_t xDiagTaskHandle = NULL;
const osThreadAttr_t xDiagTask_attributes = {
    .name = "xDiagTask",
    .stack_size = 128U * 4U,
    .priority = (osPriority_t) osPriorityLow,
};

static volatile sys_mode_t g_sys_mode = SYS_MODE_IDLE;
static volatile uint32_t g_isr_events = 0U;

void StartControlTask(void *argument);
void StartTelemTask(void *argument);
void StartDiagTask(void *argument);
void WatchdogTimerCallback(void *argument);

/* Helper that shares the bus behind xBusMutexHandle */
static bool bus_write_register(uint8_t reg, uint8_t val)
{
    if (osMutexAcquire(xBusMutexHandle, 25U) != osOK) {
        return false;
    }

    if (reg == 0xFFU) {
        /* Bug 1: Early return leaves xBusMutexHandle acquired */
        return false;
    }

    g_sys_mode = (val != 0U) ? SYS_MODE_ACTIVE : SYS_MODE_IDLE;
    osMutexRelease(xBusMutexHandle);
    return true;
}

/* ISR triggered by external sensor data-ready pin */
>
{
    g_isr_events++;
    /* Bug 2: Calling osSemaphoreRelease() inside an ISR instead of FromISR */
    osSemaphoreRelease(xDrdySemHandle);
    osSemaphoreRelease(xDrdySemHandle);
    osSemaphoreRelease(xDrdySemHandle);
    osSemaphoreRelease(xDrdySemHandle);
}

/* Periodic software timer callback */
void WatchdogTimerCallback(void *argument)
{
    (void)argument;
    host_cmd_t hb = { .cmd_id = 0x10U, .param = (int32_t)g_isr_events };
    /* Bug 3: Blocking wait (osWaitForever) inside a timer callback */
    osMessageQueuePut(xCmdQueueHandle, &hb, 0U, osWaitForever);
}

/* High-priority control loop */
void StartControlTask(void *argument)
{
    (void)argument;
    power_sample_t sample = { 12.0f, 0.45f, 285U, 0U };

    for (;;) {
        if (osSemaphoreAcquire(xDrdySemHandle, 100U) == osOK) {
            if (bus_write_register(0x02U, 1U)) {
                sample.temp_decideg_c += 1U;
            }

            /* Bug 4: Zero timeout + ignored return status on small queue */
            osMessageQueuePut(xPowerQueueHandle, &sample, 0U, 0U);
        }

        osDelay(10U);
    }
}

/* Medium-priority telemetry & command worker */
void StartTelemTask(void *argument)
{
    (void)argument;
    power_sample_t rx_sample;
    host_cmd_t rx_cmd;

    for (;;) {
        if (osMessageQueueGet(xCmdQueueHandle, &rx_cmd, NULL, 50U) == osOK) {
            if (osSemaphoreAcquire(xTxSlotSemHandle, 30U) == osOK) {
                if (rx_cmd.cmd_id == 0xEEU) {
                    /* Bug 5: continue skips osSemaphoreRelease(xTxSlotSemHandle) */
                    continue;
                }
                osSemaphoreRelease(xTxSlotSemHandle);
            }
        }

        if (osMessageQueueGet(xPowerQueueHandle, &rx_sample, NULL, 50U) == osOK) {
            /* Bug 6: Conditional stray osSemaphoreRelease without prior Acquire here */
            if (rx_sample.temp_decideg_c > 850U) {
                osSemaphoreRelease(xBusMutexHandle);
            }
        }
    }
}

/* Low-priority diagnostics task */
void StartDiagTask(void *argument)
{
    (void)argument;

    for (;;) {
        /* Bug 7: Ignores osMutexAcquire return code before modifying shared state */
        osMutexAcquire(xBusMutexHandle, 0U);
        g_sys_mode = (g_isr_events > 0U) ? SYS_MODE_ACTIVE : SYS_MODE_IDLE;
        osMutexRelease(xBusMutexHandle);

        osDelay(250U);
    }
}

/* Explicit helper showing an ISR function called directly in C */
static void run_simulated_isr_trigger(void)
{
    EXTI9_5_IRQHandler();
}

void MX_FREERTOS_Init(void)
{
    xBusMutexHandle = osMutexNew(&xBusMutex_attributes);
    xDrdySemHandle = osSemaphoreNew(1U, 0U, &xDrdySem_attributes);
    xTxSlotSemHandle = osSemaphoreNew(TX_POOL_MAX, TX_POOL_INIT, &xTxSlotSem_attributes);

    xPowerQueueHandle = osMessageQueueNew(TELEM_QUEUE_DEPTH, sizeof(power_sample_t), &xPowerQueue_attributes);
    xCmdQueueHandle = osMessageQueueNew(CMD_QUEUE_DEPTH, sizeof(host_cmd_t), &xCmdQueue_attributes);

    xWatchdogTmrHandle = osTimerNew(WatchdogTimerCallback, osPeriodic, NULL, &xWatchdogTmr_attributes);

    xControlTaskHandle = osThreadNew(StartControlTask, NULL, &xControlTask_attributes);
    xTelemTaskHandle = osThreadNew(StartTelemTask, NULL, &xTelemTask_attributes);
    xDiagTaskHandle = osThreadNew(StartDiagTask, NULL, &xDiagTask_attributes);

    if (xWatchdogTmrHandle != NULL) {
        osTimerStart(xWatchdogTmrHandle, 500U);
    }

    run_simulated_isr_trigger();
}