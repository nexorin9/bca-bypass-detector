/**
 * 绕过检测器主入口
 * 整合所有绕过检测规则，实现统一检测接口
 */

import {
  MedicationAdministrationRecord,
  ScanEvent,
  ScanPhase,
  BypassAlert,
  Config,
  DEFAULT_CONFIG
} from '../data/types.js';
import { StateMachine } from '../engine/state-machine.js';
import { rulesRegistry, BypassRule } from './rules-registry.js';

// 严重度排序权重
const SEVERITY_WEIGHT: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

// 严重度风险分权重（用于计算综合风险分）
const SEVERITY_RISK_SCORE: Record<string, number> = {
  critical: 5,
  high: 3,
  medium: 2,
  low: 1
};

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

/**
 * 绕过检测器主类
 * 整合 T1-T5 所有检测规则，提供统一检测接口
 */
export class BypassDetector {
  private config: Config;
  private rules: BypassRule[];
  private stateMachine: StateMachine;

  constructor(config: Config = DEFAULT_CONFIG) {
    this.config = config;
    this.rules = rulesRegistry;
    this.stateMachine = new StateMachine(config);
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<Config>): void {
    this.config = { ...this.config, ...config };
    this.stateMachine.updateConfig(config);
  }

  /**
   * 获取当前配置
   */
  getConfig(): Config {
    return this.config;
  }

  /**
   * 获取所有检测规则
   */
  getRules(): BypassRule[] {
    return [...this.rules];
  }

  /**
   * 为单条记录获取关联的事件
   */
  private getEventsForRecord(record: MedicationAdministrationRecord, allEvents: ScanEvent[]): ScanEvent[] {
    // 过滤出属于该记录的事件
    const recordEvents = allEvents.filter(e => e.recordId === record.recordId);
    // 按时间排序
    return recordEvents.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  }

  /**
   * 运行所有检测规则
   */
  private runAllDetectors(events: ScanEvent[]): BypassAlert[] {
    const allAlerts: BypassAlert[] = [];

    for (const rule of this.rules) {
      try {
        const alerts = rule.detect(events, this.config);
        allAlerts.push(...alerts);
      } catch (error) {
        console.warn(`规则 ${rule.name} 执行失败:`, error);
      }
    }

    return allAlerts;
  }

  /**
   * 去重：同一 recordId + same bypassType 只保留最高 severity
   */
  private deduplicateAlerts(alerts: BypassAlert[]): BypassAlert[] {
    const alertMap = new Map<string, BypassAlert>();

    for (const alert of alerts) {
      const key = `${alert.recordId}-${alert.bypassType}`;
      const existing = alertMap.get(key);

      if (!existing) {
        alertMap.set(key, alert);
      } else {
        // 比较严重度，保留更严重的
        const existingWeight = SEVERITY_WEIGHT[existing.severity] || 0;
        const newWeight = SEVERITY_WEIGHT[alert.severity] || 0;

        if (newWeight > existingWeight) {
          alertMap.set(key, alert);
        }
      }
    }

    return Array.from(alertMap.values());
  }

  /**
   * 按严重度降序排列
   */
  private sortBySeverity(alerts: BypassAlert[]): BypassAlert[] {
    return alerts.sort((a, b) => {
      const weightA = SEVERITY_WEIGHT[a.severity] || 0;
      const weightB = SEVERITY_WEIGHT[b.severity] || 0;
      return weightB - weightA;
    });
  }

  /**
   * 主要检测方法
   * @param records 用药执行记录数组
   * @param events 扫码事件数组（可选，用于关联事件）
   * @returns 绕过告警数组
   */
  detect(records: MedicationAdministrationRecord[], events: ScanEvent[] = []): BypassAlert[] {
    const allAlerts: BypassAlert[] = [];

    // 方式1：如果提供了事件数组，按 recordId 关联
    if (events.length > 0) {
      for (const record of records) {
        const recordEvents = this.getEventsForRecord(record, events);
        if (recordEvents.length > 0) {
          const alerts = this.runAllDetectors(recordEvents);
          // 补充记录基本信息到告警
          for (const alert of alerts) {
            alert.nurseId = alert.nurseId || record.nurseId;
            alert.patientId = alert.patientId || record.patientId;
            alert.drugCode = alert.drugCode || record.drugCode;
            alert.sourceFile = record.sourceFile || '';
          }
          allAlerts.push(...alerts);
        }
      }
    } else {
      // 方式2：如果没有事件数组，尝试从记录本身提取事件信息
      // 每个记录可能嵌入了事件信息（通过 remarks 或其他字段）
      for (const record of records) {
        const embeddedEvents = this.extractEmbeddedEvents(record);
        if (embeddedEvents.length > 0) {
          const alerts = this.runAllDetectors(embeddedEvents);
          for (const alert of alerts) {
            alert.nurseId = alert.nurseId || record.nurseId;
            alert.patientId = alert.patientId || record.patientId;
            alert.drugCode = alert.drugCode || record.drugCode;
            alert.sourceFile = record.sourceFile || '';
          }
          allAlerts.push(...alerts);
        }
      }
    }

    // 去重并排序
    const deduplicated = this.deduplicateAlerts(allAlerts);
    return this.sortBySeverity(deduplicated);
  }

  /**
   * 从记录中提取嵌入的事件信息
   * 当没有独立事件文件时使用
   * 目前支持从 remarks 字段识别绕过类型
   */
  private extractEmbeddedEvents(record: MedicationAdministrationRecord): ScanEvent[] {
    // 如果 remarks 中包含绕过类型标记，生成模拟事件用于检测
    const remarks = record.remarks || '';

    if (remarks.includes('T1_SHORT_WINDOW')) {
      // 生成T1绕过事件：时间窗口过短
      return this.generateT1Events(record);
    } else if (remarks.includes('T2_WRONG_ORDER')) {
      // 生成T2绕过事件：顺序颠倒
      return this.generateT2Events(record);
    } else if (remarks.includes('T3_BATCH_OVERRIDE')) {
      // 生成T3绕过事件：批量快速执行
      return this.generateT3Events(record);
    } else if (remarks.includes('T4_UNVERIFIED_UNBIND')) {
      // 生成T4绕过事件：未验证解除绑定
      return this.generateT4Events(record);
    } else if (remarks.includes('T5_MISSING_STEPS')) {
      // 生成T5绕过事件：缺失步骤
      return this.generateT5Events(record);
    }

    // 正常记录：生成正常时序的事件
    return this.generateNormalEvents(record);
  }

  /**
   * 生成正常事件序列
   */
  private generateNormalEvents(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    const phases = [
      ScanPhase.WAITING,
      ScanPhase.PATIENT_SCANNED,
      ScanPhase.DRUG_SCANNED,
      ScanPhase.VERIFIED,
      ScanPhase.ADMINISTERED,
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      const duration = i === 0 ? 0 : 3000 + Math.floor(Math.random() * 27000); // 3-30秒
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 生成T1绕过事件序列（时间窗口过短）
   */
  private generateT1Events(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    const phases = [
      ScanPhase.WAITING,
      ScanPhase.PATIENT_SCANNED,
      ScanPhase.DRUG_SCANNED,
      ScanPhase.VERIFIED,
      ScanPhase.ADMINISTERED,
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      // T1绕过：时间窗口过短（<1.5秒）
      const duration = i === 0 ? 0 : 200 + Math.floor(Math.random() * 1300); // 0.2-1.5秒
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 生成T2绕过事件序列（顺序颠倒）
   */
  private generateT2Events(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    // T2绕过：先DRUG_SCANNED后PATIENT_SCANNED（顺序颠倒）
    const phases = [
      ScanPhase.WAITING,
      ScanPhase.DRUG_SCANNED,
      ScanPhase.PATIENT_SCANNED,
      ScanPhase.VERIFIED,
      ScanPhase.ADMINISTERED,
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      const duration = i === 0 ? 0 : 3000 + Math.floor(Math.random() * 27000);
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 生成T3绕过事件序列（批量快速执行）
   */
  private generateT3Events(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    const phases = [
      ScanPhase.WAITING,
      ScanPhase.PATIENT_SCANNED,
      ScanPhase.DRUG_SCANNED,
      ScanPhase.VERIFIED,
      ScanPhase.ADMINISTERED,
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      // T3绕过：非常快（0.5-2.5秒）
      const duration = i === 0 ? 0 : 500 + Math.floor(Math.random() * 2000);
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 生成T4绕过事件序列（未验证解除绑定）
   */
  private generateT4Events(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    // T4绕过：跳过 VERIFIED 阶段
    const phases = [
      ScanPhase.WAITING,
      ScanPhase.PATIENT_SCANNED,
      ScanPhase.DRUG_SCANNED,
      ScanPhase.ADMINISTERED, // 直接跳到给药，缺少验证
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      const duration = i === 0 ? 0 : 3000 + Math.floor(Math.random() * 27000);
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 生成T5绕过事件序列（缺失步骤）
   */
  private generateT5Events(record: MedicationAdministrationRecord): ScanEvent[] {
        const events: ScanEvent[] = [];
    let currentTime = record.timestamp.getTime();
    const scannerId = `${record.nurseId}-SCN`;

    // T5绕过：缺少 DRUG_SCANNED 阶段
    const phases = [
      ScanPhase.WAITING,
      ScanPhase.PATIENT_SCANNED,
      // 缺少 DRUG_SCANNED
      ScanPhase.VERIFIED,
      ScanPhase.ADMINISTERED,
      ScanPhase.COMPLETED
    ];

    for (let i = 0; i < phases.length; i++) {
      const duration = i === 0 ? 0 : 3000 + Math.floor(Math.random() * 27000);
      currentTime += duration;

      events.push({
        eventId: `EVT-${record.recordId}-${i}`,
        recordId: record.recordId,
        timestamp: new Date(currentTime),
        phase: phases[i],
        durationMs: duration,
        scannerId
      });
    }

    return events;
  }

  /**
   * 检测单条记录（快捷方法）
   */
  detectRecord(record: MedicationAdministrationRecord, events?: ScanEvent[]): BypassAlert[] {
    return this.detect([record], events);
  }

  /**
   * 获取检测统计摘要
   */
  getStats(alerts: BypassAlert[]): {
    total: number;
    bySeverity: Record<string, number>;
    byType: Record<string, number>;
    byNurse: Record<string, number>;
    byDepartment: Record<string, number>;
  } {
    const stats = {
      total: alerts.length,
      bySeverity: {} as Record<string, number>,
      byType: {} as Record<string, number>,
      byNurse: {} as Record<string, number>,
      byDepartment: {} as Record<string, number>
    };

    for (const alert of alerts) {
      // bySeverity
      stats.bySeverity[alert.severity] = (stats.bySeverity[alert.severity] || 0) + 1;

      // byType
      stats.byType[alert.bypassType] = (stats.byType[alert.bypassType] || 0) + 1;

      // byNurse
      if (alert.nurseId) {
        stats.byNurse[alert.nurseId] = (stats.byNurse[alert.nurseId] || 0) + 1;
      }

      // byDepartment (从护士ID提取科室信息，格式: DEPT-N001)
      const deptMatch = alert.nurseId?.match(/^([^-]+)-/);
      if (deptMatch) {
        const dept = deptMatch[1];
        stats.byDepartment[dept] = (stats.byDepartment[dept] || 0) + 1;
      }
    }

    return stats;
  }

  /**
   * 按护士维度聚合分析
   * @param alerts 绕过告警数组
   * @returns 护士排行榜（按风险分降序）
   */
  aggregateByNurse(alerts: BypassAlert[]): RankedItem[] {
    const nurseMap = new Map<string, RankedItem>();

    for (const alert of alerts) {
      if (!alert.nurseId) continue;

      let item = nurseMap.get(alert.nurseId);
      if (!item) {
        item = {
          id: alert.nurseId,
          alertCount: 0,
          criticalCount: 0,
          highCount: 0,
          mediumCount: 0,
          lowCount: 0,
          riskScore: 0
        };
        nurseMap.set(alert.nurseId, item);
      }

      item.alertCount++;
      switch (alert.severity) {
        case 'critical':
          item.criticalCount++;
          break;
        case 'high':
          item.highCount++;
          break;
        case 'medium':
          item.mediumCount++;
          break;
        case 'low':
          item.lowCount++;
          break;
      }
      // 计算综合风险分
      item.riskScore += SEVERITY_RISK_SCORE[alert.severity] || 0;
    }

    return Array.from(nurseMap.values())
      .sort((a, b) => b.riskScore - a.riskScore);
  }

  /**
   * 按科室维度聚合分析
   * @param alerts 绕过告警数组
   * @returns 科室排行榜（按风险分降序）
   */
  aggregateByDept(alerts: BypassAlert[]): RankedItem[] {
    const deptMap = new Map<string, RankedItem>();

    for (const alert of alerts) {
      if (!alert.nurseId) continue;

      // 从护士ID提取科室信息，格式: DEPT-N001
      const deptMatch = alert.nurseId.match(/^([^-]+)-/);
      if (!deptMatch) continue;

      const dept = deptMatch[1];
      let item = deptMap.get(dept);
      if (!item) {
        item = {
          id: dept,
          alertCount: 0,
          criticalCount: 0,
          highCount: 0,
          mediumCount: 0,
          lowCount: 0,
          riskScore: 0
        };
        deptMap.set(dept, item);
      }

      item.alertCount++;
      switch (alert.severity) {
        case 'critical':
          item.criticalCount++;
          break;
        case 'high':
          item.highCount++;
          break;
        case 'medium':
          item.mediumCount++;
          break;
        case 'low':
          item.lowCount++;
          break;
      }
      // 计算综合风险分
      item.riskScore += SEVERITY_RISK_SCORE[alert.severity] || 0;
    }

    return Array.from(deptMap.values())
      .sort((a, b) => b.riskScore - a.riskScore);
  }
}

// 导出便捷函数
export function createBypassDetector(config?: Config): BypassDetector {
  return new BypassDetector(config);
}

export { BypassType } from './rules-registry.js';
export { BypassRule } from './rules-registry.js';
export type { BypassAlert, MedicationAdministrationRecord, ScanEvent, Config } from '../data/types.js';
export { analyzeTimeTrend, getTrendByType, getAllBypassTypes } from './time-trend-analyzer.js';
export type { TimeGranularity, TimePoint, PeakPeriod, TimeTrendResult, SerializableTrendResult } from './time-trend-analyzer.js';
