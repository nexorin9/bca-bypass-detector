/**
 * T3 批量快速执行绕过检测器
 * 检测同一护士在短时间内连续执行多个异常快速操作的记录
 * 识别批量绕过模式
 */

import { ScanEvent, BypassAlert, Config } from '../data/types.js';
import { BypassType } from './rules-registry.js';

/**
 * 生成唯一告警ID
 */
function generateAlertId(): string {
  return `ALT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

/**
 * 从 scannerId 提取护士ID
 */
function extractNurseId(scannerId: string): string {
  if (!scannerId) return 'UNKNOWN';
  const parts = scannerId.split('-');
  return parts[0] || 'UNKNOWN';
}

/**
 * 批量检测时间窗口（毫秒）- 5分钟
 */
const BATCH_WINDOW_MS = 5 * 60 * 1000;

/**
 * T3 批量快速执行绕过检测
 * 检测同一护士在短时间窗口内连续执行多个异常快速操作
 *
 * @param events 事件序列
 * @param config 配置
 * @returns 绕过告警数组
 */
export function detect(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];

  // 按护士ID分组
  const eventsByNurse = new Map<string, ScanEvent[]>();
  for (const event of events) {
    const nurseId = extractNurseId(event.scannerId);
    if (!eventsByNurse.has(nurseId)) {
      eventsByNurse.set(nurseId, []);
    }
    eventsByNurse.get(nurseId)!.push(event);
  }

  // 对每个护士检测批量绕过
  for (const [nurseId, nurseEvents] of eventsByNurse) {
    const sortedEvents = [...nurseEvents].sort(
      (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
    );

    // 滑动窗口检测
    for (let i = 0; i < sortedEvents.length; i++) {
      const windowStart = sortedEvents[i].timestamp.getTime();
      const windowEnd = windowStart + BATCH_WINDOW_MS;

      // 统计该时间窗口内的快速执行事件
      const fastEvents: ScanEvent[] = [];
      for (let j = i; j < sortedEvents.length; j++) {
        if (sortedEvents[j].timestamp.getTime() <= windowEnd) {
          // 判断是否为快速执行（durationMs < 高危阈值）
          if (sortedEvents[j].durationMs < config.severityThresholds.shortWindowHigh) {
            fastEvents.push(sortedEvents[j]);
          }
        } else {
          break;
        }
      }

      // 如果超过阈值，生成告警
      if (fastEvents.length > config.batchThreshold) {
        alerts.push({
          alertId: generateAlertId(),
          recordId: fastEvents[0].recordId,
          nurseId,
          patientId: 'UNKNOWN',
          drugCode: 'UNKNOWN',
          bypassType: BypassType.T3_BATCH_OVERRIDE,
          severity: 'critical',
          description: `批量快速执行：护士 ${nurseId} 在5分钟内连续 ${fastEvents.length} 次异常快速操作（阈值：${config.batchThreshold}）`,
          detectedAt: new Date()
        });
      }
    }
  }

  // 去重：同一护士在相邻窗口的告警去重
  return deduplicateAlerts(alerts);
}

/**
 * 去重告警（同一护士 + 同一绕过类型只保留一个）
 */
function deduplicateAlerts(alerts: BypassAlert[]): BypassAlert[] {
  const uniqueMap = new Map<string, BypassAlert>();
  for (const alert of alerts) {
    const key = `${alert.nurseId}-${alert.bypassType}`;
    // 保留更严重的或第一个
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, alert);
    } else {
      const existing = uniqueMap.get(key)!;
      const severityOrder = { low: 0, medium: 1, high: 2, critical: 3 };
      if (severityOrder[alert.severity] > severityOrder[existing.severity]) {
        uniqueMap.set(key, alert);
      }
    }
  }
  return Array.from(uniqueMap.values());
}

/**
 * 检测单条记录的批量绕过
 */
export function detectRecord(
  recordId: string,
  events: ScanEvent[],
  config: Config
): BypassAlert[] {
  // 过滤出属于该记录的事件
  const recordEvents = events.filter(e => e.recordId === recordId);
  return detect(recordEvents, config);
}
