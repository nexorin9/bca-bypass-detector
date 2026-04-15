/**
 * T2 顺序颠倒绕过检测器单元测试
 */

import { detect, detectRecord } from './T2-wrong-order-detector.js';
import { ScanEvent, ScanPhase, Config, DEFAULT_CONFIG } from '../data/types.js';

describe('T2 顺序颠倒绕过检测器', () => {
  describe('detect', () => {
    it('正常顺序事件（无告警）', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.DRUG_SCANNED,
          durationMs: 10000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e4',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:25Z'),
          phase: ScanPhase.VERIFIED,
          durationMs: 10000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBe(0);
    });

    it('顺序颠倒：DRUG_SCANNED 出现在 PATIENT_SCANNED 之前', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.DRUG_SCANNED, // 顺序颠倒：应该在 PATIENT_SCANNED 之后
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].bypassType).toBe('T2_WRONG_ORDER');
      expect(alerts[0].severity).toBe('high');
    });

    it('顺序颠倒：VERIFIED 出现在 DRUG_SCANNED 之前', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.VERIFIED, // 顺序颠倒：应该在 DRUG_SCANNED 之后
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e4',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.DRUG_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].bypassType).toBe('T2_WRONG_ORDER');
    });

    it('顺序颠倒：ADMINISTERED 出现在 VERIFIED 之前', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.DRUG_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e4',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.ADMINISTERED, // 顺序颠倒：应该在 VERIFIED 之后
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e5',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:20Z'),
          phase: ScanPhase.VERIFIED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].bypassType).toBe('T2_WRONG_ORDER');
    });

    it('完全倒序：整个流程颠倒', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.COMPLETED,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.ADMINISTERED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.VERIFIED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e4',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.DRUG_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e5',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:20Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e6',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:25Z'),
          phase: ScanPhase.WAITING,
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBeGreaterThan(0);
    });

    it('空事件序列（无告警）', () => {
      const alerts = detect([], DEFAULT_CONFIG);
      expect(alerts.length).toBe(0);
    });

    it('单事件序列（无告警）', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      expect(alerts.length).toBe(0);
    });

    it('去重：同一 recordId 只保留一个告警', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.DRUG_SCANNED, // 颠倒
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.PATIENT_SCANNED, // 再次颠倒
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detect(events, DEFAULT_CONFIG);
      // 应该只有一个 unique 告警
      const recordIds = alerts.map(a => a.recordId);
      const uniqueRecordIds = [...new Set(recordIds)];
      expect(alerts.length).toBe(uniqueRecordIds.length);
    });
  });

  describe('detectRecord', () => {
    it('过滤并检测单条记录的事件', () => {
      const allEvents: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.DRUG_SCANNED, // 颠倒：在 PATIENT_SCANNED 之前
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.PATIENT_SCANNED, // 发生在 DRUG_SCANNED 之后，顺序颠倒
          durationMs: 5000,
          scannerId: 'N001-SCANNER-01'
        },
        {
          eventId: 'e4',
          recordId: 'r2', // 不同记录，正常顺序
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'N002-SCANNER-01'
        }
      ];

      const alerts = detectRecord('r1', allEvents, DEFAULT_CONFIG);
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts[0].recordId).toBe('r1');
    });

    it('记录无事件时返回空', () => {
      const allEvents: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'N001-SCANNER-01'
        }
      ];

      const alerts = detectRecord('nonexistent', allEvents, DEFAULT_CONFIG);
      expect(alerts.length).toBe(0);
    });
  });
});
