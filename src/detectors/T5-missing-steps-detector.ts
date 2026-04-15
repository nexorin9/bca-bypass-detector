/**
 * T5 缺失步骤绕过检测器
 * 检测 ScanEvent 序列中缺失中间步骤的记录
 * 识别跳步（如从 WAITING 直接跳到 ADMINISTERED）的绕过模式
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
 * 检查是否存在跳步模式
 * @returns 跳步的阶段对数组
 */
function findSkipPatterns(events: ScanEvent[], requiredPhases: ScanPhase[]): { from: ScanPhase; to: ScanPhase }[] {
  const skips: { from: ScanPhase; to: ScanPhase }[] = [];
  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  // 获取所有出现的阶段的索引
  const phaseIndices = new Map<ScanPhase, number>();
  requiredPhases.forEach((phase, idx) => phaseIndices.set(phase, idx));

  for (let i = 0; i < sortedEvents.length; i++) {
    const currentPhase = sortedEvents[i].phase;
    const currentIdx = phaseIndices.get(currentPhase);

    if (currentIdx === undefined) continue;

    // 检查后续事件是否有本应出现的中间阶段
    for (let j = i + 1; j < sortedEvents.length; j++) {
      const laterPhase = sortedEvents[j].phase;
      const laterIdx = phaseIndices.get(laterPhase);

      if (laterIdx === undefined) continue;

      // 如果跳过了中间阶段（索引差 > 1）
      if (laterIdx - currentIdx > 1) {
        // 确认中间阶段确实没有出现过
        const missingPhases = requiredPhases.slice(currentIdx + 1, laterIdx);
        const hasAllMissing = missingPhases.every(mp =>
          !sortedEvents.some(e => e.phase === mp)
        );

        if (hasAllMissing) {
          skips.push({ from: currentPhase, to: laterPhase });
        }
      }
    }
  }

  return skips;
}

/**
 * 获取必填阶段序列
 */
function getRequiredPhases(): ScanPhase[] {
  return [
    ScanPhase.WAITING,
    ScanPhase.PATIENT_SCANNED,
    ScanPhase.DRUG_SCANNED,
    ScanPhase.VERIFIED,
    ScanPhase.ADMINISTERED,
    ScanPhase.COMPLETED
  ];
}

/**
 * 检测缺失步骤
 * @param events 事件序列（按时间排序）
 * @param config 配置
 * @returns 绕过告警数组
 */
export function detect(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) =>
    a.timestamp.getTime() - b.timestamp.getTime()
  );

  if (sortedEvents.length === 0) {
    return alerts;
  }

  const requiredPhases = getRequiredPhases();

  // 获取所有出现的阶段
  const presentPhases = new Set(sortedEvents.map(e => e.phase));

  // 检查必填阶段是否全部出现
  // 核心必填：WAITING, PATIENT_SCANNED, DRUG_SCANNED（这三步是床旁用药的最小闭环）
  const coreRequiredPhases = [
    ScanPhase.WAITING,
    ScanPhase.PATIENT_SCANNED,
    ScanPhase.DRUG_SCANNED
  ];

  const missingCorePhases: ScanPhase[] = [];
  for (const required of coreRequiredPhases) {
    if (!presentPhases.has(required)) {
      missingCorePhases.push(required);
    }
  }

  // 检测跳步模式
  const skipPatterns = findSkipPatterns(sortedEvents, requiredPhases);

  // 如果有缺失核心阶段或跳步，生成告警
  if (missingCorePhases.length > 0 || skipPatterns.length > 0) {
    const firstEvent = sortedEvents[0];

    // 根据缺失的严重程度计算严重度
    let severity: 'low' | 'medium' | 'high' | 'critical' = 'high';

    // 完全没有 PATIENT_SCANNED 或 DRUG_SCANNED 是最严重的
    if (!presentPhases.has(ScanPhase.PATIENT_SCANNED) || !presentPhases.has(ScanPhase.DRUG_SCANNED)) {
      severity = 'critical';
    } else if (missingCorePhases.length > 0) {
      severity = 'high';
    } else {
      severity = 'medium';
    }

    // 构建描述信息
    let description = '';
    if (missingCorePhases.length > 0) {
      description = `缺失步骤：缺少 ${missingCorePhases.map(p => ScanPhase[p]).join(', ')}`;
    }
    if (skipPatterns.length > 0) {
      if (description) description += '；';
      description += `检测到跳步行为：${skipPatterns.map(s => `${s.from} → ${s.to}`).join(', ')}`;
    }

    alerts.push({
      alertId: generateAlertId(),
      recordId: firstEvent.recordId,
      nurseId: extractNurseId(firstEvent.scannerId),
      patientId: 'UNKNOWN',
      drugCode: 'UNKNOWN',
      bypassType: BypassType.T5_MISSING_STEPS,
      severity,
      description,
      detectedAt: new Date()
    });
  }

  // 去重：同一 recordId + T5 只保留一个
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
 * 检测单条记录的缺失步骤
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