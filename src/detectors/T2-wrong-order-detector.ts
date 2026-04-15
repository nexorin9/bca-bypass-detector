/**
 * T2 顺序颠倒绕过检测器
 * 检测状态转换顺序不符合预期的记录
 * 识别如 PATIENT_SCANNED 之前出现 DRUG_SCANNED 等非法顺序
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
 * 预期阶段顺序
 */
const EXPECTED_ORDER: ScanPhase[] = [
  ScanPhase.WAITING,
  ScanPhase.PATIENT_SCANNED,
  ScanPhase.DRUG_SCANNED,
  ScanPhase.VERIFIED,
  ScanPhase.ADMINISTERED,
  ScanPhase.COMPLETED
];

/**
 * T2 顺序颠倒绕过检测
 * 检测状态转换顺序不符合预期的情况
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
    const currentIdx = EXPECTED_ORDER.indexOf(event.phase);

    // 跳过不在预期顺序中的阶段
    if (currentIdx === -1) continue;

    // 检查后续事件中是否有本应先发生的阶段（即顺序颠倒）
    for (let j = i + 1; j < sortedEvents.length; j++) {
      const laterEvent = sortedEvents[j];
      const laterIdx = EXPECTED_ORDER.indexOf(laterEvent.phase);

      // 如果后续事件在预期顺序中更早出现，说明顺序颠倒
      if (laterIdx !== -1 && currentIdx > laterIdx) {
        // 检查是否有中间事件填补了正确顺序
        const hasIntermediateCorrect = sortedEvents.slice(i + 1, j).some(e => {
          const eIdx = EXPECTED_ORDER.indexOf(e.phase);
          return eIdx > currentIdx && eIdx < laterIdx;
        });

        // 如果没有中间事件填补，则为顺序颠倒
        if (!hasIntermediateCorrect) {
          alerts.push({
            alertId: generateAlertId(),
            recordId: event.recordId,
            nurseId: extractNurseId(event.scannerId),
            patientId: 'UNKNOWN',
            drugCode: 'UNKNOWN',
            bypassType: BypassType.T2_WRONG_ORDER,
            severity: 'high',
            description: `阶段顺序颠倒：${event.phase} 发生于 ${laterEvent.phase} 之后`,
            detectedAt: new Date()
          });
          // 只记录一次，避免重复
          break;
        }
      }
    }
  }

  // 去重：同一recordId只保留一个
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
    }
  }
  return Array.from(uniqueMap.values());
}

/**
 * 检测单条记录的顺序颠倒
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
