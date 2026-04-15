/**
 * CSV 导出器
 * 将绕过行为检测结果导出为 CSV 和 JSON 文件
 */

import * as fs from 'fs';
import * as path from 'path';
import Papa from 'papaparse';
import { BypassAlert } from '../data/types.js';

/**
 * CSV 导出配置
 */
export interface CsvExportOptions {
  includeHeader: boolean;
  append: boolean;
  delimiter: string;
  encoding: BufferEncoding;
}

/**
 * JSON 导出配置
 */
export interface JsonExportOptions {
  indent: number;
  append: boolean;
}

/**
 * 默认 CSV 配置
 */
const DEFAULT_CSV_OPTIONS: CsvExportOptions = {
  includeHeader: true,
  append: false,
  delimiter: ',',
  encoding: 'utf-8'
};

/**
 * 默认 JSON 配置
 */
const DEFAULT_JSON_OPTIONS: JsonExportOptions = {
  indent: 2,
  append: false
};

/**
 * 将告警转换为 CSV 行数据
 */
function alertToRow(alert: BypassAlert): Record<string, string> {
  return {
    alertId: alert.alertId,
    recordId: alert.recordId,
    nurseId: alert.nurseId,
    patientId: alert.patientId,
    drugCode: alert.drugCode,
    bypassType: alert.bypassType,
    severity: alert.severity,
    description: alert.description,
    sourceFile: alert.sourceFile || '',
    detectedAt: new Date(alert.detectedAt).toISOString()
  };
}

/**
 * 导出告警到 CSV 文件
 * @param alerts 绕过告警数组
 * @param outputPath 输出文件路径
 * @param options 导出选项
 */
export function exportToCSV(
  alerts: BypassAlert[],
  outputPath: string,
  options: Partial<CsvExportOptions> = {}
): void {
  const opts: CsvExportOptions = { ...DEFAULT_CSV_OPTIONS, ...options };

  // 确保输出目录存在
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 转换为行数据
  const rows = alerts.map(alertToRow);

  // 转换为 CSV
  const csv = Papa.unparse(rows, {
    delimiter: opts.delimiter,
    header: opts.includeHeader,
    newline: '\r\n'
  });

  // 写入文件
  if (opts.append && fs.existsSync(outputPath)) {
    // 追加模式：添加新行
    fs.appendFileSync(outputPath, csv + '\n', opts.encoding);
  } else {
    // 覆盖模式
    // 添加 UTF-8 BOM 以支持 Excel 正确识别中文
    const bom = '\ufeff';
    fs.writeFileSync(outputPath, bom + csv, opts.encoding);
  }
}

/**
 * 导出告警到 JSON 文件
 * @param alerts 绕过告警数组
 * @param outputPath 输出文件路径
 * @param options 导出选项
 */
export function exportToJSON(
  alerts: BypassAlert[],
  outputPath: string,
  options: Partial<JsonExportOptions> = {}
): void {
  const opts: JsonExportOptions = { ...DEFAULT_JSON_OPTIONS, ...options };

  // 确保输出目录存在
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 准备数据
  const exportData = {
    exportedAt: new Date().toISOString(),
    totalCount: alerts.length,
    alerts: alerts.map(alert => ({
      ...alert,
      detectedAt: new Date(alert.detectedAt).toISOString()
    }))
  };

  // 序列化为 JSON
  const json = JSON.stringify(exportData, null, opts.indent);

  // 写入文件
  if (opts.append && fs.existsSync(outputPath)) {
    // 追加模式：读取现有文件，合并数据
    const existingContent = fs.readFileSync(outputPath, 'utf-8');
    let existingData;
    try {
      existingData = JSON.parse(existingContent);
      if (Array.isArray(existingData.alerts)) {
        existingData.alerts = [...existingData.alerts, ...exportData.alerts];
        existingData.totalCount = existingData.alerts.length;
        existingData.exportedAt = new Date().toISOString();
      }
    } catch {
      // 如果现有文件格式不正确，覆盖
      existingData = exportData;
    }
    fs.writeFileSync(outputPath, JSON.stringify(existingData, null, opts.indent), 'utf-8');
  } else {
    // 覆盖模式
    fs.writeFileSync(outputPath, json, 'utf-8');
  }
}

/**
 * 从 CSV 文件读取告警数据
 * @param filePath CSV 文件路径
 * @returns 告警数组
 */
export function importFromCSV(filePath: string): BypassAlert[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`文件不存在: ${filePath}`);
  }

  const fileContent = fs.readFileSync(filePath, 'utf-8');
  const result = Papa.parse(fileContent, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header: string) => header.trim()
  });

  if (result.errors.length > 0) {
    throw new Error(`CSV 解析错误: ${result.errors.map(e => e.message).join(', ')}`);
  }

  return (result.data as Record<string, string>[]).map((row: Record<string, string>) => ({
    alertId: row.alertId || '',
    recordId: row.recordId || '',
    nurseId: row.nurseId || '',
    patientId: row.patientId || '',
    drugCode: row.drugCode || '',
    bypassType: row.bypassType || '',
    severity: (row.severity as BypassAlert['severity']) || 'low',
    description: row.description || '',
    sourceFile: row.sourceFile || '',
    detectedAt: row.detectedAt ? new Date(row.detectedAt) : new Date()
  }));
}

/**
 * 从 JSON 文件读取告警数据
 * @param filePath JSON 文件路径
 * @returns 告警数组
 */
export function importFromJSON(filePath: string): BypassAlert[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`文件不存在: ${filePath}`);
  }

  const fileContent = fs.readFileSync(filePath, 'utf-8');
  const data = JSON.parse(fileContent);

  if (Array.isArray(data)) {
    // 直接是数组格式
    return data.map((item: Record<string, unknown>) => ({
      ...item,
      detectedAt: new Date(item.detectedAt as string)
    })) as BypassAlert[];
  }

  if (data.alerts && Array.isArray(data.alerts)) {
    // 是包含 alerts 键的对象格式
    return data.alerts.map((item: Record<string, unknown>) => ({
      ...item,
      detectedAt: new Date(item.detectedAt as string)
    })) as BypassAlert[];
  }

  throw new Error('不支持的 JSON 格式');
}

/**
 * 生成汇总统计 CSV
 * @param alerts 绕过告警数组
 * @param outputPath 输出文件路径
 */
export function exportSummaryToCSV(
  alerts: BypassAlert[],
  outputPath: string
): void {
  // 按严重度统计
  const bySeverity: Record<string, number> = {};
  for (const alert of alerts) {
    bySeverity[alert.severity] = (bySeverity[alert.severity] || 0) + 1;
  }

  // 按类型统计
  const byType: Record<string, number> = {};
  for (const alert of alerts) {
    byType[alert.bypassType] = (byType[alert.bypassType] || 0) + 1;
  }

  // 按护士统计
  const byNurse: Record<string, number> = {};
  for (const alert of alerts) {
    if (alert.nurseId) {
      byNurse[alert.nurseId] = (byNurse[alert.nurseId] || 0) + 1;
    }
  }

  // 按科室统计
  const byDepartment: Record<string, number> = {};
  for (const alert of alerts) {
    const deptMatch = alert.nurseId?.match(/^([^-]+)-/);
    if (deptMatch) {
      const dept = deptMatch[1];
      byDepartment[dept] = (byDepartment[dept] || 0) + 1;
    }
  }

  // 生成 CSV 数据
  const rows: Record<string, string>[] = [
    { category: '总计', type: '总计', count: String(alerts.length) },
    { category: '按严重度', type: 'critical', count: String(bySeverity.critical || 0) },
    { category: '按严重度', type: 'high', count: String(bySeverity.high || 0) },
    { category: '按严重度', type: 'medium', count: String(bySeverity.medium || 0) },
    { category: '按严重度', type: 'low', count: String(bySeverity.low || 0) },
    ...Object.entries(byType).map(([type, count]) => ({
      category: '按类型',
      type,
      count: String(count)
    })),
    ...Object.entries(byNurse).map(([nurseId, count]) => ({
      category: '按护士',
      type: nurseId,
      count: String(count)
    })),
    ...Object.entries(byDepartment).map(([dept, count]) => ({
      category: '按科室',
      type: dept,
      count: String(count)
    }))
  ];

  // 确保输出目录存在
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 转换为 CSV
  const csv = Papa.unparse(rows, {
    header: true,
    newline: '\r\n'
  });

  // 添加 UTF-8 BOM
  const bom = '\ufeff';
  fs.writeFileSync(outputPath, bom + csv, 'utf-8');
}
