/**
 * 报告生成器统一入口
 * 整合 HTML、CSV、JSON 导出功能
 */

import * as path from 'path';
import { BypassAlert, MedicationAdministrationRecord } from '../data/types.js';
import { generateReport, RankedItem } from './html-report-generator.js';
import { exportToCSV, exportToJSON, exportSummaryToCSV } from './csv-exporter.js';

/**
 * 报告输出路径配置
 */
export interface ReportPaths {
  htmlPath: string;
  csvPath: string;
  jsonPath: string;
  summaryCsvPath?: string;
}

/**
 * 报告生成选项
 */
export interface ReportOptions {
  outputDir: string;
  prefix?: string;
  includeSummary?: boolean;
  nurseRanking?: RankedItem[];
  deptRanking?: RankedItem[];
}

/**
 * 生成所有报告
 * @param alerts 绕过告警数组
 * @param records 用药执行记录数组
 * @param options 报告选项
 * @returns 生成的报告文件路径
 */
export function generateAllReports(
  alerts: BypassAlert[],
  records: MedicationAdministrationRecord[],
  options: ReportOptions
): ReportPaths {
  const { outputDir, prefix = 'report', includeSummary = true, nurseRanking = [], deptRanking = [] } = options;

  // 确保输出目录存在
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const reportDir = path.join(outputDir, `bypass-report-${timestamp}`);

  // 导入 fs-extra 以确保目录创建
  import('fs-extra').then(fsExtra => {
    fsExtra.ensureDirSync(reportDir);
  }).catch(() => {
    // 如果 fs-extra 不可用，使用原生 fs
    const { mkdirSync } = require('fs');
    mkdirSync(reportDir, { recursive: true });
  });

  // 生成文件路径
  const htmlPath = path.join(reportDir, `${prefix}.html`);
  const csvPath = path.join(reportDir, `${prefix}.csv`);
  const jsonPath = path.join(reportDir, `${prefix}.json`);
  const summaryCsvPath = includeSummary ? path.join(reportDir, `${prefix}-summary.csv`) : undefined;

  // 生成 HTML 报告
  generateReport(alerts, records, htmlPath, nurseRanking, deptRanking);

  // 导出 CSV 明细
  exportToCSV(alerts, csvPath);

  // 导出 JSON 明细
  exportToJSON(alerts, jsonPath);

  // 导出汇总 CSV
  if (summaryCsvPath) {
    exportSummaryToCSV(alerts, summaryCsvPath);
  }

  return {
    htmlPath,
    csvPath,
    jsonPath,
    summaryCsvPath
  };
}

/**
 * 生成单一格式报告
 */
export type ReportFormat = 'html' | 'csv' | 'json' | 'summary';

export interface SingleReportOptions {
  alerts: BypassAlert[];
  records: MedicationAdministrationRecord[];
  outputPath: string;
  format: ReportFormat;
  nurseRanking?: RankedItem[];
  deptRanking?: RankedItem[];
}

/**
 * 生成单一格式报告
 * @param options 报告选项
 */
export function generateSingleReport(options: SingleReportOptions): string {
  const { alerts, records, outputPath, format, nurseRanking = [], deptRanking = [] } = options;

  switch (format) {
    case 'html':
      generateReport(alerts, records, outputPath, nurseRanking, deptRanking);
      break;
    case 'csv':
      exportToCSV(alerts, outputPath);
      break;
    case 'json':
      exportToJSON(alerts, outputPath);
      break;
    case 'summary':
      exportSummaryToCSV(alerts, outputPath);
      break;
    default:
      throw new Error(`不支持的报告格式: ${format}`);
  }

  return outputPath;
}

// 导出子模块
export { generateReport } from './html-report-generator.js';
export { exportToCSV, exportToJSON, exportSummaryToCSV, importFromCSV, importFromJSON } from './csv-exporter.js';
