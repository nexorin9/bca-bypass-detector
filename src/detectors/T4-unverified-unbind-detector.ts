/**
 * T4 未验证解除绑定绕过检测器
 * 检测在 VERIFIED 阶段之前出现 ADMINISTERED 的记录
 * 识别未经完整验证就执行给药的绕过模式
 */

import { ScanEvent, BypassAlert, Config, ScanPhase } from '../data/types.js';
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
 * 获取配置的 VERIFIED -> ADMINISTERED 最小时间窗口
 */
function getMinVerifiedToAdministeredWindow(config: Config): number {
  return config.timeWindow.verifiedToAdministered?.minMs ?? 3000;
}

/**
 * T4 未验证解除绑定绕过检测
 * 检测 ADMINISTERED 阶段出现时，前序 VERIFIED 阶段缺失或时间间隔异常
 *
 * @param events 事件序列（按时间排序）
 * @param config 配置
 * @returns 绕过告警数组
 */
export function detect(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) =>
    a.timestamp.getTime() - b.timestamp.getTime()
  );

  for (let i = 0; i < sortedEvents.length; i++) {
    const event = sortedEvents[i];

    if (event.phase === ScanPhase.ADMINISTERED) {
      // 检查是否存在 VERIFIED 阶段（在前面的事件中）
      const verifiedEvent = sortedEvents.slice(0, i).find(e => e.phase === ScanPhase.VERIFIED);
      const hasVerified = !!verifiedEvent;

      // 计算从 VERIFIED 到 ADMINISTERED 的时间间隔
      const timeSinceVerified = verifiedEvent
        ? event.timestamp.getTime() - verifiedEvent.timestamp.getTime()
        : Infinity;

      const minWindow = getMinVerifiedToAdministeredWindow(config);

      if (!hasVerified) {
        // 情况1：完全没有 VERIFIED 阶段（最严重的绕过）
        alerts.push({
          alertId: generateAlertId(),
          recordId: event.recordId,
          nurseId: extractNurseId(event.scannerId),
          patientId: 'UNKNOWN',
          drugCode: 'UNKNOWN',
          bypassType: BypassType.T4_UNVERIFIED_UNBIND,
          severity: 'critical',
          description: `未验证执行：给药操作（${event.phase}）出现前无核对验证（${ScanPhase.VERIFIED}）阶段`,
          detectedAt: new Date()
        });
      } else if (timeSinceVerified < minWindow) {
        // 情况2：VERIFIED 存在但时间间隔异常（形式上验证但实际未留足核对时间）
        alerts.push({
          alertId: generateAlertId(),
          recordId: event.recordId,
          nurseId: extractNurseId(event.scannerId),
          patientId: 'UNKNOWN',
          drugCode: 'UNKNOWN',
          bypassType: BypassType.T4_UNVERIFIED_UNBIND,
          severity: 'high',
          description: `验证时间异常：核对验证与给药执行间隔仅 ${timeSinceVerified}ms（正常应 >= ${minWindow}ms）`,
          detectedAt: new Date()
        });
      }
    }
  }

  // 去重：同一 recordId + T4 只保留一个
  return deduplicateAlerts(alerts);
}

/**
 * 去重告警
 */
function deduplicateAlerts(alerts: BypassAlert[]): BypassAlert[] {
  const uniqueMap = new Map<string, BypassAlert>();
  for (const alert of alerts) {
    const key = `${alert.recordId}-${alert.bypassType}`;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, alert);
    } else {
      // 保留更严重的
      const severityOrder: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };
      const existing = uniqueMap.get(key)!;
      if (severityOrder[alert.severity] > severityOrder[existing.severity]) {
        uniqueMap.set(key, alert);
      }
    }
  }
  return Array.from(uniqueMap.values());
}

/**
 * 检测单条记录的未验证解除绑定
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
