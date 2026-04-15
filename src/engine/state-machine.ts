/**
 * 床旁用药状态机引擎
 * 分析护士床旁用药执行记录的时间戳序列
 * 检测状态转换是否合法、时间窗口是否异常
 */

import {
  ScanPhase,
  MedicationAdministrationRecord,
  ScanEvent,
  TransitionResult,
  Config,
  DEFAULT_CONFIG
} from '../data/types.js';

// 定义合法的状态转换顺序
const VALID_PHASE_SEQUENCE: ScanPhase[] = [
  ScanPhase.WAITING,
  ScanPhase.PATIENT_SCANNED,
  ScanPhase.DRUG_SCANNED,
  ScanPhase.VERIFIED,
  ScanPhase.ADMINISTERED,
  ScanPhase.COMPLETED
];

// 状态转换映射：记录合法的前置阶段
const PHASE_DEPENDENCIES: Map<ScanPhase, ScanPhase | null> = new Map([
  [ScanPhase.WAITING, null],                    // 初始状态，无前置要求
  [ScanPhase.PATIENT_SCANNED, ScanPhase.WAITING],
  [ScanPhase.DRUG_SCANNED, ScanPhase.PATIENT_SCANNED],
  [ScanPhase.VERIFIED, ScanPhase.DRUG_SCANNED],
  [ScanPhase.ADMINISTERED, ScanPhase.VERIFIED],
  [ScanPhase.COMPLETED, ScanPhase.ADMINISTERED]
]);

// 获取两个阶段之间的配置
function getTimeWindowConfig(config: Config, fromPhase: ScanPhase, toPhase: ScanPhase): { minMs: number; maxMs: number } {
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
    return config.timeWindow[configKey];
  }

  // 默认值
  return { minMs: 3000, maxMs: 60000 };
}

/**
 * 检查状态转换是否有效
 * @param currentPhase 当前阶段
 * @param nextPhase 目标阶段
 * @param durationMs 转换耗时（毫秒）
 * @param config 配置
 * @returns 转换结果
 */
export function checkTransition(
  currentPhase: ScanPhase,
  nextPhase: ScanPhase,
  durationMs: number,
  config: Config = DEFAULT_CONFIG
): TransitionResult {
  // 检查是否遵循正确的顺序
  const currentIndex = VALID_PHASE_SEQUENCE.indexOf(currentPhase);
  const nextIndex = VALID_PHASE_SEQUENCE.indexOf(nextPhase);

  // 1. 检查是否是有效的下一个阶段（顺序正确）
  if (nextIndex !== currentIndex + 1) {
    // 跳过阶段（如从 WAITING 直接跳到 ADMINISTERED）
    if (nextIndex > currentIndex + 1) {
      return {
        valid: false,
        fromPhase: currentPhase,
        toPhase: nextPhase,
        durationMs,
        errorMessage: `非法跳过阶段: 从 ${currentPhase} 跳过了 ${VALID_PHASE_SEQUENCE.slice(currentIndex + 1, nextIndex).join(', ')} 直接到 ${nextPhase}`
      };
    }
    // 倒退或重复
    return {
      valid: false,
      fromPhase: currentPhase,
      toPhase: nextPhase,
      durationMs,
      errorMessage: `非法转换: ${currentPhase} 不能转换到 ${nextPhase}（阶段倒退或重复）`
    };
  }

  // 2. 检查时间窗口
  const timeWindow = getTimeWindowConfig(config, currentPhase, nextPhase);

  if (durationMs < timeWindow.minMs) {
    return {
      valid: false,
      fromPhase: currentPhase,
      toPhase: nextPhase,
      durationMs,
      errorMessage: `时间窗口过短: ${currentPhase} -> ${nextPhase} 耗时 ${durationMs}ms，低于最小阈值 ${timeWindow.minMs}ms`
    };
  }

  if (durationMs > timeWindow.maxMs) {
    return {
      valid: false,
      fromPhase: currentPhase,
      toPhase: nextPhase,
      durationMs,
      errorMessage: `时间窗口过长: ${currentPhase} -> ${nextPhase} 耗时 ${durationMs}ms，超过最大阈值 ${timeWindow.maxMs}ms`
    };
  }

  // 3. 验证通过
  return {
    valid: true,
    fromPhase: currentPhase,
    toPhase: nextPhase,
    durationMs
  };
}

/**
 * 验证事件序列
 * @param events 事件序列（按时间排序）
 * @param config 配置
 * @returns 验证结果数组
 */
export function validateEventSequence(
  events: ScanEvent[],
  config: Config = DEFAULT_CONFIG
): TransitionResult[] {
  const results: TransitionResult[] = [];

  // 按时间戳排序
  const sortedEvents = [...events].sort((a, b) =>
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  for (let i = 1; i < sortedEvents.length; i++) {
    const prevEvent = sortedEvents[i - 1];
    const currEvent = sortedEvents[i];
    const result = checkTransition(
      prevEvent.phase,
      currEvent.phase,
      currEvent.durationMs,
      config
    );
    results.push(result);
  }

  return results;
}

/**
 * 从记录创建事件序列（如果记录本身包含事件数据）
 * 注意：如果记录中嵌入了事件信息，则从中提取
 * 否则返回空数组，事件需单独加载
 * @param record 记录
 * @param events 相关事件（可选）
 * @returns 事件序列
 */
export function processRecord(
  record: MedicationAdministrationRecord,
  events?: ScanEvent[]
): ScanEvent[] {
  // 如果没有提供事件，返回空
  // 事件需要通过 recordId 关联加载
  if (!events || events.length === 0) {
    return [];
  }

  // 过滤出属于该记录的事件
  const recordEvents = events.filter(e => e.recordId === record.recordId);

  // 按时间排序
  return recordEvents.sort((a, b) =>
    new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );
}

/**
 * 状态机类
 * 提供更高层次的封装
 */
export class StateMachine {
  private config: Config;

  constructor(config: Config = DEFAULT_CONFIG) {
    this.config = config;
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<Config>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * 获取当前配置
   */
  getConfig(): Config {
    return this.config;
  }

  /**
   * 检查单个转换
   */
  check(currentPhase: ScanPhase, nextPhase: ScanPhase, durationMs: number): TransitionResult {
    return checkTransition(currentPhase, nextPhase, durationMs, this.config);
  }

  /**
   * 获取下一合法阶段
   */
  getNextPhase(currentPhase: ScanPhase): ScanPhase | null {
    const currentIndex = VALID_PHASE_SEQUENCE.indexOf(currentPhase);
    if (currentIndex < 0 || currentIndex >= VALID_PHASE_SEQUENCE.length - 1) {
      return null;
    }
    return VALID_PHASE_SEQUENCE[currentIndex + 1];
  }

  /**
   * 检查是否处于最终状态
   */
  isFinalState(phase: ScanPhase): boolean {
    return phase === ScanPhase.COMPLETED;
  }

  /**
   * 获取所有合法阶段
   */
  getValidPhases(): ScanPhase[] {
    return [...VALID_PHASE_SEQUENCE];
  }

  /**
   * 验证事件序列
   */
  validate(events: ScanEvent[]): TransitionResult[] {
    return validateEventSequence(events, this.config);
  }
}

// 导出工具函数
export const PhaseOrder = {
  WAITING: 0,
  PATIENT_SCANNED: 1,
  DRUG_SCANNED: 2,
  VERIFIED: 3,
  ADMINISTERED: 4,
  COMPLETED: 5
};

export function getPhaseIndex(phase: ScanPhase): number {
  return PhaseOrder[phase as keyof typeof PhaseOrder] ?? -1;
}

export function isValidPhase(phase: string): phase is ScanPhase {
  return Object.values(ScanPhase).includes(phase as ScanPhase);
}
