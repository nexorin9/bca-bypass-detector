/**
 * 床旁扫码用药绕过行为检测系统
 *
 * 分析护士床旁用药执行记录的时间戳序列，
 * 用状态机驱动规则引擎检测「扫码→快速解绑→给药」等非正常时序模式，
 * 识别潜在安全绕过行为，输出可疑记录清单 HTML 报告和 CSV 明细，
 * 辅助护理部/医务科主动核查。
 */

// 导出核心模块
export { DataLoader } from './data/index.js';
export { BypassDetector, createBypassDetector } from './detectors/index.js';
export { StateMachine } from './engine/state-machine.js';
export { loadConfig, mergeConfig } from './engine/config.js';
export { generateAllReports, generateSingleReport } from './reports/index.js';

// 导出类型
export type {
  MedicationAdministrationRecord,
  ScanEvent,
  BypassAlert,
  Config,
  TransitionResult
} from './data/types.js';
export { ScanPhase } from './data/types.js';
export { BypassType } from './detectors/rules-registry.js';
export type { BypassRule } from './detectors/rules-registry.js';

// 导出 CLI（可选，用于直接调用）
export { CLI } from './cli/index.js';

// 导入类型供本文件使用
import type { BypassAlert, MedicationAdministrationRecord, Config } from './data/types.js';
import { DEFAULT_CONFIG } from './data/types.js';

/**
 * 便捷函数：快速检测
 * @param filePath 数据文件路径
 * @param options 选项
 * @returns 检测结果
 */
export async function detect(
  filePath: string,
  options: {
    outputDir?: string;
    format?: 'html' | 'csv' | 'json' | 'all';
    configPath?: string;
    verbose?: boolean;
  } = {}
): Promise<{
  alerts: BypassAlert[];
  records: MedicationAdministrationRecord[];
  paths?: {
    htmlPath?: string;
    csvPath?: string;
    jsonPath?: string;
  };
}> {
  const { outputDir = './output', format = 'all', configPath, verbose = false } = options;

  // 动态导入模块
  const { DataLoader } = await import('./data/index.js');
  const { BypassDetector } = await import('./detectors/index.js');
  const { generateAllReports } = await import('./reports/index.js');
  const { loadConfig } = await import('./engine/config.js');

  // 加载数据
  const dataLoader = new DataLoader();
  const records = await dataLoader.load([filePath]);

  if (records.length === 0) {
    return { alerts: [], records: [] };
  }

  // 加载配置
  const config: Config = configPath ? await loadConfig(configPath) : DEFAULT_CONFIG;

  // 执行检测
  const detector = new BypassDetector(config);
  const alerts: BypassAlert[] = detector.detect(records);

  // 生成报告
  let paths: { htmlPath?: string; csvPath?: string; jsonPath?: string } | undefined;

  if (alerts.length > 0 && outputDir) {
    const reportPaths = generateAllReports(alerts, records, { outputDir });

    paths = {
      htmlPath: reportPaths.htmlPath,
      csvPath: reportPaths.csvPath,
      jsonPath: reportPaths.jsonPath
    };

    if (verbose) {
      console.log('报告已生成:');
      if (paths.htmlPath) console.log(`  HTML: ${paths.htmlPath}`);
      if (paths.csvPath) console.log(`  CSV: ${paths.csvPath}`);
      if (paths.jsonPath) console.log(`  JSON: ${paths.jsonPath}`);
    }
  }

  return { alerts, records, paths };
}

/**
 * 版本信息
 */
export const VERSION = '1.0.0';
export const NAME = 'bca-bypass-detector';
export const DESCRIPTION = '床旁扫码用药绕过行为检测系统';
