/**
 * A CubeMX-style `freertos.c` using CMSIS-RTOS v2, as generated for STM32CubeIDE. Tasks, queues,
 * the mutex and the semaphore are defined with `osThreadAttr_t`-style structs, and user code
 * sits between `USER CODE BEGIN` and `USER CODE END` markers.
 */
export const CUBEMX_FREERTOS = `/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos.c
  * Description        : Code for freertos applications (CubeMX-generated style)
  ******************************************************************************
  */
/* USER CODE END Header */

/* Includes ------------------------------------------------------------------*/
#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "cmsis_os2.h"
#include <stdint.h>
#include <stdbool.h>

/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

/* Private typedef -----------------------------------------------------------*/
/* USER CODE BEGIN PTD */
typedef struct {
    uint16_t adc_raw;
    uint8_t  sensor_id;
    uint32_t tick_ms;
} sensor_pkt_t;
/* USER CODE END PTD */

/* Private define ------------------------------------------------------------*/
/* USER CODE BEGIN PD */
#define SENSOR_QUEUE_LEN       4U
#define UART_TX_QUEUE_LEN      6U
#define ADC_PERIOD_MS          10U
/* USER CODE END PD */

/* Private macro -------------------------------------------------------------*/
/* USER CODE BEGIN PM */
/* USER CODE END PM */

/* Private variables ---------------------------------------------------------*/
/* USER CODE BEGIN PV */
static volatile uint32_t g_uart_dma_cplt_count = 0;
/* USER CODE END PV */

/* Definitions for sensorTask */
osThreadId_t sensorTaskHandle;
const osThreadAttr_t sensorTask_attributes = {
  .name = "sensorTask",
  .stack_size = 128 * 4,
  .priority = (osPriority_t) osPriorityHigh,
};

/* Definitions for commTask */
osThreadId_t commTaskHandle;
const osThreadAttr_t commTask_attributes = {
  .name = "commTask",
  .stack_size = 128 * 4,
  .priority = (osPriority_t) osPriorityNormal,
};

/* Definitions for watchdogTask */
osThreadId_t watchdogTaskHandle;
const osThreadAttr_t watchdogTask_attributes = {
  .name = "watchdogTask",
  .stack_size = 96 * 4,
  .priority = (osPriority_t) osPriorityNormal,
};

/* Definitions for sensorQueue */
osMessageQueueId_t sensorQueueHandle;
const osMessageQueueAttr_t sensorQueue_attributes = {
  .name = "sensorQueue"
};

/* Definitions for uartTxQueue */
osMessageQueueId_t uartTxQueueHandle;
const osMessageQueueAttr_t uartTxQueue_attributes = {
  .name = "uartTxQueue"
};

/* Definitions for i2cBusMutex */
osMutexId_t i2cBusMutexHandle;
const osMutexAttr_t i2cBusMutex_attributes = {
  .name = "i2cBusMutex"
};

/* Definitions for rxReadySem */
osSemaphoreId_t rxReadySemHandle;
const osSemaphoreAttr_t rxReadySem_attributes = {
  .name = "rxReadySem"
};

/* Private function prototypes -----------------------------------------------*/
/* USER CODE BEGIN FunctionPrototypes */
void HAL_UART_RxCpltCallback_Simulated(void);
/* USER CODE END FunctionPrototypes */

void StartSensorTask(void *argument);
void StartCommTask(void *argument);
void StartWatchdogTask(void *argument);

void MX_FREERTOS_Init(void);

/* USER CODE BEGIN Application */
/* Simulated UART RX complete ISR/callback: signals rxReadySem */
void HAL_UART_RxCpltCallback_Simulated(void)
{
    g_uart_dma_cplt_count++;
    /* Bug 1: Calling osSemaphoreRelease() inside an ISR/callback instead of FromISR */
    osSemaphoreRelease(rxReadySemHandle);
}
/* USER CODE END Application */

void MX_FREERTOS_Init(void) {
  /* USER CODE BEGIN Init */
  /* USER CODE END Init */

  /* Create the mutex(es) */
  /* creation of i2cBusMutex */
  i2cBusMutexHandle = osMutexNew(&i2cBusMutex_attributes);

  /* USER CODE BEGIN RTOS_MUTEX */
  /* USER CODE END RTOS_MUTEX */

  /* Create the semaphores(s) */
  /* creation of rxReadySem */
  rxReadySemHandle = osSemaphoreNew(1, 0, &rxReadySem_attributes);

  /* USER CODE BEGIN RTOS_SEMAPHORES */
  /* USER CODE END RTOS_SEMAPHORES */

  /* USER CODE BEGIN RTOS_TIMERS */
  /* USER CODE END RTOS_TIMERS */

  /* Create the queue(s) */
  /* creation of sensorQueue */
  sensorQueueHandle = osMessageQueueNew(SENSOR_QUEUE_LEN, sizeof(sensor_pkt_t), &sensorQueue_attributes);

  /* creation of uartTxQueue */
  uartTxQueueHandle = osMessageQueueNew(UART_TX_QUEUE_LEN, sizeof(uint8_t), &uartTxQueue_attributes);

  /* USER CODE BEGIN RTOS_QUEUES */
  /* USER CODE END RTOS_QUEUES */

  /* Create the thread(s) */
  /* creation of sensorTask */
  sensorTaskHandle = osThreadNew(StartSensorTask, NULL, &sensorTask_attributes);

  /* creation of commTask */
  commTaskHandle = osThreadNew(StartCommTask, NULL, &commTask_attributes);

  /* creation of watchdogTask */
  watchdogTaskHandle = osThreadNew(StartWatchdogTask, NULL, &watchdogTask_attributes);

  /* USER CODE BEGIN RTOS_THREADS */
  /* USER CODE END RTOS_THREADS */

  /* USER CODE BEGIN RTOS_EVENTS */
  /* USER CODE END RTOS_EVENTS */
}

void StartSensorTask(void *argument)
{
  /* USER CODE BEGIN StartSensorTask */
  (void)argument;
  sensor_pkt_t pkt = { 2048U, 1U, 0U };

  for(;;)
  {
    pkt.tick_ms += ADC_PERIOD_MS;
    pkt.adc_raw = (uint16_t)((pkt.adc_raw + 37U) & 0x0FFFU);

    /* Bug 2: Acquires i2cBusMutex, then blocks on osMessageQueueGet() while holding the mutex */
    if (osMutexAcquire(i2cBusMutexHandle, osWaitForever) == osOK) {
      uint8_t status_byte = 0U;
      if (osMessageQueueGet(uartTxQueueHandle, &status_byte, NULL, osWaitForever) == osOK) {
        pkt.sensor_id = status_byte;
      }
      osMutexRelease(i2cBusMutexHandle);
    }

    /* Bug 3: Small 4-slot queue + zero timeout + ignores return status */
    osMessageQueuePut(sensorQueueHandle, &pkt, 0U, 0U);

    osDelay(ADC_PERIOD_MS);
  }
  /* USER CODE END StartSensorTask */
}

void StartCommTask(void *argument)
{
  /* USER CODE BEGIN StartCommTask */
  (void)argument;
  sensor_pkt_t rx_pkt;

  for(;;)
  {
    /* Bug 4: Takes i2cBusMutex and exits early on error without releasing it */
    if (osMutexAcquire(i2cBusMutexHandle, 50U) == osOK) {
      if (pkt_invalid(&rx_pkt)) {
        continue;
      }
      if (osMessageQueueGet(sensorQueueHandle, &rx_pkt, NULL, 20U) == osOK) {
        uint8_t ack = (uint8_t)(rx_pkt.adc_raw & 0xFFU);
        osMessageQueuePut(uartTxQueueHandle, &ack, 0U, 0U);
      }
      osMutexRelease(i2cBusMutexHandle);
    }

    /* Waits for rxReadySem, but never releases it (signaled externally) */
    osSemaphoreAcquire(rxReadySemHandle, 100U);
  }
  /* USER CODE END StartCommTask */
}

void StartWatchdogTask(void *argument)
{
  /* USER CODE BEGIN StartWatchdogTask */
  (void)argument;

  /* Bug 5: Same priority as commTask (osPriorityNormal) and no osDelay/blocking call */
  for(;;)
  {
    if (sensorTaskHandle != NULL && commTaskHandle != NULL) {
      g_uart_dma_cplt_count += 0U;
    }
  }
  /* USER CODE END StartWatchdogTask */
}`;
