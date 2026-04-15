/**
 * 报告预览器 CLI
 * 在终端内渲染绕过记录表格，使用 ANSI 颜色高亮，提供交互式筛选
 */

import * as fs from 'fs';
import * as path from 'path';
import inquirer from 'inquirer';
import { BypassAlert } from '../data/types.js';
import { importFromCSV, importFromJSON } from '../reports/csv-exporter.js';

// ANSI 颜色代码
const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',

  // 严重度颜色
  critical: '\x1b[31m',    // 红色
  high: '\x1b[33m',        // 黄色
  medium: '\x1b[35m',      // 紫色
  low: '\x1b[36m',        // 青色
  info: '\x1b[34m',       // 蓝色

  // 表格颜色
  header: '\x1b[1;37m',   // 白色加粗
  border: '\x1b[2m',       // 暗色
  rowAlt: '\x1b[48;5;240m', // 交替行背景
};

// BypassType 中文映射
const bypassTypeNames: Record<string, string> = {
  'T1_SHORT_WINDOW': 'T1-短时间窗口',
  'T2_WRONG_ORDER': 'T2-顺序颠倒',
  'T3_BATCH_OVERRIDE': 'T3-批量快速执行',
  'T4_UNVERIFIED_UNBIND': 'T4-未验证解除绑定',
  'T5_MISSING_STEPS': 'T5-缺失步骤',
};

// 严重度中文映射
const severityNames: Record<string, string> = {
  critical: '严重',
  high: '高危',
  medium: '中危',
  low: '低危',
};

/**
 * 清除屏幕
 */
function clearScreen(): void {
  process.stdout.write('\x1b[2J\x1b[H');
}

/**
 * 获取严重度颜色
 */
function getSeverityColor(severity: string): string {
  switch (severity) {
    case 'critical': return colors.critical;
    case 'high': return colors.high;
    case 'medium': return colors.medium;
    case 'low': return colors.low;
    default: return colors.reset;
  }
}

/**
 * 格式化日期时间
 */
function formatDateTime(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * 截断字符串
 */
function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.slice(0, maxLen - 3) + '...';
}

/**
 * 打印标题
 */
function printTitle(title: string): void {
  const line = '═'.repeat(70);
  console.log(colors.header + line + colors.reset);
  console.log(colors.bold + colors.header + '  ' + title + colors.reset);
  console.log(colors.header + line + colors.reset);
}

/**
 * 打印分隔线
 */
function printDivider(): void {
  console.log(colors.border + '─'.repeat(70) + colors.reset);
}

/**
 * 打印表头
 */
function printTableHeader(columns: string[]): void {
  const headerRow = columns.map(col => {
    const truncated = truncate(col, 18);
    return colors.header + truncated.padEnd(18) + colors.reset;
  }).join(' │ ');

  console.log('┌' + '─'.repeat(18).repeat(columns.length).split('').join('┬') + '┐');
  console.log('│' + headerRow + '│');
  console.log('├' + '─'.repeat(18).repeat(columns.length).split('').join('┼') + '┤');
}

/**
 * 打印数据行
 */
function printTableRow(values: string[], isAlt: boolean, severityIndex?: number): void {
  const coloredValues = values.map((val, idx) => {
    if (idx === severityIndex && severityIndex !== undefined) {
      // 严重度列使用颜色高亮
      const sev = values[severityIndex].toLowerCase();
      const color = getSeverityColor(sev);
      return color + val.padEnd(18) + colors.reset;
    }
    return val.padEnd(18);
  });

  const prefix = isAlt ? colors.rowAlt : '';
  const suffix = isAlt ? colors.reset : '';

  console.log(prefix + '│' + suffix + coloredValues.join('│') + prefix + '│' + suffix);
}

/**
 * 打印表格结尾
 */
function printTableFooter(numCols: number): void {
  console.log('└' + '─'.repeat(18).repeat(numCols).split('').join('┴') + '┘');
}

/**
 * 打印统计摘要
 */
function printSummary(alerts: BypassAlert[]): void {
  const total = alerts.length;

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

  printDivider();
  console.log('\n' + colors.bold + '【统计摘要】' + colors.reset);
  console.log(`总计绕过行为: ${colors.bold}${total}${colors.reset} 条\n`);

  // 按严重度
  console.log('按严重度:');
  const severityOrder = ['critical', 'high', 'medium', 'low'];
  for (const sev of severityOrder) {
    const count = bySeverity[sev] || 0;
    const color = getSeverityColor(sev);
    const name = severityNames[sev] || sev;
    const bar = '█'.repeat(Math.min(count, 50));
    console.log(`  ${color}${name}${colors.reset}: ${count} ${color}${bar}${colors.reset}`);
  }

  console.log('');

  // 按类型
  console.log('按绕过类型:');
  for (const [type, count] of Object.entries(byType)) {
    const name = bypassTypeNames[type] || type;
    console.log(`  ${name}: ${count}`);
  }
}

/**
 * 打印告警明细表格
 */
function printAlertTable(alerts: BypassAlert[], title: string = '绕过行为明细'): void {
  printDivider();
  console.log('\n' + colors.bold + `【${title}】` + colors.reset);
  console.log(`显示 ${alerts.length} 条记录\n`);

  if (alerts.length === 0) {
    console.log(colors.dim + '  (无数据)' + colors.reset);
    return;
  }

  const columns = ['记录ID', '护士ID', '患者ID', '绕过类型', '严重度', '时间'];
  printTableHeader(columns);

  alerts.forEach((alert, index) => {
    const row = [
      truncate(alert.recordId, 18),
      truncate(alert.nurseId, 18),
      truncate(alert.patientId, 18),
      truncate(bypassTypeNames[alert.bypassType] || alert.bypassType, 18),
      truncate(severityNames[alert.severity] || alert.severity, 18),
      truncate(formatDateTime(alert.detectedAt), 18),
    ];

    printTableRow(row, index % 2 === 1, 4); // 严重度列高亮
  });

  printTableFooter(columns.length);
}

/**
 * 加载报告文件
 */
function loadReport(reportPath: string): BypassAlert[] {
  const ext = path.extname(reportPath).toLowerCase();

  if (ext === '.csv') {
    return importFromCSV(reportPath);
  } else if (ext === '.json') {
    return importFromJSON(reportPath);
  } else {
    throw new Error(`不支持的报告格式: ${ext}。支持 CSV 和 JSON 格式。`);
  }
}

/**
 * 按过滤器筛选告警
 */
function filterAlerts(alerts: BypassAlert[], filters: {
  bypassType?: string[];
  severity?: string[];
  nurseId?: string;
}): BypassAlert[] {
  return alerts.filter(alert => {
    if (filters.bypassType && filters.bypassType.length > 0) {
      if (!filters.bypassType.includes(alert.bypassType)) {
        return false;
      }
    }

    if (filters.severity && filters.severity.length > 0) {
      if (!filters.severity.includes(alert.severity)) {
        return false;
      }
    }

    if (filters.nurseId && filters.nurseId.trim()) {
      if (!alert.nurseId.toLowerCase().includes(filters.nurseId.toLowerCase())) {
        return false;
      }
    }

    return true;
  });
}

/**
 * 获取所有可用的绕过类型
 */
function getAvailableBypassTypes(alerts: BypassAlert[]): string[] {
  const types = new Set<string>();
  for (const alert of alerts) {
    types.add(alert.bypassType);
  }
  return Array.from(types).sort();
}

/**
 * 获取所有可用的严重度级别
 */
function getAvailableSeverities(alerts: BypassAlert[]): string[] {
  const severities = new Set<string>();
  for (const alert of alerts) {
    severities.add(alert.severity);
  }
  const order = ['critical', 'high', 'medium', 'low'];
  return order.filter(s => severities.has(s));
}

/**
 * 运行交互式预览
 */
async function runInteractivePreview(alerts: BypassAlert[]): Promise<void> {
  let currentAlerts = [...alerts];
  let currentFilters = {
    bypassType: [] as string[],
    severity: [] as string[],
    nurseId: '',
  };

  const availableTypes = getAvailableBypassTypes(alerts);
  const availableSeverities = getAvailableSeverities(alerts);

  while (true) {
    clearScreen();
    printTitle('床旁扫码用药绕过行为检测 - 报告预览');

    // 打印筛选状态
    console.log(colors.dim + '当前筛选条件:' + colors.reset);
    if (currentFilters.bypassType.length > 0) {
      console.log(`  绕过类型: ${currentFilters.bypassType.map(t => bypassTypeNames[t] || t).join(', ')}`);
    }
    if (currentFilters.severity.length > 0) {
      console.log(`  严重度: ${currentFilters.severity.map(s => severityNames[s] || s).join(', ')}`);
    }
    if (currentFilters.nurseId) {
      console.log(`  护士ID包含: ${currentFilters.nurseId}`);
    }
    if (currentFilters.bypassType.length === 0 && currentFilters.severity.length === 0 && !currentFilters.nurseId) {
      console.log('  (无筛选)');
    }

    // 打印统计和明细
    printSummary(currentAlerts);
    printAlertTable(currentAlerts);

    console.log('\n' + colors.bold + '【操作】' + colors.reset);
    console.log('1. 按绕过类型筛选');
    console.log('2. 按严重度筛选');
    console.log('3. 按护士ID搜索');
    console.log('4. 清除所有筛选');
    console.log('5. 退出预览');

    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: '请选择操作:',
        choices: [
          { name: '按绕过类型筛选', value: '1' },
          { name: '按严重度筛选', value: '2' },
          { name: '按护士ID搜索', value: '3' },
          { name: '清除所有筛选', value: '4' },
          { name: '退出预览', value: '5' },
        ],
        default: '5',
      }
    ]);

    switch (action) {
      case '1': {
        // 按绕过类型筛选
        const { selectedTypes } = await inquirer.prompt([
          {
            type: 'checkbox',
            name: 'selectedTypes',
            message: '选择绕过类型 (留空取消筛选):',
            choices: availableTypes.map(t => ({
              name: bypassTypeNames[t] || t,
              value: t,
              checked: currentFilters.bypassType.includes(t),
            })),
          }
        ]);
        currentFilters.bypassType = selectedTypes;
        currentAlerts = filterAlerts(alerts, currentFilters);
        break;
      }

      case '2': {
        // 按严重度筛选
        const { selectedSeverities } = await inquirer.prompt([
          {
            type: 'checkbox',
            name: 'selectedSeverities',
            message: '选择严重度 (留空取消筛选):',
            choices: availableSeverities.map(s => ({
              name: severityNames[s] || s,
              value: s,
              checked: currentFilters.severity.includes(s),
            })),
          }
        ]);
        currentFilters.severity = selectedSeverities;
        currentAlerts = filterAlerts(alerts, currentFilters);
        break;
      }

      case '3': {
        // 按护士ID搜索
        const { nurseId } = await inquirer.prompt([
          {
            type: 'input',
            name: 'nurseId',
            message: '输入护士ID关键词 (留空取消搜索):',
            default: currentFilters.nurseId,
          }
        ]);
        currentFilters.nurseId = nurseId;
        currentAlerts = filterAlerts(alerts, currentFilters);
        break;
      }

      case '4': {
        // 清除所有筛选
        currentFilters = { bypassType: [], severity: [], nurseId: '' };
        currentAlerts = [...alerts];
        break;
      }

      case '5': {
        // 退出
        clearScreen();
        console.log('感谢使用报告预览器!');
        return;
      }
    }
  }
}

/**
 * 运行快速预览（无交互）
 */
function runQuickPreview(alerts: BypassAlert[]): void {
  clearScreen();
  printTitle('床旁扫码用药绕过行为检测 - 报告预览');

  printSummary(alerts);
  printAlertTable(alerts);

  console.log('\n' + colors.dim + '提示: 使用 --interactive 参数进入交互式筛选模式' + colors.reset);
  console.log('');
}

/**
 * 预览报告入口
 */
export async function previewReport(
  reportPath: string,
  options: { interactive?: boolean } = {}
): Promise<void> {
  try {
    console.log(`加载报告: ${reportPath}`);
    const alerts = loadReport(reportPath);
    console.log(`加载成功: ${alerts.length} 条绕过行为记录\n`);

    if (options.interactive) {
      await runInteractivePreview(alerts);
    } else {
      runQuickPreview(alerts);
    }
  } catch (error) {
    console.error('预览失败:', error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
