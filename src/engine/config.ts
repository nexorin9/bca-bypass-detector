/**
 * 状态机配置管理
 * 支持从配置文件加载自定义配置
 */

import { Config, DEFAULT_CONFIG } from '../data/types.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import {
  ValidationErrorCollector,
  ValidationErrorType,
  ValidationSeverity,
  ConfigError
} from '../data/validation-errors.js';

export { Config, DEFAULT_CONFIG } from '../data/types.js';

/**
 * 合并配置
 * @param base 基础配置
 * @param override 要覆盖的部分配置
 * @returns 合并后的配置
 */
export function mergeConfig(base: Config, override: Partial<Config>): Config {
  return {
    timeWindow: {
      waitingToPatientScanned: {
        ...base.timeWindow.waitingToPatientScanned,
        ...(override.timeWindow?.waitingToPatientScanned || {})
      },
      patientScannedToDrugScanned: {
        ...base.timeWindow.patientScannedToDrugScanned,
        ...(override.timeWindow?.patientScannedToDrugScanned || {})
      },
      drugScannedToVerified: {
        ...base.timeWindow.drugScannedToVerified,
        ...(override.timeWindow?.drugScannedToVerified || {})
      },
      verifiedToAdministered: {
        ...base.timeWindow.verifiedToAdministered,
        ...(override.timeWindow?.verifiedToAdministered || {})
      },
      administeredToCompleted: {
        ...base.timeWindow.administeredToCompleted,
        ...(override.timeWindow?.administeredToCompleted || {})
      }
    },
    batchThreshold: override.batchThreshold ?? base.batchThreshold,
    severityThresholds: {
      ...base.severityThresholds,
      ...(override.severityThresholds || {})
    }
  };
}

/**
 * 验证配置对象，并收集验证错误和警告
 * @param config 要验证的配置
 * @param errorCollector 可选的错误收集器
 * @returns 是否有效
 */
function validateConfig(
  config: unknown,
  errorCollector?: ValidationErrorCollector
): config is Config {
  if (!config || typeof config !== 'object') {
    errorCollector?.addError(
      ValidationErrorType.CONFIG_INVALID,
      '配置无效：不是对象类型',
      {}
    );
    return false;
  }

  const c = config as Record<string, unknown>;

  // 检查是否有未知的顶级键
  const knownKeys = ['timeWindow', 'batchThreshold', 'severityThresholds'];
  for (const key of Object.keys(c)) {
    if (!knownKeys.includes(key)) {
      errorCollector?.addWarning(
        ValidationErrorType.CONFIG_KEY_INVALID,
        `配置包含无效的键: '${key}'，将被忽略`,
        { field: key }
      );
    }
  }

  // 检查 timeWindow
  if (!c.timeWindow || typeof c.timeWindow !== 'object') {
    errorCollector?.addError(
      ValidationErrorType.CONFIG_SCHEMA_INVALID,
      '配置无效：缺少或无效的 timeWindow 字段',
      { field: 'timeWindow' }
    );
    return false;
  }

  const tw = c.timeWindow as Record<string, unknown>;
  const requiredTimeKeys = [
    'waitingToPatientScanned',
    'patientScannedToDrugScanned',
    'drugScannedToVerified',
    'verifiedToAdministered',
    'administeredToCompleted'
  ];

  for (const key of requiredTimeKeys) {
    if (!tw[key] || typeof tw[key] !== 'object') {
      errorCollector?.addError(
        ValidationErrorType.CONFIG_SCHEMA_INVALID,
        `timeWindow.${key} 缺失或无效`,
        { field: `timeWindow.${key}` }
      );
      return false;
    }
    const tk = tw[key] as Record<string, unknown>;
    if (typeof tk.minMs !== 'number' || typeof tk.maxMs !== 'number') {
      errorCollector?.addError(
        ValidationErrorType.CONFIG_SCHEMA_INVALID,
        `timeWindow.${key} 的 minMs/maxMs 必须为数字`,
        { field: `timeWindow.${key}` }
      );
      return false;
    }
    // 检查值范围
    if (tk.minMs < 0 || tk.maxMs < 0) {
      errorCollector?.addWarning(
        ValidationErrorType.FIELD_VALUE_INVALID,
        `timeWindow.${key} 的值不能为负数`,
        { field: `timeWindow.${key}` }
      );
    }
    if (tk.minMs > tk.maxMs) {
      errorCollector?.addWarning(
        ValidationErrorType.FIELD_VALUE_INVALID,
        `timeWindow.${key} 的 minMs 大于 maxMs`,
        { field: `timeWindow.${key}` }
      );
    }
  }

  // 检查 timeWindow 中是否有未知键
  for (const key of Object.keys(tw)) {
    if (!requiredTimeKeys.includes(key)) {
      errorCollector?.addWarning(
        ValidationErrorType.CONFIG_KEY_INVALID,
        `timeWindow 包含无效的键: '${key}'，将被忽略`,
        { field: `timeWindow.${key}` }
      );
    }
  }

  // 检查 batchThreshold
  if (typeof c.batchThreshold !== 'number') {
    errorCollector?.addError(
      ValidationErrorType.CONFIG_SCHEMA_INVALID,
      'batchThreshold 必须为数字',
      { field: 'batchThreshold' }
    );
    return false;
  }
  if (c.batchThreshold < 1) {
    errorCollector?.addWarning(
      ValidationErrorType.FIELD_VALUE_INVALID,
      'batchThreshold 应该大于等于 1',
      { field: 'batchThreshold' }
    );
  }

  // 检查 severityThresholds
  if (!c.severityThresholds || typeof c.severityThresholds !== 'object') {
    errorCollector?.addError(
      ValidationErrorType.CONFIG_SCHEMA_INVALID,
      'severityThresholds 缺失或无效',
      { field: 'severityThresholds' }
    );
    return false;
  }

  const st = c.severityThresholds as Record<string, unknown>;
  if (typeof st.shortWindowCritical !== 'number' || typeof st.shortWindowHigh !== 'number') {
    errorCollector?.addError(
      ValidationErrorType.CONFIG_SCHEMA_INVALID,
      'severityThresholds.shortWindowCritical 和 shortWindowHigh 必须为数字',
      { field: 'severityThresholds' }
    );
    return false;
  }

  return true;
}

/**
 * 加载配置文件
 * @param customPath 自定义配置文件路径（可选）
 * @param errorCollector 可选的错误收集器
 * @returns 配置对象
 */
export async function loadConfig(
  customPath?: string,
  errorCollector?: ValidationErrorCollector
): Promise<Config> {
  // 首先加载默认配置
  let config = { ...DEFAULT_CONFIG };

  // 如果没有提供自定义路径，尝试查找默认配置文件
  if (!customPath) {
    const defaultPaths = [
      path.join(process.cwd(), 'config.json'),
      path.join(process.cwd(), 'config.example.json')
    ];

    for (const defaultPath of defaultPaths) {
      try {
        await fs.access(defaultPath);
        customPath = defaultPath;
        break;
      } catch {
        // 文件不存在，继续尝试下一个
      }
    }
  }

  // 如果找到配置文件，加载并合并
  if (customPath) {
    try {
      const content = await fs.readFile(customPath, 'utf-8');
      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch (e: any) {
        errorCollector?.addError(
          ValidationErrorType.JSON_PARSE_ERROR,
          `配置文件解析失败: ${e.message}`,
          { filePath: customPath }
        );
        console.warn(`[Config] 配置文件解析失败: ${customPath} - ${e.message}`);
        return config;
      }

      if (validateConfig(parsed, errorCollector)) {
        config = mergeConfig(config, parsed);
        console.log(`[Config] Loaded custom config from: ${customPath}`);
      } else {
        errorCollector?.addError(
          ValidationErrorType.CONFIG_INVALID,
          `配置文件无效: ${customPath}`,
          { filePath: customPath }
        );
        console.warn(`[Config] 配置文件无效 ${customPath}，使用默认配置`);
      }
    } catch (error) {
      errorCollector?.addError(
        ValidationErrorType.FILE_READ_ERROR,
        `配置文件读取失败: ${error instanceof Error ? error.message : String(error)}`,
        { filePath: customPath }
      );
      console.warn(`[Config] 配置文件读取失败 ${customPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // 如果有验证警告，打印出来
  if (errorCollector && errorCollector.getWarningCount() > 0) {
    errorCollector.printOutput(5);
  }

  return config;
}

/**
 * 保存配置到文件
 * @param config 配置对象
 * @param outputPath 输出路径
 */
export async function saveConfig(config: Config, outputPath: string): Promise<void> {
  const content = JSON.stringify(config, null, 2);
  await fs.writeFile(outputPath, content, 'utf-8');
}

/**
 * 获取配置路径
 * @param customPath 自定义路径（可选）
 * @returns 配置路径
 */
export function getConfigPath(customPath?: string): string | null {
  if (customPath) {
    return customPath;
  }

  const defaultPaths = [
    path.join(process.cwd(), 'config.json'),
    path.join(process.cwd(), 'config.example.json')
  ];

  return defaultPaths[0]; // 返回第一个默认路径供参考
}