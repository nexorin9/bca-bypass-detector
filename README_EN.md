# BCA Bypass Detector - Bedside Medication Bypass Detection System

> Analyzes nurse bedside medication execution record timestamp sequences to detect potential safety bypass behaviors

## Project Overview

The Bedside扫码用药绕过行为检测系统 (BCA Bypass Detector) analyzes timestamp sequences from nurse bedside medication execution records. Using a state machine-driven rule engine, it detects abnormal timing patterns such as "scan → quick unbind → administer" and identifies potential safety bypass behaviors. The system outputs suspicious record lists in HTML reports and CSV details, assisting the nursing department/medical affairs department in proactive verification.

## Core Features

- **Multi-format Data Loading**: Supports CSV, JSON, and Excel formats for medication execution records
- **State Machine Engine**: Defines bedside medication closed-loop state transition rules to detect illegal transitions
- **Bypass Behavior Detection**: Supports 5 types of bypass detection (T1-T5)
  - T1: Short time window bypass (immediate medication after scanning)
  - T2: Order reversal bypass
  - T3: Batch rapid execution bypass
  - T4: Unverified unbind bypass
  - T5: Missing step bypass
- **Visual Reports**: Generates HTML reports (with charts) and CSV detail exports
- **CLI Interactive Tool**: Supports both interactive and command-line usage modes

## Tech Stack

- Node.js / TypeScript
- Data parsing: papaparse, xlsx
- CLI: commander, inquirer
- File processing: fs-extra

## Quick Start

### Install Dependencies

```bash
npm install
```

### Build Project

```bash
npm run build
```

### Generate Sample Data

Sample data is pre-configured at `data/sample_normal.csv` (200 normal records) and `data/sample_bypass.csv` (50 bypass records). To regenerate:

```bash
# Run TypeScript generator directly
npx ts-node src/data/sample-data-generator.ts

# Or run after building
npm run build && node dist/data/sample-data-generator.js
```

### Run Detection

```bash
# Using sample data
node dist/cli/index.js --file data/sample_bypass.csv --output ./output

# Interactive mode
node dist/cli/index.js

# Batch detection
node dist/cli/index.js --file data/ --output ./output

# Preview report
node dist/cli/index.js --preview output/report.html
```

## Input Data Format

The system supports CSV, JSON, and Excel formats with completely consistent field meanings, allowing mixed imports.

### CSV Format

| Field | Type | Description | Required |
|-------|------|-------------|----------|
| recordId | string | Unique record identifier | ✅ |
| timestamp | string | Timestamp (ISO 8601) | ✅ |
| nurseId | string | Nurse ID | ✅ |
| patientId | string | Patient ID | ✅ |
| drugCode | string | Drug code | ✅ |
| executionStatus | string | Execution status | ✅ |
| remarks | string | Remarks | ❌ |

**Example**:

```csv
recordId,timestamp,nurseId,patientId,drugCode,executionStatus,remarks
R001,2024-01-15T08:30:00Z,N1001,P2001,D001,completed,
R002,2024-01-15T08:35:00Z,N1002,P2002,D002,completed,Packaging damaged
```

### JSON Format

Supports both JSON array format and object format with `records` key.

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

Or:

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

### Excel Format (.xlsx / .xls)

The first row of the first worksheet in an Excel file must contain column headers. Supported column names (case-insensitive, Chinese column names supported):

| Field | Common Column Name Variants |
|-------|----------------------------|
| recordId | recordId, record_id, 记录ID, id |
| timestamp | timestamp, time, 操作时间, 时间, 操作时间戳 |
| nurseId | nurseId, nurse_id, 护士ID, 护士编号, nurse |
| patientId | patientId, patient_id, 患者ID, 患者编号, patient |
| drugCode | drugCode, drug_code, 药品编码, 药品代码, drug |
| executionStatus | executionStatus, execution_status, 执行状态, 状态 |
| remarks | remarks, 备注, note |

**Notes**:
- The system automatically detects the first worksheet, no need to specify sheet name
- Timestamp columns support: ISO 8601 strings, Unix timestamps (seconds/milliseconds), Excel date serial numbers
- Missing fields will output warnings during loading but will not affect processing of other normal records

## Output Reports

After detection completes, the system generates the following files in the specified output directory:

### HTML Report (report.html)

A complete visual report containing the following sections:

- **Overview Cards**: Displays total detection records, total bypass behaviors, high/medium/low risk counts - key metrics at a glance
- **Bypass Type Distribution Chart**: Pie chart showing the proportion of T1~T5 bypass behaviors, with red-highlighted high-risk types
- **Department Bypass Rankings**: Bar chart showing bypass behavior frequency by department, including comprehensive risk scores (severity weighting: critical=5, high=3, medium=2, low=1)
- **Nurse Bypass Rankings**: Lists high-risk nurse IDs and bypass counts, supporting manual focused attention
- **Time Trend Chart**: Line chart showing bypass behavior distribution over time to identify peak periods
- **Bypass Behavior Details Table**: Sortable, searchable detailed record list with each record annotated by bypass type, severity, and description; supports export

> **Report Preview**: The generated HTML file can be opened directly in a browser, is print-friendly (Ctrl+P), and supports A4 paper printing.

### CSV Export (alerts.csv)

Bypass behavior details, can be imported into Excel for secondary analysis. Fields: alertId, recordId, nurseId, patientId, drugCode, bypassType, severity, description, detectedAt.

### JSON Export (alerts.json)

Program-friendly JSON format, facilitating integration with other hospital systems.

### Summary CSV (summary.csv)

Aggregated statistics by department and nurse dimensions, including comprehensive risk scores, used for nursing department/medical affairs department reporting.

## Custom Configuration

The system supports custom detection rules via configuration files. Configuration files use JSON format and can override all configuration items.

### Creating a Configuration File

Copy `config.example.json` and rename it to `config.json`, then modify parameters as needed:

```bash
cp config.example.json config.json
```

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `timeWindow.*.minMs` | number | 3000 | Minimum time window for each state transition (milliseconds) |
| `timeWindow.*.maxMs` | number | 60000 | Maximum time window for each state transition (milliseconds) |
| `batchThreshold` | number | 5 | Batch execution threshold (maximum executions by same nurse in short time) |
| `severityThresholds.shortWindowCritical` | number | 1000 | Short time window critical threshold (milliseconds), marked as critical if below |
| `severityThresholds.shortWindowHigh` | number | 3000 | Short time window high-risk threshold (milliseconds), marked as high if below |

### Time Window Configuration

The `timeWindow` node contains time window configurations for 5 state transitions:

- `waitingToPatientScanned`: Waiting → Patient scanned
- `patientScannedToDrugScanned`: Patient scanned → Drug scanned
- `drugScannedToVerified`: Drug scanned → Verification
- `verifiedToAdministered`: Verification → Administration
- `administeredToCompleted`: Administration → Completed

### Complete Configuration Example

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

### Using Custom Configuration

Specify the configuration file path via the `--config` parameter:

```bash
node dist/cli/index.js --file data/sample_bypass.csv --config config.json --output ./output
```

You can also choose to use a custom configuration file in interactive mode.

## CLI Complete Parameters

### Main Command

```
bca-bypass-detector <command> [options]
```

### Subcommands

| Command | Description |
|---------|-------------|
| `detect <file>` | Detect bypass behaviors in specified file or directory (default command) |
| `interactive` | Interactive mode, select parameters via Q&A |
| `preview <report>` | Preview existing report files (CSV/JSON) |

### detect Command Parameters

| Parameter | Abbreviation | Description | Default |
|-----------|--------------|-------------|---------|
| `--file <path>` | - | Input file or directory path (supports CSV/JSON/Excel) | Required |
| `--config <path>` | `-c` | Custom configuration file path | Use built-in default |
| `--output <dir>` | `-o` | Output directory | `./output` |
| `--format <type>` | `-f` | Report format: `html`, `csv`, `json`, `all` | `all` |
| `--verbose` | `-v` | Verbose output mode, shows each processing step log | Off |
| `--summary` | `-s` | Summary output mode (prints only key metrics) | Off |
| `--dry-run` | - | Validate data only, do not generate report | Off |

### preview Command Parameters

| Parameter | Abbreviation | Description |
|-----------|--------------|-------------|
| `--interactive` | `-i` | Interactive filter mode (filter by type/severity/nurse) |

### Usage Examples

```bash
# Basic detection
node dist/cli/index.js detect data/sample_bypass.csv

# Specify output directory and format
node dist/cli/index.js detect data/sample_bypass.csv -o ./reports -f html

# Verbose mode
node dist/cli/index.js detect data/sample_bypass.csv -v

# Summary output (key metrics only)
node dist/cli/index.js detect data/sample_bypass.csv -s

# Use custom configuration
node dist/cli/index.js detect data/sample_bypass.csv -c config.json

# Batch detection (directory)
node dist/cli/index.js detect data/ -o ./batch-output

# Interactive mode
node dist/cli/index.js interactive

# Preview existing report
node dist/cli/index.js preview output/alerts.csv -i

# Dry run (data validation only)
node dist/cli/index.js detect data/sample_bypass.csv --dry-run
```

## Project Structure

```
bca-bypass-detector/
├── src/
│   ├── data/           # Data loaders (CSV/JSON/Excel)
│   ├── engine/         # State machine engine
│   ├── detectors/      # Bypass detectors (T1~T5)
│   ├── reports/        # Report generators (HTML/CSV/JSON)
│   └── cli/            # CLI interactive tool
├── data/               # Sample data directory
├── output/             # Detection report output directory (auto-created)
├── README.md
├── package.json
├── tsconfig.json
└── config.example.json # Configuration file template
```

## FAQ

**Q1: What to do when "Required field missing" warning appears during data loading?**

Check if column names in CSV/JSON/Excel match the system-required field names (case-insensitive). Refer to the "Input Data Format" section above and ensure all required fields (recordId, timestamp, nurseId, patientId, drugCode, executionStatus) exist. Excel format supports Chinese column name mapping.

**Q2: How to adjust detection sensitivity (e.g., shorten minimum time window)?**

Specify a custom configuration file via the `--config` parameter:

```bash
node dist/cli/index.js detect data/sample.csv --config config.json
```

Modify `timeWindow.*.minMs` values in `config.example.json` to adjust minimum time windows for each state transition (unit: milliseconds).

**Q3: How to distinguish records from different source files during batch detection?**

During batch detection (directory path input), the system scans all `.csv`, `.json`, `.xlsx`, and `.xls` files in the directory, merges them, and performs unified detection. Each bypass record in the generated HTML report is annotated with the source file path.

**Q4: Generated HTML report won't open, shows "white screen"?**

Please use a modern browser (Chrome, Edge, Firefox, Safari). The report is pure static HTML with embedded styles and charts, requiring no network connection.

**Q5: Large-scale data (>10000 records) takes long to process. Any optimization methods?**

The system has been performance-optimized for large-scale data; 10000 record detection usually completes within 5 seconds. Please ensure you run the compiled `dist/` version via `npm run build` rather than running TypeScript source directly.

**Q6: How to exit interactive mode?**

Press `Ctrl+C` at any time during interactive Q&A; the system will prompt "Cancelled".

**Q7: How is the "Comprehensive Risk Score" in reports calculated?**

Comprehensive Risk Score = Σ(bypass count × severity weight), severity weights: critical=5, high=3, medium=2, low=1. Higher scores indicate more serious bypass risk for that department/nurse.

## License

MIT License

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
