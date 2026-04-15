/**
 * 时间趋势分析器
 * 按小时/天聚合绕过行为数量，按类型分类，支持高峰时段识别
 */

import { BypassAlert } from '../data/types.js';

// 绕过类型
export type BypassType = string;

// 时间粒度
export type TimeGranularity = 'hour' | 'day';

// 单个时间点数据
export interface TimePoint {
  timeLabel: string;    // 时间标签 (如 "08:00" 或 "2024-01-15")
  timestamp: Date;      // 时间戳（用于排序）
  total: number;        // 总绕过次数
  byType: Record<string, number>; // 按类型分类
}

// 高峰时段
export interface PeakPeriod {
  timeLabel: string;    // 高峰时段标签
  count: number;        // 绕过次数
  percentage: number;    // 占总绕过次数的百分比
  severity: 'low' | 'medium' | 'high' | 'critical'; // 高峰严重度
}

// 时间趋势分析结果
export interface TimeTrendResult {
  timePoints: TimePoint[];      // 时间序列数据
  peakPeriods: PeakPeriod[];    // 高峰时段列表
  peakHours: string[];          // 高峰小时标签数组
  totalAlerts: number;          // 总绕过次数
  averagePerHour: number;       // 每小时平均绕过次数
  maxInSinglePeriod: number;    // 单个时段最大绕过次数
  trend: 'increasing' | 'decreasing' | 'stable' | 'fluctuating'; // 整体趋势
}

/**
 * 按时间粒度获取时间标签
 */
function getTimeLabel(date: Date, granularity: TimeGranularity): string {
  if (granularity === 'hour') {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  } else {
    return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  }
}

/**
 * 获取时间戳（按粒度取整）
 */
function getTimeKey(date: Date, granularity: TimeGranularity): number {
  const d = new Date(date);
  if (granularity === 'hour') {
    d.setMinutes(0, 0, 0);
  } else {
    d.setHours(0, 0, 0, 0);
  }
  return d.getTime();
}

/**
 * 统计某个时间点的严重度分布
 */
function getSeverityForTimePoint(alerts: BypassAlert[]): Record<string, number> {
  const result: Record<string, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0
  };
  for (const alert of alerts) {
    result[alert.severity] = (result[alert.severity] || 0) + 1;
  }
  return result;
}

/**
 * 计算高峰时段
 * 规则：超过平均值 + 1个标准差 视为高峰时段
 */
function calculatePeakPeriods(timePoints: TimePoint[], totalAlerts: number): PeakPeriod[] {
  if (timePoints.length === 0) return [];

  // 计算平均值和标准差
  const counts = timePoints.map(p => p.total);
  const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
  const variance = counts.reduce((sum, c) => sum + Math.pow(c - avg, 2), 0) / counts.length;
  const stdDev = Math.sqrt(variance);

  // 高峰阈值：平均值 + 0.5个标准差（降低阈值以识别更多高峰）
  const peakThreshold = avg + 0.5 * stdDev;

  // 识别高峰时段
  const peakPeriods: PeakPeriod[] = [];
  for (const point of timePoints) {
    if (point.total >= peakThreshold) {
      // 确定严重度
      let severity: 'low' | 'medium' | 'high' | 'critical' = 'low';
      if (point.total >= avg + 2 * stdDev) {
        severity = 'critical';
      } else if (point.total >= avg + 1.5 * stdDev) {
        severity = 'high';
      } else if (point.total >= avg + stdDev) {
        severity = 'medium';
      }

      peakPeriods.push({
        timeLabel: point.timeLabel,
        count: point.total,
        percentage: totalAlerts > 0 ? (point.total / totalAlerts) * 100 : 0,
        severity
      });
    }
  }

  return peakPeriods.sort((a, b) => b.count - a.count);
}

/**
 * 判断整体趋势
 */
function calculateTrend(timePoints: TimePoint[]): 'increasing' | 'decreasing' | 'stable' | 'fluctuating' {
  if (timePoints.length < 3) return 'stable';

  // 简单线性回归斜率
  const n = timePoints.length;
  const xSum = (n * (n - 1)) / 2;
  const ySum = timePoints.reduce((sum, p) => sum + p.total, 0);
  const xySum = timePoints.reduce((sum, p, i) => sum + i * p.total, 0);
  const xxSum = (n * (n - 1) * (2 * n - 1)) / 6;

  const slope = (n * xySum - xSum * ySum) / (n * xxSum - xSum * xSum);
  const avg = ySum / n;

  // 计算变异系数
  const variance = timePoints.reduce((sum, p) => sum + Math.pow(p.total - avg, 2), 0) / n;
  const cv = Math.sqrt(variance) / avg;

  if (cv < 0.2) return 'stable';
  if (slope > 0.1) return 'increasing';
  if (slope < -0.1) return 'decreasing';
  return 'fluctuating';
}

/**
 * 分析时间趋势
 * @param alerts 绕过告警数组
 * @param granularity 时间粒度 ('hour' | 'day')
 * @returns 时间趋势分析结果
 */
export function analyzeTimeTrend(alerts: BypassAlert[], granularity: TimeGranularity = 'hour'): TimeTrendResult {
  if (alerts.length === 0) {
    return {
      timePoints: [],
      peakPeriods: [],
      peakHours: [],
      totalAlerts: 0,
      averagePerHour: 0,
      maxInSinglePeriod: 0,
      trend: 'stable'
    };
  }

  // 按时间分组
  const timeMap = new Map<number, BypassAlert[]>();

  for (const alert of alerts) {
    const timeKey = getTimeKey(new Date(alert.detectedAt), granularity);
    const existing = timeMap.get(timeKey);
    if (existing) {
      existing.push(alert);
    } else {
      timeMap.set(timeKey, [alert]);
    }
  }

  // 构建时间序列
  const timePoints: TimePoint[] = [];
  for (const [timeKey, alertGroup] of timeMap) {
    const date = new Date(timeKey);
    const timeLabel = getTimeLabel(date, granularity);
    const byType: Record<string, number> = {};

    for (const alert of alertGroup) {
      byType[alert.bypassType] = (byType[alert.bypassType] || 0) + 1;
    }

    timePoints.push({
      timeLabel,
      timestamp: date,
      total: alertGroup.length,
      byType
    });
  }

  // 按时间排序
  timePoints.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  const totalAlerts = alerts.length;
  const averagePerHour = timePoints.length > 0 ? totalAlerts / timePoints.length : 0;
  const maxInSinglePeriod = timePoints.length > 0 ? Math.max(...timePoints.map(p => p.total)) : 0;

  // 计算高峰时段
  const peakPeriods = calculatePeakPeriods(timePoints, totalAlerts);
  const peakHours = peakPeriods.map(p => p.timeLabel);

  // 计算整体趋势
  const trend = calculateTrend(timePoints);

  return {
    timePoints,
    peakPeriods,
    peakHours,
    totalAlerts,
    averagePerHour: Math.round(averagePerHour * 100) / 100,
    maxInSinglePeriod,
    trend
  };
}

/**
 * 获取所有绕过类型
 */
export function getAllBypassTypes(alerts: BypassAlert[]): string[] {
  const types = new Set<string>();
  for (const alert of alerts) {
    types.add(alert.bypassType);
  }
  return Array.from(types);
}

/**
 * 按绕过类型获取趋势数据（用于多线图）
 */
export function getTrendByType(alerts: BypassAlert[], granularity: TimeGranularity = 'hour'): Record<string, TimePoint[]> {
  const result: Record<string, TimePoint[]> = {};
  const types = getAllBypassTypes(alerts);

  for (const type of types) {
    const typeAlerts = alerts.filter(a => a.bypassType === type);
    const trend = analyzeTimeTrend(typeAlerts, granularity);
    result[type] = trend.timePoints;
  }

  return result;
}

/**
 * 导出为可序列化的格式（用于报告）
 */
export interface SerializableTrendResult {
  timePoints: TimePoint[];
  peakPeriods: PeakPeriod[];
  peakHours: string[];
  totalAlerts: number;
  averagePerHour: number;
  maxInSinglePeriod: number;
  trend: string;
  byType: Record<string, TimePoint[]>;
}

export function serializeTrendResult(result: TimeTrendResult, alerts: BypassAlert[], granularity: TimeGranularity = 'hour'): SerializableTrendResult {
  return {
    ...result,
    trend: result.trend,
    byType: getTrendByType(alerts, granularity)
  };
}