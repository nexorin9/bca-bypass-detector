/**
 * T1 短时间窗口绕过检测器 - 单元测试
 */

import { detect } from './T1-short-window-detector.js';
import { ScanEvent, Config, ScanPhase } from '../data/types.js';

/**
 * 创建测试用配置
 */
function createTestConfig(): Config {
  return {
    timeWindow: {
      waitingToPatientScanned: { minMs: 3000, maxMs: 60000 },
      patientScannedToDrugScanned: { minMs: 3000, maxMs: 60000 },
      drugScannedToVerified: { minMs: 3000, maxMs: 60000 },
      verifiedToAdministered: { minMs: 3000, maxMs: 60000 },
      administeredToCompleted: { minMs: 3000, maxMs: 60000 }
    },
    batchThreshold: 5,
    severityThresholds: {
      shortWindowCritical: 1000,
      shortWindowHigh: 2000
    }
  };
}

/**
 * 创建测试用扫描事件
 */
function createScanEvent(
  recordId: string,
  phase: ScanPhase,
  timestamp: Date,
  durationMs: number = 0,
  scannerId: string = 'N001-SCANNER-01'
): ScanEvent {
  return {
    eventId: `EVT-${Math.random().toString(36).substring(2, 8)}`,
    recordId,
    timestamp,
    phase,
    durationMs,
    scannerId
  };
}

describe('T1 短时间窗口绕过检测器', () => {
  let config: Config;

  beforeEach(() => {
    config = createTestConfig();
  });

  describe('正常记录检测', () => {
    it('正常时间窗口的记录应无告警', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, new Date(baseTime.getTime()), 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 5000), 5000), // 5秒 > 3秒阈值
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 10000), 5000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 15000), 5000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 20000), 5000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 25000), 5000)
      ];

      const alerts = detect(events, config);
      expect(alerts).toHaveLength(0);
    });

    it('单步时间过长但未超阈值应无告警', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 5000), 5000), // 5秒，正常
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 10000), 5000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 40000), 30000), // 30秒，正常范围
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 50000), 10000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 60000), 10000)
      ];

      const alerts = detect(events, config);
      expect(alerts).toHaveLength(0);
    });
  });

  describe('短时间窗口绕过检测', () => {
    it('应检测到 PATIENT_SCANNED 阶段时间窗口过短', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 1000), 1000), // 1秒 < 3秒阈值
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 4000), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 7000), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 10000), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 13000), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].bypassType).toBe('T1_SHORT_WINDOW');
      expect(alerts[0].severity).toBe('high'); // 1000ms < 2000ms high threshold
      expect(alerts[0].description).toContain('耗时 1000ms');
    });

    it('应检测到 DRUG_SCANNED 阶段时间窗口过短', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 5000), 5000),
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 6000), 1000), // 1秒 < 3秒阈值
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 9000), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 12000), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 15000), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].bypassType).toBe('T1_SHORT_WINDOW');
      expect(alerts[0].description).toContain('DRUG_SCANNED');
    });

    it('应检测到连续多步时间窗口过短', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 500), 500), // critical
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 1000), 500), // critical
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 1500), 500), // critical
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 2000), 500), // high
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 2500), 500) // high
      ];

      const alerts = detect(events, config);
      // 应该检测到多步异常
      expect(alerts.length).toBeGreaterThanOrEqual(2);
      // 至少有一个 critical (500ms < 1000ms)
      expect(alerts.some(a => a.severity === 'critical')).toBe(true);
    });
  });

  describe('边界条件', () => {
    it('空事件数组应返回空告警', () => {
      const alerts = detect([], config);
      expect(alerts).toHaveLength(0);
    });

    it('单事件应返回空告警（无法检测转换）', () => {
      const baseTime = new Date('2024-01-01T10:00:00');
      const events = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0)
      ];

      const alerts = detect(events, config);
      expect(alerts).toHaveLength(0);
    });

    it('时间恰好等于阈值应无告警', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 3000), 3000), // 恰好等于阈值
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 6000), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 9000), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 12000), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 15000), 3000)
      ];

      const alerts = detect(events, config);
      // 恰好等于阈值不应触发
      expect(alerts.filter(a => a.severity !== 'critical' && a.severity !== 'high')).toHaveLength(0);
    });

    it('时间略小于阈值应触发告警', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 2999), 2999), // 略小于阈值
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 5999), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 8999), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 11999), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 14999), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
    });
  });

  describe('严重度计算', () => {
    it('durationMs < 1000ms (critical阈值) 应返回 critical', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 500), 500), // < 1000ms
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 3500), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 6500), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 9500), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 12500), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].severity).toBe('critical');
    });

    it('1000ms <= durationMs < 2000ms (high阈值) 应返回 high', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 1500), 1500), // 1000-2000之间
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 4500), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 7500), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 10500), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 13500), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].severity).toBe('high');
    });

    it('durationMs >= 2000ms 应返回 medium', () => {
      const baseTime = new Date('2024-01-01T10:00:00');

      const events: ScanEvent[] = [
        createScanEvent('REC001', ScanPhase.WAITING, baseTime, 0),
        createScanEvent('REC001', ScanPhase.PATIENT_SCANNED, new Date(baseTime.getTime() + 2500), 2500), // > 2000ms
        createScanEvent('REC001', ScanPhase.DRUG_SCANNED, new Date(baseTime.getTime() + 5500), 3000),
        createScanEvent('REC001', ScanPhase.VERIFIED, new Date(baseTime.getTime() + 8500), 3000),
        createScanEvent('REC001', ScanPhase.ADMINISTERED, new Date(baseTime.getTime() + 11500), 3000),
        createScanEvent('REC001', ScanPhase.COMPLETED, new Date(baseTime.getTime() + 14500), 3000)
      ];

      const alerts = detect(events, config);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].severity).toBe('medium');
    });
  });
});