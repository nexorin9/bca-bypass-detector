/**
 * T1 短时间窗口绕过检测器
 * 检测任意状态转换时间 < 配置阈值的记录
 * 识别「扫码后立即给药」的绕过模式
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
 * 获取两个阶段之间配置的最小时间窗口
 */
function getMinWindow(config: Config, fromPhase: ScanPhase, toPhase: ScanPhase): number {
  // 建立阶段到配置键的映射
  const keyMap: Record<string, keyof Config['timeWindow']> = {
    [`${ScanPhase.WAITING}->${ScanPhase.PATIENT_SCANNED}`]: 'waitingToPatientScanned',
    [`${ScanPhase.PATIENT_SCANNED}->${ScanPhase.DRUG_SCANNED}`]: 'patientScannedToDrugScanned',
    [`${ScanPhase.DRUG_SCANNED}->${ScanPhase.VERIFIED}`]: 'drugScannedToVerified',
    [`${ScanPhase.VERIFIED}->${ScanPhase.ADMINISTERED}`]: 'verifiedToAdministered',
    [`${ScanPhase.ADMINISTERED}->${ScanPhase.COMPLETED}`]: 'administeredToCompleted'
  };

  const key = `${fromPhase}->${toPhase}`;
  const configKey = keyMap[key];

  if (configKey && config.timeWindow[configKey]) {
    return config.timeWindow[configKey].minMs;
  }

  // 默认最小值
  return 3000;
}

/**
 * 根据跨越阶段数计算严重度
 */
function calculateSeverity(durationMs: number, config: Config): 'low' | 'medium' | 'high' | 'critical' {
  if (durationMs < config.severityThresholds.shortWindowCritical) {
    return 'critical';
  }
  if (durationMs < config.severityThresholds.shortWindowHigh) {
    return 'high';
  }
  return 'medium';
}

/**
 * T1 短时间窗口绕过检测
 * 检测任意状态转换时间 < 配置阈值的记录
 *
 * @param events 事件序列（按时间排序）
 * @param config 配置
 * @returns 绕过告警数组
 */
export function detect(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];

  // 按时间排序
  const sortedEvents = [...events].sort((a, b) =>
    a.timestamp.getTime() - b.timestamp.getTime()
  );

  for (let i = 1; i < sortedEvents.length; i++) {
    const prevEvent = sortedEvents[i - 1];
    const currEvent = sortedEvents[i];
    const minWindow = getMinWindow(config, prevEvent.phase, currEvent.phase);

    // 检测时间窗口过短
    if (currEvent.durationMs < minWindow) {
      const severity = calculateSeverity(currEvent.durationMs, config);

      alerts.push({
        alertId: generateAlertId(),
        recordId: currEvent.recordId,
        nurseId: extractNurseId(currEvent.scannerId),
        patientId: 'UNKNOWN',
        drugCode: 'UNKNOWN',
        bypassType: BypassType.T1_SHORT_WINDOW,
        severity,
        description: `阶段转换过快：${prevEvent.phase} → ${currEvent.phase}，耗时 ${currEvent.durationMs}ms（阈值：${minWindow}ms）`,
        detectedAt: new Date()
      });
    }
  }

  return alerts;
}

/**
 * 从 scannerId 提取护士ID
 */
function extractNurseId(scannerId: string): string {
  // scannerId 格式可能是 "N001-SCANNER-01" 或类似格式
  if (!scannerId) return 'UNKNOWN';

  const parts = scannerId.split('-');
  return parts[0] || 'UNKNOWN';
}

/**
 * 检测单条记录的时间窗口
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

