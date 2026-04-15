/**
 * 状态机引擎单元测试
 */

import {
  checkTransition,
  validateEventSequence,
  processRecord,
  StateMachine,
  getPhaseIndex,
  isValidPhase
} from './state-machine.js';
import {
  ScanPhase,
  ScanEvent,
  MedicationAdministrationRecord,
  TransitionResult
} from '../data/types.js';

describe('状态机引擎', () => {
  describe('checkTransition', () => {
    it('正常状态转换（时间窗口内）', () => {
      const result = checkTransition(
        ScanPhase.WAITING,
        ScanPhase.PATIENT_SCANNED,
        5000 // 5秒，在 3-60秒 范围内
      );
      expect(result.valid).toBe(true);
      expect(result.fromPhase).toBe(ScanPhase.WAITING);
      expect(result.toPhase).toBe(ScanPhase.PATIENT_SCANNED);
      expect(result.errorMessage).toBeUndefined();
    });

    it('PATIENT_SCANNED -> DRUG_SCANNED 正常转换', () => {
      const result = checkTransition(
        ScanPhase.PATIENT_SCANNED,
        ScanPhase.DRUG_SCANNED,
        10000 // 10秒，正常范围
      );
      expect(result.valid).toBe(true);
    });

    it('DRUG_SCANNED -> VERIFIED 正常转换', () => {
      const result = checkTransition(
        ScanPhase.DRUG_SCANNED,
        ScanPhase.VERIFIED,
        8000 // 8秒，正常范围
      );
      expect(result.valid).toBe(true);
    });

    it('VERIFIED -> ADMINISTERED 正常转换', () => {
      const result = checkTransition(
        ScanPhase.VERIFIED,
        ScanPhase.ADMINISTERED,
        15000 // 15秒，正常范围
      );
      expect(result.valid).toBe(true);
    });

    it('ADMINISTERED -> COMPLETED 正常转换', () => {
      const result = checkTransition(
        ScanPhase.ADMINISTERED,
        ScanPhase.COMPLETED,
        20000 // 20秒，正常范围
      );
      expect(result.valid).toBe(true);
    });

    describe('非法转换（跳阶段）', () => {
      it('WAITING -> DRUG_SCANNED（跳过 PATIENT_SCANNED）', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.DRUG_SCANNED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法跳过阶段');
      });

      it('WAITING -> VERIFIED（跳过多个阶段）', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.VERIFIED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法跳过阶段');
      });

      it('PATIENT_SCANNED -> ADMINISTERED（跳过 DRUG_SCANNED 和 VERIFIED）', () => {
        const result = checkTransition(
          ScanPhase.PATIENT_SCANNED,
          ScanPhase.ADMINISTERED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法跳过阶段');
      });

      it('DRUG_SCANNED -> COMPLETED（跳过 VERIFIED 和 ADMINISTERED）', () => {
        const result = checkTransition(
          ScanPhase.DRUG_SCANNED,
          ScanPhase.COMPLETED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法跳过阶段');
      });
    });

    describe('阶段倒退', () => {
      it('PATIENT_SCANNED -> WAITING（倒退到初始阶段）', () => {
        const result = checkTransition(
          ScanPhase.PATIENT_SCANNED,
          ScanPhase.WAITING,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法转换');
      });

      it('ADMINISTERED -> DRUG_SCANNED（阶段倒退）', () => {
        const result = checkTransition(
          ScanPhase.ADMINISTERED,
          ScanPhase.DRUG_SCANNED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法转换');
      });

      it('COMPLETED -> WAITING（倒退到起点）', () => {
        const result = checkTransition(
          ScanPhase.COMPLETED,
          ScanPhase.WAITING,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法转换');
      });
    });

    describe('重复阶段', () => {
      it('WAITING -> WAITING（重复同一阶段）', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.WAITING,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法转换');
      });

      it('PATIENT_SCANNED -> PATIENT_SCANNED（重复）', () => {
        const result = checkTransition(
          ScanPhase.PATIENT_SCANNED,
          ScanPhase.PATIENT_SCANNED,
          5000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('非法转换');
      });
    });

    describe('时间窗口过短（< minMs）', () => {
      it('WAITING -> PATIENT_SCANNED 时间过短（500ms < 3000ms）', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          500
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('时间窗口过短');
      });

      it('PATIENT_SCANNED -> DRUG_SCANNED 时间过短（1秒 < 3秒）', () => {
        const result = checkTransition(
          ScanPhase.PATIENT_SCANNED,
          ScanPhase.DRUG_SCANNED,
          1000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('时间窗口过短');
      });

      it('边界值：正好3秒应该通过', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          3000
        );
        expect(result.valid).toBe(true);
      });

      it('边界值：2.999秒应该失败', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          2999
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('时间窗口过短');
      });
    });

    describe('时间窗口过长（> maxMs）', () => {
      it('WAITING -> PATIENT_SCANNED 时间过长（120秒 > 60秒）', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          120000
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('时间窗口过长');
      });

      it('边界值：正好60秒应该通过', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          60000
        );
        expect(result.valid).toBe(true);
      });

      it('边界值：60.001秒应该失败', () => {
        const result = checkTransition(
          ScanPhase.WAITING,
          ScanPhase.PATIENT_SCANNED,
          60001
        );
        expect(result.valid).toBe(false);
        expect(result.errorMessage).toContain('时间窗口过长');
      });
    });
  });

  describe('StateMachine 类', () => {
    const stateMachine = new StateMachine();

    it('获取下一合法阶段', () => {
      expect(stateMachine.getNextPhase(ScanPhase.WAITING)).toBe(ScanPhase.PATIENT_SCANNED);
      expect(stateMachine.getNextPhase(ScanPhase.PATIENT_SCANNED)).toBe(ScanPhase.DRUG_SCANNED);
      expect(stateMachine.getNextPhase(ScanPhase.DRUG_SCANNED)).toBe(ScanPhase.VERIFIED);
      expect(stateMachine.getNextPhase(ScanPhase.VERIFIED)).toBe(ScanPhase.ADMINISTERED);
      expect(stateMachine.getNextPhase(ScanPhase.ADMINISTERED)).toBe(ScanPhase.COMPLETED);
      expect(stateMachine.getNextPhase(ScanPhase.COMPLETED)).toBeNull();
    });

    it('检查是否处于最终状态', () => {
      expect(stateMachine.isFinalState(ScanPhase.COMPLETED)).toBe(true);
      expect(stateMachine.isFinalState(ScanPhase.WAITING)).toBe(false);
      expect(stateMachine.isFinalState(ScanPhase.ADMINISTERED)).toBe(false);
    });

    it('获取所有合法阶段', () => {
      const phases = stateMachine.getValidPhases();
      expect(phases).toContain(ScanPhase.WAITING);
      expect(phases).toContain(ScanPhase.PATIENT_SCANNED);
      expect(phases).toContain(ScanPhase.DRUG_SCANNED);
      expect(phases).toContain(ScanPhase.VERIFIED);
      expect(phases).toContain(ScanPhase.ADMINISTERED);
      expect(phases).toContain(ScanPhase.COMPLETED);
      expect(phases.length).toBe(6);
    });

    it('check 方法与 checkTransition 等价', () => {
      const result = stateMachine.check(ScanPhase.WAITING, ScanPhase.PATIENT_SCANNED, 5000);
      expect(result.valid).toBe(true);
    });
  });

  describe('validateEventSequence', () => {
    it('正常事件序列验证', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'scanner1'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'scanner1'
        },
        {
          eventId: 'e3',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:15Z'),
          phase: ScanPhase.DRUG_SCANNED,
          durationMs: 10000,
          scannerId: 'scanner1'
        }
      ];

      const results = validateEventSequence(events);
      expect(results.length).toBe(2);
      expect(results[0].valid).toBe(true);
      expect(results[1].valid).toBe(true);
    });

    it('包含非法转换的事件序列', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'scanner1'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.DRUG_SCANNED, // 跳过 PATIENT_SCANNED
          durationMs: 5000,
          scannerId: 'scanner1'
        }
      ];

      const results = validateEventSequence(events);
      expect(results.length).toBe(1);
      expect(results[0].valid).toBe(false);
      expect(results[0].errorMessage).toContain('非法跳过阶段');
    });

    it('空事件序列', () => {
      const results = validateEventSequence([]);
      expect(results.length).toBe(0);
    });

    it('单事件序列（无转换）', () => {
      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'scanner1'
        }
      ];

      const results = validateEventSequence(events);
      expect(results.length).toBe(0);
    });
  });

  describe('processRecord', () => {
    it('有事件时返回过滤后的事件', () => {
      const record: MedicationAdministrationRecord = {
        recordId: 'r1',
        timestamp: new Date(),
        nurseId: 'nurse1',
        patientId: 'patient1',
        drugCode: 'drug1',
        executionStatus: 'completed'
      };

      const events: ScanEvent[] = [
        {
          eventId: 'e1',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:00Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'scanner1'
        },
        {
          eventId: 'e2',
          recordId: 'r1',
          timestamp: new Date('2024-01-01T10:00:05Z'),
          phase: ScanPhase.PATIENT_SCANNED,
          durationMs: 5000,
          scannerId: 'scanner1'
        },
        {
          eventId: 'e3',
          recordId: 'r2', // 不同记录
          timestamp: new Date('2024-01-01T10:00:10Z'),
          phase: ScanPhase.WAITING,
          durationMs: 0,
          scannerId: 'scanner1'
        }
      ];

      const result = processRecord(record, events);
      expect(result.length).toBe(2);
      expect(result[0].phase).toBe(ScanPhase.WAITING);
      expect(result[1].phase).toBe(ScanPhase.PATIENT_SCANNED);
    });

    it('无事件时返回空数组', () => {
      const record: MedicationAdministrationRecord = {
        recordId: 'r1',
        timestamp: new Date(),
        nurseId: 'nurse1',
        patientId: 'patient1',
        drugCode: 'drug1',
        executionStatus: 'completed'
      };

      expect(processRecord(record, [])).toEqual([]);
      expect(processRecord(record)).toEqual([]);
    });
  });

  describe('辅助函数', () => {
    describe('getPhaseIndex', () => {
      it('返回正确的阶段索引', () => {
        expect(getPhaseIndex(ScanPhase.WAITING)).toBe(0);
        expect(getPhaseIndex(ScanPhase.PATIENT_SCANNED)).toBe(1);
        expect(getPhaseIndex(ScanPhase.DRUG_SCANNED)).toBe(2);
        expect(getPhaseIndex(ScanPhase.VERIFIED)).toBe(3);
        expect(getPhaseIndex(ScanPhase.ADMINISTERED)).toBe(4);
        expect(getPhaseIndex(ScanPhase.COMPLETED)).toBe(5);
      });
    });

    describe('isValidPhase', () => {
      it('正确的阶段名返回 true', () => {
        expect(isValidPhase('WAITING')).toBe(true);
        expect(isValidPhase('PATIENT_SCANNED')).toBe(true);
        expect(isValidPhase('DRUG_SCANNED')).toBe(true);
        expect(isValidPhase('VERIFIED')).toBe(true);
        expect(isValidPhase('ADMINISTERED')).toBe(true);
        expect(isValidPhase('COMPLETED')).toBe(true);
      });

      it('错误的阶段名返回 false', () => {
        expect(isValidPhase('INVALID')).toBe(false);
        expect(isValidPhase('')).toBe(false);
        expect(isValidPhase('waiting')).toBe(false); // 大小写敏感
      });
    });
  });
});