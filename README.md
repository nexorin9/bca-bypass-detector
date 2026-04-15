# 床旁扫码用药绕过行为检测系统

> 分析护士床旁用药执行记录时间戳序列，检测潜在安全绕过行为

## 项目简介

床旁扫码用药绕过行为检测系统（BCA Bypass Detector）用于分析护士床旁用药执行记录的时间戳序列，通过状态机驱动的规则引擎检测「扫码→快速解绑→给药」等非正常时序模式，识别潜在安全绕过行为，输出可疑记录清单 HTML 报告和 CSV 明细，辅助护理部/医务科主动核查。

## 核心功能

- **多格式数据加载**：支持 CSV、JSON、Excel 格式的用药执行记录
- **状态机引擎**：定义床旁用药闭环状态转换规则，检测非法转换
- **绕过行为检测**：支持 5 种绕过类型检测（T1-T5）
  - T1：短时间窗口绕过（扫码后立即给药）
  - T2：顺序颠倒绕过
  - T3：批量快速执行绕过
  - T4：未验证解除绑定绕过
  - T5：缺失步骤绕过
- **可视化报告**：生成 HTML 报告（含图表）和 CSV 明细导出
- **CLI 交互工具**：支持交互式和命令行两种使用方式

## 技术栈

- Node.js / TypeScript
- 数据解析：papaparse、xlsx
- CLI：commander、inquirer
- 文件处理：fs-extra

## 快速开始

### 安装依赖

```bash
npm install
```

### 构建项目

```bash
npm run build
```

### 生成示例数据

示例数据在 `data/sample_normal.csv`（200条正常记录）和 `data/sample_bypass.csv`（50条绕过记录）已预置。如需重新生成：

```bash
# 直接运行 TypeScript 生成器
npx ts-node src/data/sample-data-generator.ts

# 或编译后运行
npm run build && node dist/data/sample-data-generator.js
```

### 运行检测

```bash
# 使用示例数据
node dist/cli/index.js --file data/sample_bypass.csv --output ./output

# 交互式模式
node dist/cli/index.js

# 批量检测
node dist/cli/index.js --file data/ --output ./output

# 预览报告
node dist/cli/index.js --preview output/report.html
```

## 输入数据格式

系统支持 CSV、JSON、Excel 三种数据格式，字段含义完全一致，可混合导入。

### CSV 格式

| 字段 | 类型 | 说明 | 必填 |
|------|------|------|------|
| recordId | string | 记录唯一标识 | ✅ |
| timestamp | string | 时间戳（ISO 8601） | ✅ |
| nurseId | string | 护士工号 | ✅ |
| patientId | string | 患者ID | ✅ |
| drugCode | string | 药品编码 | ✅ |
| executionStatus | string | 执行状态 | ✅ |
| remarks | string | 备注 | ❌ |

**示例**：

```csv
recordId,timestamp,nurseId,patientId,drugCode,executionStatus,remarks
R001,2024-01-15T08:30:00Z,N1001,P2001,D001,completed,
R002,2024-01-15T08:35:00Z,N1002,P2002,D002,completed,药品外包装破损
```

### JSON 格式

支持 JSON 数组格式和含 `records` 键的对象格式。

```json
[
  {
    "recordId": "R001",
    "timestamp": "2024-01-15T08:30:00Z",
    "nurseId": "N1001",
    "patientId": "P2001",
    "drugCode": "D001",
    "executionStatus": "completed",
    "remarks": ""
  }
]
```

或：

```json
{
  "records": [
    {
      "recordId": "R001",
      "timestamp": "2024-01-15T08:30:00Z",
      "nurseId": "N1001",
      "patientId": "P2001",
      "drugCode": "D001",
      "executionStatus": "completed",
      "remarks": ""
    }
  ]
}
```

### Excel 格式（.xlsx / .xls）

Excel 文件第一个工作表的第一行须为列名，支持以下列名（大小写不敏感，支持中文列名）：

| 字段 | 常见列名变体 |
|------|-------------|
| recordId | recordId、record_id、记录ID、id |
| timestamp | timestamp、time、操作时间、时间、操作时间戳 |
| nurseId | nurseId、nurse_id、护士ID、护士编号、nurse |
| patientId | patientId、patient_id、患者ID、患者编号、patient |
| drugCode | drugCode、drug_code、药品编码、药品代码、drug |
| executionStatus | executionStatus、execution_status、执行状态、状态 |
| remarks | remarks、备注、note |

**说明**：
- 系统自动检测第一个工作表，无需指定 sheet 名称
- 时间戳列支持：ISO 8601 字符串、Unix 时间戳（秒/毫秒）、Excel 日期序列号
- 缺失字段会在加载时输出警告，但不影响其他正常记录的处理

## 输出报告

检测完成后，系统在指定输出目录下生成以下文件：

### HTML 报告（report.html）

完整的可视化报告，包含以下章节：

- **概览卡片区**：显示检测记录总数、绕过行为总数、高危/中危/低危数量，关键指标一目了然
- **绕过类型分布图**：饼图展示 T1~T5 各类绕过行为的占比，红色系高危类型突出显示
- **科室绕过排行榜**：柱状图展示各科室绕过行为发生频次，含综合风险分（严重度加权：critical=5, high=3, medium=2, low=1）
- **护士绕过排行榜**：列出高风险护士工号及绕过次数，支持人工重点关注
- **时间趋势图**：折线图展示绕过行为随时间的分布，识别高峰时段
- **绕过行为明细表**：可排序、可搜索的详细记录列表，每条记录标注绕过类型、严重度、描述，支持导出

> **报告预览**：生成的 HTML 文件可直接用浏览器打开，打印友好（Ctrl+P），支持 A4 纸打印。

### CSV 导出（alerts.csv）

绕过行为明细，可导入 Excel 进行二次分析。字段：alertId、recordId、nurseId、patientId、drugCode、bypassType、severity、description、detectedAt。

### JSON 导出（alerts.json）

程序友好的 JSON 格式，便于与医院其他系统对接。

### 汇总 CSV（summary.csv）

按科室和护士维度的聚合统计，含综合风险分，用于护理部/医务科汇报。

## 自定义配置

系统支持通过配置文件自定义检测规则。配置文件采用 JSON 格式，可覆盖以下所有配置项。

### 创建配置文件

复制 `config.example.json` 并重命名为 `config.json`，然后根据需要修改各项参数：

```bash
cp config.example.json config.json
```

### 配置项说明

| 配置项 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `timeWindow.*.minMs` | number | 3000 | 各状态转换最小时间窗口（毫秒） |
| `timeWindow.*.maxMs` | number | 60000 | 各状态转换最大时间窗口（毫秒） |
| `batchThreshold` | number | 5 | 批量执行阈值（同一护士短时间内的最大执行数） |
| `severityThresholds.shortWindowCritical` | number | 1000 | 短时间窗口临界值（毫秒），低于此值标记为 critical |
| `severityThresholds.shortWindowHigh` | number | 3000 | 短时间窗口高危值（毫秒），低于此值标记为 high |

### 时间窗口配置

`timeWindow` 节点下包含 5 个状态转换的时间窗口配置：

- `waitingToPatientScanned`：等待 → 患者扫描
- `patientScannedToDrugScanned`：患者扫描 → 药品扫描
- `drugScannedToVerified`：药品扫描 → 核对验证
- `verifiedToAdministered`：核对验证 → 给药执行
- `administeredToCompleted`：给药执行 → 完成

### 完整配置示例

```json
{
  "timeWindow": {
    "waitingToPatientScanned": { "minMs": 3000, "maxMs": 60000 },
    "patientScannedToDrugScanned": { "minMs": 3000, "maxMs": 60000 },
    "drugScannedToVerified": { "minMs": 3000, "maxMs": 60000 },
    "verifiedToAdministered": { "minMs": 3000, "maxMs": 60000 },
    "administeredToCompleted": { "minMs": 3000, "maxMs": 60000 }
  },
  "batchThreshold": 5,
  "severityThresholds": {
    "shortWindowCritical": 1000,
    "shortWindowHigh": 3000
  }
}
```

### 使用自定义配置

通过 `--config` 参数指定配置文件路径：

```bash
node dist/cli/index.js --file data/sample_bypass.csv --config config.json --output ./output
```

也可以在交互式模式下选择使用自定义配置文件。

## CLI 完整参数

### 主命令

```
bca-bypass-detector <command> [options]
```

### 子命令

| 命令 | 说明 |
|------|------|
| `detect <file>` | 检测指定文件或目录中的绕过行为（默认命令） |
| `interactive` | 交互式模式，通过问答选择参数 |
| `preview <report>` | 预览已有报告文件（CSV/JSON） |

### detect 命令参数

| 参数 | 缩写 | 说明 | 默认值 |
|------|------|------|--------|
| `--file <path>` | - | 输入文件或目录路径（支持 CSV/JSON/Excel） | 必填 |
| `--config <path>` | `-c` | 自定义配置文件路径 | 使用内置默认配置 |
| `--output <dir>` | `-o` | 输出目录 | `./output` |
| `--format <type>` | `-f` | 报告格式：`html`、`csv`、`json`、`all` | `all` |
| `--verbose` | `-v` | 详细输出模式，显示处理每步日志 | 关闭 |
| `--summary` | `-s` | 简要输出模式（只打印关键指标） | 关闭 |
| `--dry-run` | - | 只验证数据，不生成报告 | 关闭 |

### preview 命令参数

| 参数 | 缩写 | 说明 |
|------|------|------|
| `--interactive` | `-i` | 交互式筛选模式（按类型/严重度/护士筛选） |

### 使用示例

```bash
# 基础检测
node dist/cli/index.js detect data/sample_bypass.csv

# 指定输出目录和格式
node dist/cli/index.js detect data/sample_bypass.csv -o ./reports -f html

# 详细模式
node dist/cli/index.js detect data/sample_bypass.csv -v

# 简要输出（只看统计摘要）
node dist/cli/index.js detect data/sample_bypass.csv -s

# 使用自定义配置
node dist/cli/index.js detect data/sample_bypass.csv -c config.json

# 批量检测（目录）
node dist/cli/index.js detect data/ -o ./batch-output

# 交互式模式
node dist/cli/index.js interactive

# 预览已有报告
node dist/cli/index.js preview output/alerts.csv -i

# Dry run（只验证数据）
node dist/cli/index.js detect data/sample_bypass.csv --dry-run
```

## 项目结构

```
bca-bypass-detector/
├── src/
│   ├── data/           # 数据加载器（CSV/JSON/Excel）
│   ├── engine/         # 状态机引擎
│   ├── detectors/      # 绕过检测器（T1~T5）
│   ├── reports/        # 报告生成器（HTML/CSV/JSON）
│   └── cli/            # CLI 交互工具
├── data/               # 示例数据目录
├── output/             # 检测报告输出目录（自动创建）
├── README.md
├── package.json
├── tsconfig.json
└── config.example.json # 配置文件模板
```

## 常见问题

**Q1: 数据加载时提示"必填字段缺失"怎么办？**

检查 CSV/JSON/Excel 中的列名是否与系统要求的字段名一致（大小写不敏感）。可参考上文的「输入数据格式」章节，确认必填字段（recordId、timestamp、nurseId、patientId、drugCode、executionStatus）均已存在。Excel 格式支持中文列名映射。

**Q2: 如何调整检测灵敏度（比如缩短最短时间窗口）？**

通过 `--config` 参数指定自定义配置文件，例如：

```bash
node dist/cli/index.js detect data/sample.csv --config config.json
```

修改 `config.example.json` 中的 `timeWindow.*.minMs` 值可调整各状态转换的最小时间窗口（单位：毫秒）。

**Q3: 批量检测时如何区分不同来源文件的记录？**

批量检测（传入目录路径）时，系统会扫描目录下所有 `.csv`、`.json`、`.xlsx`、`.xls` 文件，合并后统一检测。生成的 HTML 报告中每条绕过记录均标注来源文件路径。

**Q4: 生成的 HTML 报告无法打开，提示"白屏"？**

请使用现代浏览器（Chrome、Edge、Firefox、Safari）打开。报告为纯静态 HTML，内嵌所有样式和图表，无需网络连接。

**Q5: 大规模数据（>10000 条）处理时间很长，有优化方法吗？**

系统已针对大规模数据做了性能优化，10000 条记录检测通常在 5 秒内完成。请确保使用 `npm run build` 编译后的 `dist/` 版本运行，而非直接运行 TypeScript 源码。

**Q6: 交互式模式下如何退出？**

在交互式问答中，按 `Ctrl+C` 可随时退出，系统会提示"已取消"。

**Q7: 报告中的"综合风险分"是如何计算的？**

综合风险分 = Σ(绕过次数 × 严重度权重)，严重度权重：critical=5, high=3, medium=2, low=1。分数越高，表示该科室/护士的绕过风险越严重。

## 许可协议

MIT License

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
