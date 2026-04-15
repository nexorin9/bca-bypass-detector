/**
 * 进度条与性能日志模块
 * 提供跨平台的进度显示和性能记录功能
 */

import * as fs from 'fs';
import * as path from 'path';
import ora, { Ora } from 'ora';

export interface PerformanceEntry {
  step: string;
  startTime: number;
  endTime?: number;
  durationMs?: number;
  details?: string;
}

export interface PerformanceLogger {
  startStep(step: string, details?: string): void;
  endStep(step: string): void;
  log(message: string): void;
}

/**
 * 检查是否为 TTY 环境
 */
function isTTY(): boolean {
  return process.stdout.isTTY === true;
}

/**
 * 创建性能日志记录器
 */
export function createPerformanceLogger(outputDir: string): PerformanceLogger {
  const entries: PerformanceEntry[] = [];
  const startTime = Date.now();
  const logFilePath = path.join(outputDir, 'performance.log');
  let currentStep: string | null = null;
  let currentStartTime: number = 0;

  // 确保输出目录存在
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const writeLog = (message: string) => {
    const timestamp = new Date().toISOString();
    const logLine = `[${timestamp}] ${message}\n`;
    fs.appendFileSync(logFilePath, logLine);
  };

  return {
    startStep(step: string, details?: string): void {
      currentStep = step;
      currentStartTime = Date.now();
      const detailStr = details ? ` (${details})` : '';
      writeLog(`START: ${step}${detailStr}`);
    },

    endStep(step: string): void {
      const endTime = Date.now();
      const duration = currentStep === step ? endTime - currentStartTime : 0;
      entries.push({
        step,
        startTime: currentStartTime,
        endTime,
        durationMs: duration
      });
      writeLog(`END: ${step} (${duration}ms)`);
      currentStep = null;
    },

    log(message: string): void {
      writeLog(message);
    }
  };
}

/**
 * 进度指示器接口
 */
export interface ProgressIndicator {
  start(text: string): void;
  succeed(text?: string): void;
  fail(text?: string): void;
  warn(text: string): void;
  info(text: string): void;
  stop(): void;
}

/**
 * 创建进度指示器（自动检测 TTY 模式）
 * 非 TTY 环境下降级为普通日志输出
 */
export function createProgressIndicator(): ProgressIndicator {
  if (!isTTY()) {
    // 非 TTY 环境：降级为普通日志
    return {
      start(text: string): void {
        console.log(`[PROGRESS] ${text}...`);
      },
      succeed(text?: string): void {
        console.log(`[OK] ${text || '完成'}`);
      },
      fail(text?: string): void {
        console.error(`[FAIL] ${text || '失败'}`);
      },
      warn(text: string): void {
        console.warn(`[WARN] ${text}`);
      },
      info(text: string): void {
        console.log(`[INFO] ${text}`);
      },
      stop(): void {
        // noop
      }
    };
  }

  // TTY 环境：使用 ora 进度条
  let spinner: Ora | null = null;

  return {
    start(text: string): void {
      spinner = ora(text).start();
    },
    succeed(text?: string): void {
      if (spinner) {
        spinner.succeed(text || '完成');
        spinner = null;
      } else {
        console.log(`[OK] ${text || '完成'}`);
      }
    },
    fail(text?: string): void {
      if (spinner) {
        spinner.fail(text || '失败');
        spinner = null;
      } else {
        console.error(`[FAIL] ${text || '失败'}`);
      }
    },
    warn(text: string): void {
      if (spinner) {
        spinner.warn(text);
      } else {
        console.warn(`[WARN] ${text}`);
      }
    },
    info(text: string): void {
      if (spinner) {
        spinner.info(text);
      } else {
        console.log(`[INFO] ${text}`);
      }
    },
    stop(): void {
      if (spinner) {
        spinner.stop();
        spinner = null;
      }
    }
  };
}

/**
 * 带进度跟踪的异步执行包装器
 */
export async function withProgress<T>(
  indicator: ProgressIndicator,
  stepName: string,
  operation: () => Promise<T>
): Promise<T> {
  indicator.start(stepName);
  try {
    const result = await operation();
    indicator.succeed(`${stepName} - 完成`);
    return result;
  } catch (error) {
    indicator.fail(`${stepName} - 失败: ${error}`);
    throw error;
  }
}

/**
 * 带性能记录的异步执行包装器
 */
export async function withPerformanceTracking<T>(
  logger: PerformanceLogger,
  stepName: string,
  operation: () => Promise<T>,
  details?: string
): Promise<T> {
  logger.startStep(stepName, details);
  try {
    const result = await operation();
    logger.endStep(stepName);
    return result;
  } catch (error) {
    logger.log(`ERROR in ${stepName}: ${error}`);
    logger.endStep(stepName);
    throw error;
  }
}
