/**
 * 绕过类型定义与规则注册表
 * 定义所有绕过检测类型及其检测函数
 */

import { ScanEvent, BypassAlert, Config, ScanPhase } from '../data/types.js';
import { DEFAULT_CONFIG } from '../data/types.js';

// 绕过类型枚举
export enum BypassType {
  T1_SHORT_WINDOW = 'T1_SHORT_WINDOW',           // 短时间窗口绕过
  T2_WRONG_ORDER = 'T2_WRONG_ORDER',             // 顺序颠倒绕过
  T3_BATCH_OVERRIDE = 'T3_BATCH_OVERRIDE',        // 批量快速执行绕过
  T4_UNVERIFIED_UNBIND = 'T4_UNVERIFIED_UNBIND', // 未验证解除绑定绕过
  T5_MISSING_STEPS = 'T5_MISSING_STEPS'           // 缺失步骤绕过
}

// 绕过规则接口
export interface BypassRule {
  type: BypassType;
  name: string;
  description: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  detect: (events: ScanEvent[], config: Config) => BypassAlert[];
}

// 生成唯一告警ID
function generateAlertId(): string {
  return `ALT-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
}

// 获取配置的时间窗口最小值
function getMinWindow(config: Config, fromPhase: ScanPhase, toPhase: ScanPhase): number {
  const key = `${ScanPhase[fromPhase].toLowerCase()}To${ScanPhase[toPhase].charAt(0)}${ScanPhase[toPhase].slice(1).toLowerCase()}` as keyof Config['timeWindow'];
  const timeWindow = config.timeWindow as Record<string, { minMs: number }>;
  return timeWindow[key]?.minMs ?? DEFAULT_CONFIG.timeWindow.waitingToPatientScanned.minMs;
}

// T1: 短时间窗口绕过检测
// 检测任意状态转换时间 < 配置阈值的记录
function detectT1ShortWindow(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  for (let i = 1; i < sortedEvents.length; i++) {
    const prevEvent = sortedEvents[i - 1];
    const currEvent = sortedEvents[i];
    const minWindow = getMinWindow(config, prevEvent.phase, currEvent.phase);

    if (currEvent.durationMs < minWindow) {
      // 根据跨越阶段数计算严重度
      const severity = currEvent.durationMs < config.severityThresholds.shortWindowCritical
        ? 'critical'
        : currEvent.durationMs < config.severityThresholds.shortWindowHigh
          ? 'high'
          : 'medium';

      alerts.push({
        alertId: generateAlertId(),
        recordId: currEvent.recordId,
        nurseId: prevEvent.scannerId.split('-')[0] || 'UNKNOWN',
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

// T2: 顺序颠倒绕过检测
// 检测状态转换顺序不符合预期的情况
function detectT2WrongOrder(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  // 预期顺序
  const expectedOrder: ScanPhase[] = [
    ScanPhase.WAITING,
    ScanPhase.PATIENT_SCANNED,
    ScanPhase.DRUG_SCANNED,
    ScanPhase.VERIFIED,
    ScanPhase.ADMINISTERED,
    ScanPhase.COMPLETED
  ];

  for (let i = 0; i < sortedEvents.length; i++) {
    const event = sortedEvents[i];

    // 检查是否在后续事件中出现了本应先发生的阶段
    for (let j = i + 1; j < sortedEvents.length; j++) {
      const laterEvent = sortedEvents[j];
      const currentIdx = expectedOrder.indexOf(event.phase);
      const laterIdx = expectedOrder.indexOf(laterEvent.phase);

      // 如果当前事件在顺序上本应晚于后续事件，则为顺序颠倒
      if (currentIdx > laterIdx && laterIdx !== -1) {
        // 检查是否有更早的正确顺序事件存在
        const hasIntermediateCorrect = sortedEvents.slice(i + 1, j).some(e => {
          const eIdx = expectedOrder.indexOf(e.phase);
          return eIdx > currentIdx && eIdx < laterIdx;
        });

        if (!hasIntermediateCorrect) {
          alerts.push({
            alertId: generateAlertId(),
            recordId: event.recordId,
            nurseId: event.scannerId.split('-')[0] || 'UNKNOWN',
            patientId: 'UNKNOWN',
            drugCode: 'UNKNOWN',
            bypassType: BypassType.T2_WRONG_ORDER,
            severity: 'high',
            description: `阶段顺序颠倒：${event.phase} 发生于 ${laterEvent.phase} 之后`,
            detectedAt: new Date()
          });
        }
      }
    }
  }

  // 去重：同一recordId只保留一个
  const uniqueAlerts = alerts.reduce((acc, alert) => {
    const key = `${alert.recordId}-${alert.bypassType}`;
    if (!acc.has(key)) {
      acc.set(key, alert);
    }
    return acc;
  }, new Map<string, BypassAlert>());

  return Array.from(uniqueAlerts.values());
}

// T3: 批量快速执行绕过检测
// 检测同一护士在短时间内连续执行多个异常快速操作
function detectT3BatchOverride(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const eventsByNurse = new Map<string, ScanEvent[]>();

  // 按护士ID分组
  for (const event of events) {
    const nurseId = event.scannerId.split('-')[0] || 'UNKNOWN';
    if (!eventsByNurse.has(nurseId)) {
      eventsByNurse.set(nurseId, []);
    }
    eventsByNurse.get(nurseId)!.push(event);
  }

  const BATCH_WINDOW_MS = 5 * 60 * 1000; // 5分钟时间窗口

  for (const [nurseId, nurseEvents] of eventsByNurse) {
    const sortedEvents = [...nurseEvents].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    for (let i = 0; i < sortedEvents.length; i++) {
      const windowStart = sortedEvents[i].timestamp.getTime();
      const windowEnd = windowStart + BATCH_WINDOW_MS;

      // 统计该时间窗口内的快速执行事件
      const fastEvents: ScanEvent[] = [];
      for (let j = i; j < sortedEvents.length; j++) {
        if (sortedEvents[j].timestamp.getTime() <= windowEnd) {
          // 判断是否为快速执行（durationMs < 阈值）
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

  return alerts;
}

// T4: 未验证解除绑定绕过检测
// 检测在 VERIFIED 阶段之前出现 ADMINISTERED 的记录
function detectT4UnverifiedUnbind(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  for (let i = 0; i < sortedEvents.length; i++) {
    const event = sortedEvents[i];

    if (event.phase === ScanPhase.ADMINISTERED) {
      // 检查是否存在 VERIFIED 阶段
      const hasVerified = sortedEvents.slice(0, i).some(e => e.phase === ScanPhase.VERIFIED);

      // 检查 VERIFIED 是否在合理时间范围内
      const verifiedEvent = sortedEvents.slice(0, i).find(e => e.phase === ScanPhase.VERIFIED);
      const timeSinceVerified = verifiedEvent
        ? event.timestamp.getTime() - verifiedEvent.timestamp.getTime()
        : Infinity;

      const minWindow = getMinWindow(config, ScanPhase.VERIFIED, ScanPhase.ADMINISTERED);

      if (!hasVerified || timeSinceVerified < minWindow) {
        alerts.push({
          alertId: generateAlertId(),
          recordId: event.recordId,
          nurseId: event.scannerId.split('-')[0] || 'UNKNOWN',
          patientId: 'UNKNOWN',
          drugCode: 'UNKNOWN',
          bypassType: BypassType.T4_UNVERIFIED_UNBIND,
          severity: 'critical',
          description: !hasVerified
            ? `未验证执行：给药操作（${event.phase}）出现前无核对验证（${ScanPhase.VERIFIED}）阶段`
            : `验证时间异常：核对验证与给药执行间隔仅 ${timeSinceVerified}ms（正常应 >= ${minWindow}ms）`,
          detectedAt: new Date()
        });
      }
    }
  }

  return alerts;
}

// T5: 缺失步骤绕过检测
// 检测 ScanEvent 序列中缺失中间步骤的记录
function detectT5MissingSteps(events: ScanEvent[], config: Config): BypassAlert[] {
  const alerts: BypassAlert[] = [];
  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  // 必填步骤序列
  const requiredPhases = [
    ScanPhase.WAITING,
    ScanPhase.PATIENT_SCANNED,
    ScanPhase.DRUG_SCANNED
  ];

  // 可选的后续步骤
  const optionalPhases = [
    ScanPhase.VERIFIED,
    ScanPhase.ADMINISTERED,
    ScanPhase.COMPLETED
  ];

  // 获取所有出现的阶段
  const presentPhases = new Set(sortedEvents.map(e => e.phase));

  // 检查必填阶段是否全部出现
  const missingRequired: ScanPhase[] = [];
  for (const required of requiredPhases) {
    if (!presentPhases.has(required)) {
      missingRequired.push(required);
    }
  }

  // 如果缺失必填阶段，生成告警
  if (missingRequired.length > 0) {
    // 找到第一个记录（通常是 WAITING 或第一个事件）
    const firstEvent = sortedEvents.find(e => e.phase === ScanPhase.WAITING) || sortedEvents[0];

    // 检测跳步：检查是否有阶段直接跳到后面的阶段
    const hasSkip = checkSkipPattern(sortedEvents, requiredPhases);

    if (hasSkip || missingRequired.length > 0) {
      alerts.push({
        alertId: generateAlertId(),
        recordId: firstEvent?.recordId || 'UNKNOWN',
        nurseId: firstEvent?.scannerId.split('-')[0] || 'UNKNOWN',
        patientId: 'UNKNOWN',
        drugCode: 'UNKNOWN',
        bypassType: BypassType.T5_MISSING_STEPS,
        severity: 'high',
        description: `缺失步骤：缺少 ${missingRequired.join(', ')} 阶段${hasSkip ? '，检测到跳步行为' : ''}`,
        detectedAt: new Date()
      });
    }
  }

  return alerts;
}

// 检查是否存在跳步模式
function checkSkipPattern(events: ScanEvent[], requiredPhases: ScanPhase[]): boolean {
  if (events.length < 2) return false;

  const sortedEvents = [...events].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const presentIndices = sortedEvents.map(e => requiredPhases.indexOf(e.phase)).filter(idx => idx !== -1);

  if (presentIndices.length < 2) return false;

  // 检查是否有间隙（应该有连续索引但实际没有）
  for (let i = 0; i < presentIndices.length - 1; i++) {
    if (presentIndices[i + 1] - presentIndices[i] > 1) {
      return true;
    }
  }

  return false;
}

// 规则注册表
export const rulesRegistry: BypassRule[] = [
  {
    type: BypassType.T1_SHORT_WINDOW,
    name: 'T1-短时间窗口绕过',
    description: '检测任意状态转换时间过短的记录，识别"扫码后立即给药"的绕过模式',
    severity: 'medium',
    detect: detectT1ShortWindow
  },
  {
    type: BypassType.T2_WRONG_ORDER,
    name: 'T2-顺序颠倒绕过',
    description: '检测状态转换顺序不符合预期的记录，如 PATIENT_SCANNED 之前出现 DRUG_SCANNED',
    severity: 'high',
    detect: detectT2WrongOrder
  },
  {
    type: BypassType.T3_BATCH_OVERRIDE,
    name: 'T3-批量快速执行绕过',
    description: '检测同一护士在短时间内连续执行多个异常快速操作的记录',
    severity: 'critical',
    detect: detectT3BatchOverride
  },
  {
    type: BypassType.T4_UNVERIFIED_UNBIND,
    name: 'T4-未验证解除绑定绕过',
    description: '检测在 VERIFIED 阶段之前出现 ADMINISTERED 的记录（未经完整验证就执行给药）',
    severity: 'critical',
    detect: detectT4UnverifiedUnbind
  },
  {
    type: BypassType.T5_MISSING_STEPS,
    name: 'T5-缺失步骤绕过',
    description: '检测 ScanEvent 序列中缺失中间步骤的记录，如缺少 DRUG_SCANNED',
    severity: 'high',
    detect: detectT5MissingSteps
  }
];

// 根据绕过类型获取规则
export function getRuleByType(type: BypassType): BypassRule | undefined {
  return rulesRegistry.find(rule => rule.type === type);
}

// 获取所有规则
export function getAllRules(): BypassRule[] {
  return [...rulesRegistry];
}

// 获取所有绕过类型
export function getAllBypassTypes(): BypassType[] {
  return Object.values(BypassType);
}
