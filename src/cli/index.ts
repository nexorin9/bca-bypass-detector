/**
 * CLI 交互界面
 * 床旁扫码用药绕过行为检测系统的命令行工具
 */

import { Command } from 'commander';
import * as path from 'path';
import * as fs from 'fs';
import inquirer from 'inquirer';
import { DataLoader } from '../data/index.js';
import { BypassDetector } from '../detectors/index.js';
import { generateAllReports, generateSingleReport } from '../reports/index.js';
import { loadConfig } from '../engine/config.js';
import { DEFAULT_CONFIG } from '../data/types.js';
import { previewReport } from './previewer.js';
import {
  createProgressIndicator,
  createPerformanceLogger,
  withPerformanceTracking,
  type ProgressIndicator,
  type PerformanceLogger
} from './progress.js';

/**
 * CLI 应用类
 */
class CLI {
  private verbose: boolean = false;
  private summaryOnly: boolean = false;
  private progress!: ProgressIndicator;
  private perfLogger!: PerformanceLogger;

  /**
   * 打印详细日志
   */
  private log(...args: unknown[]): void {
    if (this.verbose) {
      console.log('[INFO]', ...args);
    }
  }

  /**
   * 打印警告
   */
  private warn(...args: unknown[]): void {
    console.warn('[WARN]', ...args);
  }

  /**
   * 打印错误
   */
  private error(...args: unknown[]): void {
    console.error('[ERROR]', ...args);
  }

  /**
   * 运行检测
   */
  private async runDetect(
    file: string,
    options: Record<string, string | boolean | undefined>
  ): Promise<void> {
    // 初始化进度指示器和性能日志
    const outputDir = (options.output as string) || './output';
    const reportDir = path.resolve(outputDir);
    this.progress = createProgressIndicator();
    this.perfLogger = createPerformanceLogger(reportDir);

    try {
      const filePath = file;
      const format = (options.format as string) || 'all';
      const configPath = options.config as string | undefined;
      const dryRun = (options.dryRun as boolean) || false;

      this.log('开始检测...');
      this.log(`输入文件: ${filePath}`);
      this.log(`输出目录: ${outputDir}`);
      this.perfLogger.log(`=== 检测开始 ===`);
      this.perfLogger.log(`输入文件: ${filePath}`);
      this.perfLogger.log(`输出目录: ${outputDir}`);

      // 加载配置
      let config = DEFAULT_CONFIG;
      if (configPath) {
        this.log(`加载配置文件: ${configPath}`);
        this.perfLogger.log(`加载配置文件: ${configPath}`);
        config = await withPerformanceTracking(
          this.perfLogger,
          '加载配置文件',
          () => loadConfig(configPath!),
          configPath
        );
      }

      // 检查输入路径
      if (!fs.existsSync(filePath)) {
        this.error(`文件不存在: ${filePath}`);
        process.exit(1);
      }

      // 判断是文件还是目录
      const isDirectory = fs.statSync(filePath).isDirectory();

      // 加载数据
      const dataLoader = new DataLoader();
      let records;

      if (isDirectory) {
        this.log('批量模式: 扫描目录下的所有文件');
        const files = this.scanDirectory(filePath);
        this.log(`找到 ${files.length} 个文件`);
        this.perfLogger.log(`批量模式: 找到 ${files.length} 个文件`);

        records = await withPerformanceTracking(
          this.perfLogger,
          '加载数据（批量模式）',
          () => dataLoader.load(files),
          `文件数: ${files.length}`
        );
      } else {
        records = await withPerformanceTracking(
          this.perfLogger,
          '加载数据',
          () => dataLoader.load([filePath]),
          `单文件模式`
        );
      }

      this.perfLogger.log(`加载了 ${records.length} 条记录`);
      this.log(`加载了 ${records.length} 条记录`);

      if (records.length === 0) {
        this.warn('没有找到任何记录');
        this.perfLogger.log(`警告: 没有找到任何记录`);
        return;
      }

      // 执行检测
      this.perfLogger.startStep('执行绕过检测', `记录数: ${records.length}`);
      this.progress.start('正在执行绕过检测...');

      const detector = new BypassDetector(config);
      const detectStartTime = Date.now();
      const alerts = detector.detect(records);
      const detectDuration = Date.now() - detectStartTime;

      this.perfLogger.endStep('执行绕过检测');
      this.perfLogger.log(`检测完成: 发现 ${alerts.length} 个绕过行为，耗时 ${detectDuration}ms`);
      this.progress.info(`检测完成: 发现 ${alerts.length} 个绕过行为`);

      // 获取排行榜数据
      this.perfLogger.startStep('聚合分析');
      const nurseRanking = detector.aggregateByNurse(alerts);
      const deptRanking = detector.aggregateByDept(alerts);
      this.perfLogger.endStep('聚合分析');

      // 获取统计信息
      const stats = detector.getStats(alerts);

      if (this.summaryOnly) {
        // 简要输出模式
        this.printSummary(stats);
      } else {
        // 详细输出模式
        this.printDetailedResults(stats, alerts);
      }

      // 生成报告
      if (!dryRun && alerts.length > 0) {
        this.progress.start('正在生成报告...');

        if (format === 'all') {
          await withPerformanceTracking(
            this.perfLogger,
            '生成报告（all格式）',
            async () => {
              const paths = generateAllReports(alerts, records, { outputDir: reportDir, nurseRanking, deptRanking });
              this.perfLogger.log(`HTML报告: ${paths.htmlPath}`);
              this.perfLogger.log(`CSV报告: ${paths.csvPath}`);
              this.perfLogger.log(`JSON报告: ${paths.jsonPath}`);
              this.log('报告已生成:');
              this.log(`  HTML: ${paths.htmlPath}`);
              this.log(`  CSV: ${paths.csvPath}`);
              this.log(`  JSON: ${paths.jsonPath}`);
              if (paths.summaryCsvPath) {
                this.log(`  汇总: ${paths.summaryCsvPath}`);
              }
            },
            `输出目录: ${reportDir}`
          );
        } else {
          const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
          const targetDir = path.join(reportDir, `report-${timestamp}`);

          // 确保输出目录存在
          fs.mkdirSync(targetDir, { recursive: true });

          const ext = format === 'html' ? 'html' : format === 'csv' ? 'csv' : 'json';
          const outputPath = path.join(targetDir, `report.${ext}`);

          await withPerformanceTracking(
            this.perfLogger,
            `生成报告（${format}格式）`,
            async () => {
              generateSingleReport({
                alerts,
                records,
                outputPath,
                format: format as 'html' | 'csv' | 'json' | 'summary',
                nurseRanking,
                deptRanking
              });
            },
            `输出文件: ${outputPath}`
          );

          this.log(`报告已生成: ${outputPath}`);
        }

        this.progress.succeed('报告生成完成');
      } else if (dryRun) {
        this.log('Dry run 模式，未生成报告');
        this.perfLogger.log('Dry run 模式，未生成报告');
      }

      this.perfLogger.log(`=== 检测完成 ===`);
      this.log('检测完成');
    } catch (error) {
      this.perfLogger.log(`错误: ${error}`);
      this.progress.fail(`检测失败: ${error}`);
      this.error('检测失败:', error);
      process.exit(1);
    }
  }

  /**
   * 扫描目录下的所有支持格式文件
   */
  private scanDirectory(dirPath: string): string[] {
    const supportedExtensions = ['.csv', '.json', '.xlsx', '.xls'];
    const files: string[] = [];

    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (supportedExtensions.includes(ext)) {
          files.push(fullPath);
        }
      } else if (entry.isDirectory()) {
        // 递归扫描子目录
        files.push(...this.scanDirectory(fullPath));
      }
    }

    return files;
  }

  /**
   * 打印简要统计
   */
  private printSummary(stats: {
    total: number;
    bySeverity: Record<string, number>;
    byType: Record<string, number>;
  }): void {
    console.log('\n========== 检测结果摘要 ==========\n');
    console.log(`绕过行为总数: ${stats.total}`);
    console.log('\n按严重度:');
    console.log(`  严重 (Critical): ${stats.bySeverity.critical || 0}`);
    console.log(`  高危 (High): ${stats.bySeverity.high || 0}`);
    console.log(`  中危 (Medium): ${stats.bySeverity.medium || 0}`);
    console.log(`  低危 (Low): ${stats.bySeverity.low || 0}`);
    console.log('\n按类型:');
    for (const [type, count] of Object.entries(stats.byType)) {
      console.log(`  ${type}: ${count}`);
    }
    console.log('');
  }

  /**
   * 打印详细结果
   */
  private printDetailedResults(
    stats: {
      total: number;
      bySeverity: Record<string, number>;
      byType: Record<string, number>;
      byNurse: Record<string, number>;
      byDepartment: Record<string, number>;
    },
    alerts: Array<{ alertId: string; recordId: string; bypassType: string; severity: string; description: string }>
  ): void {
    console.log('\n========== 检测结果详情 ==========\n');
    console.log(`绕过行为总数: ${stats.total}`);
    console.log('\n按严重度:');
    console.log(`  严重 (Critical): ${stats.bySeverity.critical || 0}`);
    console.log(`  高危 (High): ${stats.bySeverity.high || 0}`);
    console.log(`  中危 (Medium): ${stats.bySeverity.medium || 0}`);
    console.log(`  低危 (Low): ${stats.bySeverity.low || 0}`);

    console.log('\n按绕过类型:');
    for (const [type, count] of Object.entries(stats.byType)) {
      console.log(`  ${type}: ${count}`);
    }

    console.log('\n按科室 (Top 10):');
    const topDepts = Object.entries(stats.byDepartment)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10);
    for (const [dept, count] of topDepts) {
      console.log(`  ${dept}: ${count}`);
    }

    console.log('\n按护士 (Top 10):');
    const topNurses = Object.entries(stats.byNurse)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10);
    for (const [nurse, count] of topNurses) {
      console.log(`  ${nurse}: ${count}`);
    }

    // 打印前 10 条告警详情
    if (alerts.length > 0) {
      console.log('\n绕过行为明细 (前 10 条):');
      console.log('-'.repeat(80));
      for (const alert of alerts.slice(0, 10)) {
        console.log(`[${alert.severity.toUpperCase()}] ${alert.bypassType}`);
        console.log(`  记录ID: ${alert.recordId}`);
        console.log(`  描述: ${alert.description}`);
        console.log('');
      }
    }
  }

  /**
   * 运行交互式检测
   */
  private async runInteractive(): Promise<void> {
    console.log('\n========== 床旁扫码用药绕过行为检测系统 ==========\n');

    try {
      const answers = await inquirer.prompt([
        {
          type: 'input',
          name: 'filePath',
          message: '请输入数据文件路径（CSV/JSON/Excel）:',
          validate: (input: string) => {
            if (!input.trim()) return '请输入文件路径';
            if (!fs.existsSync(input)) return '文件不存在，请重新输入';
            return true;
          }
        },
        {
          type: 'input',
          name: 'outputDir',
          message: '请输入输出目录路径:',
          default: './output'
        },
        {
          type: 'list',
          name: 'format',
          message: '请选择报告格式:',
          choices: ['all', 'html', 'csv', 'json'],
          default: 'all'
        },
        {
          type: 'confirm',
          name: 'useCustomConfig',
          message: '是否使用自定义配置文件?'
        },
        {
          type: 'input',
          name: 'configPath',
          message: '请输入配置文件路径:',
          when: (answers: Record<string, unknown>) => answers.useCustomConfig === true,
          validate: (input: string) => {
            if (!input.trim()) return '请输入配置文件路径';
            if (!fs.existsSync(input)) return '配置文件不存在';
            return true;
          }
        }
      ]);

      // 执行检测
      await this.runDetect(answers.filePath as string, {
        output: answers.outputDir as string,
        format: answers.format as string,
        config: answers.configPath as string | undefined
      });
    } catch (error) {
      if ((error as Error).name === 'ExitPromptError') {
        console.log('\n已取消');
      } else {
        this.error('交互式检测失败:', error);
      }
    }
  }

  /**
   * 运行报告预览
   */
  private async runPreview(
    reportPath: string,
    options: { interactive?: boolean } = {}
  ): Promise<void> {
    if (!fs.existsSync(reportPath)) {
      this.error(`报告文件不存在: ${reportPath}`);
      process.exit(1);
    }

    await previewReport(reportPath, options);
  }

  /**
   * 执行 CLI
   */
  async run(argv: string[]): Promise<void> {
    const program = new Command();

    program
      .name('bca-bypass-detector')
      .description('床旁扫码用药绕过行为检测系统 - 分析护士床旁用药执行记录时间戳序列，检测潜在安全绕过行为')
      .version('1.0.0');

    // 主检测命令
    program
      .command('detect')
      .description('检测绕过行为')
      .argument('<file>', '输入文件路径（支持 CSV/JSON/Excel）或目录路径')
      .option('-c, --config <path>', '配置文件路径')
      .option('-o, --output <dir>', '输出目录', './output')
      .option('-f, --format <type>', '报告格式: html|csv|json|all', 'all')
      .option('-v, --verbose', '详细输出模式')
      .option('-s, --summary', '简要输出模式（只打印关键指标）')
      .option('--dry-run', '只验证数据不生成报告')
      .action(async (file: string, options: Record<string, unknown>) => {
        this.verbose = options.verbose as boolean;
        this.summaryOnly = options.summary as boolean;
        await this.runDetect(file, options as Record<string, string | boolean | undefined>);
      });

    // 交互式检测命令
    program
      .command('interactive')
      .description('交互式模式检测绕过行为')
      .action(async () => {
        await this.runInteractive();
      });

    // 预览报告命令
    program
      .command('preview')
      .description('预览已有报告')
      .argument('<report>', '报告文件路径（CSV/JSON）')
      .option('-i, --interactive', '交互式筛选模式')
      .action(async (report: string, options: Record<string, unknown>) => {
        await this.runPreview(report, { interactive: options.interactive as boolean });
      });

    await program.parseAsync(argv);
  }
}

// 创建 CLI 实例并运行
const cli = new CLI();
cli.run(process.argv).catch(error => {
  console.error('CLI 执行失败:', error);
  process.exit(1);
});

// 导出 CLI 类（供其他模块使用）
export { CLI };
