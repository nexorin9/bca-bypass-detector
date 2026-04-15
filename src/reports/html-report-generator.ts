/**
 * HTML 报告生成器
 * 生成可视化的床旁扫码用药绕过行为检测报告
 */

import * as fs from 'fs';
import * as path from 'path';
import { BypassAlert, MedicationAdministrationRecord } from '../data/types.js';
import * as trendAnalyzer from '../detectors/time-trend-analyzer.js';
import type { TimePoint as TrendTimePoint, PeakPeriod, SerializableTrendResult } from '../detectors/time-trend-analyzer.js';

// 排行榜条目
export interface RankedItem {
  id: string;
  alertCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  riskScore: number;
}

// 报告输出类型
export interface ReportData {
  alerts: BypassAlert[];
  records: MedicationAdministrationRecord[];
  generatedAt: Date;
  summary: ReportSummary;
  nurseRanking: RankedItem[];
  deptRanking: RankedItem[];
  trendData: SerializableTrendResult;
}

export interface ReportSummary {
  totalAlerts: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  byType: Record<string, number>;
  byNurse: Record<string, number>;
  byDepartment: Record<string, number>;
  timeTrend: TimeTrendItem[];
}

export interface TimeTrendItem {
  hour: string;
  count: number;
}

/**
 * 生成报告摘要统计
 */
function generateSummary(alerts: BypassAlert[], records: MedicationAdministrationRecord[]): ReportSummary {
  const summary: ReportSummary = {
    totalAlerts: alerts.length,
    criticalCount: 0,
    highCount: 0,
    mediumCount: 0,
    lowCount: 0,
    byType: {},
    byNurse: {},
    byDepartment: {},
    timeTrend: []
  };

  // 按严重度统计
  for (const alert of alerts) {
    switch (alert.severity) {
      case 'critical':
        summary.criticalCount++;
        break;
      case 'high':
        summary.highCount++;
        break;
      case 'medium':
        summary.mediumCount++;
        break;
      case 'low':
        summary.lowCount++;
        break;
    }

    // 按类型统计
    summary.byType[alert.bypassType] = (summary.byType[alert.bypassType] || 0) + 1;

    // 按护士统计
    if (alert.nurseId) {
      summary.byNurse[alert.nurseId] = (summary.byNurse[alert.nurseId] || 0) + 1;
    }

    // 按科室统计
    const deptMatch = alert.nurseId?.match(/^([^-]+)-/);
    if (deptMatch) {
      const dept = deptMatch[1];
      summary.byDepartment[dept] = (summary.byDepartment[dept] || 0) + 1;
    }
  }

  // 按小时统计时间趋势（兼容旧格式）
  const hourMap = new Map<string, number>();
  for (const alert of alerts) {
    const hour = new Date(alert.detectedAt).toLocaleTimeString('zh-CN', { hour: '2-digit' });
    hourMap.set(hour, (hourMap.get(hour) || 0) + 1);
  }
  summary.timeTrend = Array.from(hourMap.entries())
    .map(([hour, count]) => ({ hour, count }))
    .sort((a, b) => a.hour.localeCompare(b.hour));

  return summary;
}

/**
 * 生成时间趋势分析数据
 */
function generateTrendData(alerts: BypassAlert[]): SerializableTrendResult {
  const trendResult = trendAnalyzer.analyzeTimeTrend(alerts, 'hour');
  const byType = trendAnalyzer.getTrendByType(alerts, 'hour');

  return {
    ...trendResult,
    trend: trendResult.trend,
    byType
  };
}

/**
 * 生成 SVG 饼图
 */
function generatePieChart(data: Record<string, number>, title: string): string {
  const entries = Object.entries(data);
  if (entries.length === 0) {
    return `<p class="no-data">无数据</p>`;
  }

  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  const colors = ['#dc3545', '#fd7e14', '#ffc107', '#28a745', '#17a2b8', '#6610f2'];

  let pathData = '';
  let currentAngle = -90;

  entries.forEach(([, value], idx) => {
    const percentage = value / total;
    const angle = percentage * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + angle;

    const x1 = 50 + 40 * Math.cos((startAngle * Math.PI) / 180);
    const y1 = 50 + 40 * Math.sin((startAngle * Math.PI) / 180);
    const x2 = 50 + 40 * Math.cos((endAngle * Math.PI) / 180);
    const y2 = 50 + 40 * Math.sin((endAngle * Math.PI) / 180);

    const largeArc = angle > 180 ? 1 : 0;

    pathData += `<path d="M50,50 L${x1},${y1} A40,40 0 ${largeArc},1 ${x2},${y2} Z" fill="${colors[idx % colors.length]}" />`;

    currentAngle = endAngle;
  });

  return `
    <div class="chart-container">
      <h4>${title}</h4>
      <div class="chart-wrapper">
        <svg viewBox="0 0 100 100" class="pie-chart">
          ${pathData}
        </svg>
        <div class="legend">
          ${entries.map(([label, value], idx) => `
            <div class="legend-item">
              <span class="legend-color" style="background: ${colors[idx % colors.length]}"></span>
              <span class="legend-label">${label}</span>
              <span class="legend-value">${value} (${((value / total) * 100).toFixed(1)}%)</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * 生成柱状图 SVG
 */
function generateBarChart(data: Record<string, number>, title: string, maxBars: number = 10): string {
  const entries = Object.entries(data)
    .sort(([, a], [, b]) => b - a)
    .slice(0, maxBars);

  if (entries.length === 0) {
    return `<p class="no-data">无数据</p>`;
  }

  const maxValue = Math.max(...entries.map(([, v]) => v));
  const barWidth = 80 / entries.length;
  const colors = ['#dc3545', '#fd7e14', '#ffc107', '#28a745', '#17a2b8'];

  return `
    <div class="chart-container">
      <h4>${title}</h4>
      <div class="bar-chart-wrapper">
        <svg viewBox="0 0 100 60" class="bar-chart">
          ${entries.map(([label, value], idx) => {
            const height = (value / maxValue) * 50;
            const x = 10 + idx * barWidth;
            const y = 55 - height;
            return `
              <rect x="${x}" y="${y}" width="${barWidth - 2}" height="${height}" fill="${colors[idx % colors.length]}" />
              <text x="${x + barWidth / 2 - 1}" y="58" class="bar-label">${label.substring(0, 6)}</text>
            `;
          }).join('')}
        </svg>
        <div class="bar-values">
          ${entries.map(([label, value]) => `
            <div class="bar-value-item">
              <span>${label}: ${value}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * 生成时间趋势折线图
 */
function generateLineChart(data: TimeTrendItem[], title: string): string {
  if (data.length === 0) {
    return `<p class="no-data">无数据</p>`;
  }

  const maxValue = Math.max(...data.map(d => d.count));
  const points = data.map((d, idx) => {
    const x = 10 + (idx / (data.length - 1 || 1)) * 80;
    const y = 50 - (d.count / maxValue) * 40;
    return `${x},${y}`;
  }).join(' ');

  return `
    <div class="chart-container">
      <h4>${title}</h4>
      <div class="line-chart-wrapper">
        <svg viewBox="0 0 100 60" class="line-chart">
          <polyline points="${points}" fill="none" stroke="#17a2b8" stroke-width="2" />
          ${data.map((d, idx) => {
            const x = 10 + (idx / (data.length - 1 || 1)) * 80;
            const y = 50 - (d.count / maxValue) * 40;
            return `<circle cx="${x}" cy="${y}" r="2" fill="#17a2b8" />`;
          }).join('')}
        </svg>
        <div class="time-labels">
          ${data.map(d => `<span>${d.hour}</span>`).join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * 生成多线时间趋势图（按绕过类型分类）
 */
function generateMultiLineChart(byType: Record<string, TrendTimePoint[]>, title: string): string {
  const typeKeys = Object.keys(byType);
  if (typeKeys.length === 0) {
    return `<p class="no-data">无数据</p>`;
  }

  // 收集所有时间标签
  const allLabels = new Set<string>();
  for (const points of Object.values(byType)) {
    for (const p of points) {
      allLabels.add(p.timeLabel);
    }
  }
  const sortedLabels = Array.from(allLabels).sort();

  if (sortedLabels.length === 0) {
    return `<p class="no-data">无数据</p>`;
  }

  // 颜色映射
  const colors: Record<string, string> = {
    'T1_SHORT_WINDOW': '#dc3545',
    'T2_WRONG_ORDER': '#fd7e14',
    'T3_BATCH_OVERRIDE': '#ffc107',
    'T4_UNVERIFIED_UNBIND': '#28a745',
    'T5_MISSING_STEPS': '#17a2b8',
    'default': '#6c757d'
  };

  // 计算最大值用于归一化
  let maxValue = 0;
  for (const points of Object.values(byType)) {
    for (const p of points) {
      maxValue = Math.max(maxValue, p.total);
    }
  }
  if (maxValue === 0) maxValue = 1;

  // 生成每条线的点
  const lines: string[] = [];
  const legendItems: string[] = [];

  for (const [type, points] of Object.entries(byType)) {
    const pointMap = new Map(points.map(p => [p.timeLabel, p]));
    const pts = sortedLabels.map((label, idx) => {
      const p = pointMap.get(label);
      const x = 10 + (idx / (sortedLabels.length - 1 || 1)) * 80;
      const y = p ? 50 - (p.total / maxValue) * 40 : 50;
      return `${x},${y}`;
    });

    const color = colors[type] || colors['default'];
    lines.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.5" />`);

    // 图例
    const typeLabel = type.replace(/_/g, ' ');
    legendItems.push(`<span class="multi-legend-item"><span class="legend-color" style="background:${color}"></span>${typeLabel}</span>`);
  }

  return `
    <div class="chart-container">
      <h4>${title}</h4>
      <div class="line-chart-wrapper">
        <svg viewBox="0 0 100 60" class="line-chart multi-line">
          ${lines.join('')}
        </svg>
        <div class="time-labels">
          ${sortedLabels.map(l => `<span>${l}</span>`).join('')}
        </div>
        <div class="multi-legend">
          ${legendItems.join('')}
        </div>
      </div>
    </div>
  `;
}

/**
 * 生成高峰时段卡片
 */
function generatePeakPeriodsCards(peakPeriods: PeakPeriod[]): string {
  if (peakPeriods.length === 0) {
    return `
      <div class="peak-periods-section">
        <h4>高峰时段分析</h4>
        <p class="no-data">无明显高峰时段</p>
      </div>
    `;
  }

  const severityColors: Record<string, string> = {
    critical: '#dc3545',
    high: '#fd7e14',
    medium: '#ffc107',
    low: '#28a745'
  };

  return `
    <div class="peak-periods-section">
      <h4>高峰时段分析 <span class="peak-count">(${peakPeriods.length}个时段)</span></h4>
      <div class="peak-cards">
        ${peakPeriods.slice(0, 6).map(period => `
          <div class="peak-card severity-${period.severity}">
            <div class="peak-time">${period.timeLabel}</div>
            <div class="peak-count-badge" style="background: ${severityColors[period.severity]}">${period.count}次</div>
            <div class="peak-percentage">占总量 ${period.percentage.toFixed(1)}%</div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/**
 * 生成明细表格
 */
function generateDetailTable(alerts: BypassAlert[]): string {
  if (alerts.length === 0) {
    return `<p class="no-data">无绕过行为记录</p>`;
  }

  const sortedAlerts = [...alerts].sort((a, b) => {
    const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    return severityOrder[a.severity] - severityOrder[b.severity];
  });

  return `
    <table class="detail-table" id="detailTable">
      <thead>
        <tr>
          <th data-sort="alertId">告警ID</th>
          <th data-sort="recordId">记录ID</th>
          <th data-sort="nurseId">护士ID</th>
          <th data-sort="patientId">患者ID</th>
          <th data-sort="drugCode">药品编码</th>
          <th data-sort="bypassType">绕过类型</th>
          <th data-sort="severity">严重度</th>
          <th data-sort="description">描述</th>
          <th data-sort="detectedAt">检测时间</th>
        </tr>
      </thead>
      <tbody>
        ${sortedAlerts.map(alert => `
          <tr class="severity-${alert.severity}">
            <td>${alert.alertId}</td>
            <td>${alert.recordId}</td>
            <td>${alert.nurseId}</td>
            <td>${alert.patientId}</td>
            <td>${alert.drugCode}</td>
            <td><span class="bypass-type">${alert.bypassType}</span></td>
            <td><span class="severity-badge ${alert.severity}">${alert.severity}</span></td>
            <td class="description">${alert.description}</td>
            <td>${new Date(alert.detectedAt).toLocaleString('zh-CN')}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

/**
 * 生成排行榜表格
 */
function generateRankingTable(items: RankedItem[], title: string): string {
  if (items.length === 0) {
    return `
      <div class="ranking-section">
        <h4>${title}</h4>
        <p class="no-data">无数据</p>
      </div>
    `;
  }

  return `
    <div class="ranking-section">
      <h4>${title}</h4>
      <table class="ranking-table">
        <thead>
          <tr>
            <th>排名</th>
            <th>ID</th>
            <th>绕过次数</th>
            <th>严重</th>
            <th>高危</th>
            <th>中危</th>
            <th>低危</th>
            <th>风险分</th>
          </tr>
        </thead>
        <tbody>
          ${items.slice(0, 10).map((item, idx) => `
            <tr class="${idx < 3 ? 'top-ranked' : ''}">
              <td class="rank">${idx + 1}</td>
              <td class="id">${item.id}</td>
              <td class="count">${item.alertCount}</td>
              <td class="critical">${item.criticalCount}</td>
              <td class="high">${item.highCount}</td>
              <td class="medium">${item.mediumCount}</td>
              <td class="low">${item.lowCount}</td>
              <td class="risk-score">${item.riskScore}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/**
 * 生成完整 HTML 报告
 */
function generateHTML(data: ReportData): string {
  const { summary, generatedAt, trendData } = data;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>床旁扫码用药绕过行为检测报告</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      line-height: 1.6;
      color: #333;
      background: #f5f5f5;
      padding: 20px;
    }

    .container {
      max-width: 1400px;
      margin: 0 auto;
    }

    .header {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 30px;
      border-radius: 10px;
      margin-bottom: 20px;
    }

    .header h1 {
      font-size: 1.8rem;
      margin-bottom: 10px;
    }

    .header .subtitle {
      opacity: 0.9;
      font-size: 0.95rem;
    }

    .summary-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 15px;
      margin-bottom: 20px;
    }

    .summary-card {
      background: white;
      padding: 20px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      text-align: center;
    }

    .summary-card.total {
      border-left: 4px solid #17a2b8;
    }

    .summary-card.critical {
      border-left: 4px solid #dc3545;
    }

    .summary-card.high {
      border-left: 4px solid #fd7e14;
    }

    .summary-card.medium {
      border-left: 4px solid #ffc107;
    }

    .summary-card.low {
      border-left: 4px solid #28a745;
    }

    .summary-card .number {
      font-size: 2.5rem;
      font-weight: bold;
      color: #333;
    }

    .summary-card .label {
      color: #666;
      font-size: 0.9rem;
    }

    .charts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(400px, 1fr));
      gap: 20px;
      margin-bottom: 20px;
    }

    .chart-container {
      background: white;
      padding: 20px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }

    .chart-container h4 {
      margin-bottom: 15px;
      color: #333;
      font-size: 1.1rem;
    }

    .chart-wrapper {
      display: flex;
      align-items: center;
      gap: 20px;
    }

    .pie-chart {
      width: 150px;
      height: 150px;
      flex-shrink: 0;
    }

    .legend {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .legend-item {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
    }

    .legend-color {
      width: 12px;
      height: 12px;
      border-radius: 2px;
    }

    .legend-label {
      flex: 1;
    }

    .legend-value {
      color: #666;
    }

    .bar-chart-wrapper {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .bar-chart {
      width: 100%;
      height: 150px;
    }

    .bar-label {
      font-size: 6px;
      fill: #666;
    }

    .bar-values {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 0.8rem;
    }

    .bar-value-item {
      background: #f0f0f0;
      padding: 4px 8px;
      border-radius: 4px;
    }

    .line-chart-wrapper {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .line-chart {
      width: 100%;
      height: 120px;
    }

    .time-labels {
      display: flex;
      justify-content: space-between;
      font-size: 0.75rem;
      color: #666;
      padding: 0 10px;
    }

    .detail-section {
      background: white;
      padding: 20px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      margin-bottom: 20px;
    }

    .detail-section h3 {
      margin-bottom: 15px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .search-box {
      padding: 8px 12px;
      border: 1px solid #ddd;
      border-radius: 4px;
      font-size: 0.9rem;
      width: 250px;
    }

    .detail-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }

    .detail-table th {
      background: #f8f9fa;
      padding: 12px 8px;
      text-align: left;
      border-bottom: 2px solid #dee2e6;
      cursor: pointer;
      white-space: nowrap;
    }

    .detail-table th:hover {
      background: #e9ecef;
    }

    .detail-table td {
      padding: 10px 8px;
      border-bottom: 1px solid #dee2e6;
    }

    .detail-table tr:hover {
      background: #f8f9fa;
    }

    .severity-critical {
      background: rgba(220, 53, 69, 0.1);
    }

    .severity-high {
      background: rgba(253, 126, 20, 0.1);
    }

    .severity-medium {
      background: rgba(255, 193, 7, 0.1);
    }

    .severity-low {
      background: rgba(40, 167, 69, 0.1);
    }

    .severity-badge {
      padding: 3px 8px;
      border-radius: 4px;
      font-size: 0.75rem;
      font-weight: bold;
    }

    .severity-badge.critical {
      background: #dc3545;
      color: white;
    }

    .severity-badge.high {
      background: #fd7e14;
      color: white;
    }

    .severity-badge.medium {
      background: #ffc107;
      color: #333;
    }

    .severity-badge.low {
      background: #28a745;
      color: white;
    }

    .bypass-type {
      font-family: monospace;
      font-size: 0.8rem;
      background: #e9ecef;
      padding: 2px 6px;
      border-radius: 3px;
    }

    .description {
      max-width: 300px;
      font-size: 0.8rem;
      color: #666;
    }

    .no-data {
      text-align: center;
      color: #999;
      padding: 40px;
    }

    .footer {
      text-align: center;
      color: #666;
      font-size: 0.85rem;
      margin-top: 20px;
    }

    @media print {
      body {
        background: white;
        padding: 0;
      }

      .container {
        max-width: 100%;
      }

      .summary-card, .chart-container, .detail-section {
        box-shadow: none;
        break-inside: avoid;
      }

      .detail-table {
        font-size: 0.75rem;
      }

      .detail-table th, .detail-table td {
        padding: 6px 4px;
      }
    }

    @media (max-width: 768px) {
      .charts-grid {
        grid-template-columns: 1fr;
      }

      .chart-wrapper {
        flex-direction: column;
      }

      .detail-table {
        font-size: 0.75rem;
      }

      .detail-table th, .detail-table td {
        padding: 6px 4px;
      }
    }

    .ranking-section {
      background: white;
      padding: 20px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      margin-bottom: 20px;
    }

    .ranking-section h4 {
      margin-bottom: 15px;
      color: #333;
      font-size: 1.1rem;
    }

    .ranking-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }

    .ranking-table th {
      background: #f8f9fa;
      padding: 10px 8px;
      text-align: left;
      border-bottom: 2px solid #dee2e6;
      font-weight: 600;
    }

    .ranking-table td {
      padding: 10px 8px;
      border-bottom: 1px solid #dee2e6;
    }

    .ranking-table tr.top-ranked {
      background: rgba(255, 193, 7, 0.1);
    }

    .ranking-table tr.top-ranked td.rank {
      font-weight: bold;
      color: #dc3545;
    }

    .ranking-table .rank {
      font-weight: bold;
      text-align: center;
      width: 40px;
    }

    .ranking-table .id {
      font-family: monospace;
    }

    .ranking-table .count {
      text-align: center;
      font-weight: bold;
    }

    .ranking-table .critical {
      text-align: center;
      color: #dc3545;
    }

    .ranking-table .high {
      text-align: center;
      color: #fd7e14;
    }

    .ranking-table .medium {
      text-align: center;
      color: #ffc107;
    }

    .ranking-table .low {
      text-align: center;
      color: #28a745;
    }

    .ranking-table .risk-score {
      text-align: center;
      font-weight: bold;
      background: #f0f0f0;
    }

    .multi-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 10px;
      font-size: 0.75rem;
    }

    .multi-legend-item {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .line-chart.multi-line {
      height: 100px;
    }

    .peak-periods-section {
      background: white;
      padding: 20px;
      border-radius: 8px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      margin-bottom: 20px;
    }

    .peak-periods-section h4 {
      margin-bottom: 15px;
      color: #333;
      font-size: 1.1rem;
    }

    .peak-periods-section .peak-count {
      font-size: 0.85rem;
      color: #666;
      font-weight: normal;
    }

    .peak-cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 12px;
    }

    .peak-card {
      background: #f8f9fa;
      border-radius: 8px;
      padding: 12px;
      text-align: center;
      border-left: 4px solid #ccc;
    }

    .peak-card.severity-critical {
      background: rgba(220, 53, 69, 0.1);
      border-left-color: #dc3545;
    }

    .peak-card.severity-high {
      background: rgba(253, 126, 20, 0.1);
      border-left-color: #fd7e14;
    }

    .peak-card.severity-medium {
      background: rgba(255, 193, 7, 0.1);
      border-left-color: #ffc107;
    }

    .peak-card.severity-low {
      background: rgba(40, 167, 69, 0.1);
      border-left-color: #28a745;
    }

    .peak-time {
      font-size: 1.1rem;
      font-weight: bold;
      color: #333;
      margin-bottom: 8px;
    }

    .peak-count-badge {
      display: inline-block;
      color: white;
      padding: 4px 12px;
      border-radius: 12px;
      font-size: 0.85rem;
      font-weight: bold;
      margin-bottom: 6px;
    }

    .peak-percentage {
      font-size: 0.75rem;
      color: #666;
    }

    .trend-summary {
      display: flex;
      gap: 20px;
      margin-bottom: 15px;
      flex-wrap: wrap;
    }

    .trend-stat {
      background: #f0f0f0;
      padding: 8px 16px;
      border-radius: 6px;
      font-size: 0.85rem;
    }

    .trend-stat strong {
      color: #17a2b8;
    }

    .rankings-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(500px, 1fr));
      gap: 20px;
      margin-bottom: 20px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>床旁扫码用药绕过行为检测报告</h1>
      <div class="subtitle">生成时间: ${generatedAt.toLocaleString('zh-CN')}</div>
    </div>

    <div class="summary-cards">
      <div class="summary-card total">
        <div class="number">${summary.totalAlerts}</div>
        <div class="label">绕过行为总数</div>
      </div>
      <div class="summary-card critical">
        <div class="number">${summary.criticalCount}</div>
        <div class="label">严重 (Critical)</div>
      </div>
      <div class="summary-card high">
        <div class="number">${summary.highCount}</div>
        <div class="label">高危 (High)</div>
      </div>
      <div class="summary-card medium">
        <div class="number">${summary.mediumCount}</div>
        <div class="label">中危 (Medium)</div>
      </div>
      <div class="summary-card low">
        <div class="number">${summary.lowCount}</div>
        <div class="label">低危 (Low)</div>
      </div>
    </div>

    <div class="charts-grid">
      ${generatePieChart(summary.byType, '绕过类型分布')}
      ${generateBarChart(summary.byDepartment, '科室绕过行为分布')}
      ${generateLineChart(summary.timeTrend, '绕过行为时间趋势')}
    </div>

    <!-- 高峰时段分析 -->
    ${generatePeakPeriodsCards(trendData.peakPeriods)}

    <!-- 按类型分类的时间趋势 -->
    <div class="charts-grid">
      ${generateMultiLineChart(trendData.byType || {}, '绕过类型时间趋势（分类型）')}
    </div>

    <!-- 趋势摘要 -->
    <div class="chart-container">
      <h4>趋势摘要</h4>
      <div class="trend-summary">
        <div class="trend-stat">总绕过次数: <strong>${trendData.totalAlerts}</strong></div>
        <div class="trend-stat">每小时平均: <strong>${trendData.averagePerHour}</strong> 次</div>
        <div class="trend-stat">高峰时段最大: <strong>${trendData.maxInSinglePeriod}</strong> 次</div>
        <div class="trend-stat">趋势: <strong>${trendData.trend === 'increasing' ? '上升 ↑' : trendData.trend === 'decreasing' ? '下降 ↓' : trendData.trend === 'fluctuating' ? '波动 ~' : '稳定 —'}</strong></div>
      </div>
    </div>

    <div class="rankings-grid">
      ${generateRankingTable(data.nurseRanking, '护士绕过行为排行榜')}
      ${generateRankingTable(data.deptRanking, '科室绕过行为排行榜')}
    </div>

    <div class="detail-section">
      <h3>
        <span>绕过行为明细</span>
        <input type="text" class="search-box" id="searchBox" placeholder="搜索记录...">
      </h3>
      ${generateDetailTable(data.alerts)}
    </div>

    <div class="footer">
      <p>床旁扫码用药绕过行为检测系统 v1.0.0</p>
      <p>本报告由系统自动生成，仅供参考</p>
    </div>
  </div>

  <script>
    // 表格搜索功能
    document.getElementById('searchBox').addEventListener('input', function(e) {
      const searchText = e.target.value.toLowerCase();
      const rows = document.querySelectorAll('#detailTable tbody tr');

      rows.forEach(row => {
        const text = row.textContent.toLowerCase();
        row.style.display = text.includes(searchText) ? '' : 'none';
      });
    });

    // 表格排序功能
    document.querySelectorAll('#detailTable th[data-sort]').forEach(th => {
      th.addEventListener('click', function() {
        const sortKey = this.dataset.sort;
        const table = document.getElementById('detailTable');
        const tbody = table.querySelector('tbody');
        const rows = Array.from(tbody.querySelectorAll('tr'));

        const isAsc = this.classList.contains('sort-asc');
        document.querySelectorAll('#detailTable th').forEach(h => h.classList.remove('sort-asc', 'sort-desc'));

        rows.sort((a, b) => {
          const aVal = a.querySelector(\`td:nth-child(\${th.cellIndex + 1})\`).textContent;
          const bVal = b.querySelector(\`td:nth-child(\${th.cellIndex + 1})\`).textContent;

          if (aVal < bVal) return isAsc ? -1 : 1;
          if (aVal > bVal) return isAsc ? 1 : -1;
          return 0;
        });

        this.classList.add(isAsc ? 'sort-desc' : 'sort-asc');
        rows.forEach(row => tbody.appendChild(row));
      });
    });
  </script>
</body>
</html>`;
}

/**
 * 生成 HTML 报告
 * @param alerts 绕过告警数组
 * @param records 用药执行记录数组
 * @param outputPath 输出文件路径
 * @param nurseRanking 护士排行榜数据
 * @param deptRanking 科室排行榜数据
 */
export function generateReport(
  alerts: BypassAlert[],
  records: MedicationAdministrationRecord[],
  outputPath: string,
  nurseRanking: RankedItem[] = [],
  deptRanking: RankedItem[] = []
): void {
  // 生成摘要
  const summary = generateSummary(alerts, records);

  // 生成时间趋势数据
  const trendData = generateTrendData(alerts);

  // 构建报告数据
  const reportData: ReportData = {
    alerts,
    records,
    generatedAt: new Date(),
    summary,
    nurseRanking,
    deptRanking,
    trendData
  };

  // 生成 HTML
  const html = generateHTML(reportData);

  // 确保输出目录存在
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // 写入文件
  fs.writeFileSync(outputPath, html, 'utf-8');
}

export { generateSummary };
