# MetaTrader5-MCP

[繁體中文](./README.zh-TW.md)

A local `stdio` MCP server that turns MetaTrader 5 into an automation backend for EA research:

- write EA source into `MQL5/Experts`
- compile with `MetaEditor64.exe`
- run historical backtests and optimizations with `terminal64.exe /config:...`
- parse MT5 HTML / XML reports into normalized metrics such as net profit, win rate, drawdown, trade count, and optimization results
- persist research runs into an experiment registry so AI agents can compare, track, and iterate on strategies

## Current Scope

Implemented tools:

- `mt5_get_environment`
- `mt5_write_ea_source`
- `mt5_write_set_file`
- `mt5_generate_set_file`
- `mt5_compile_ea`
- `mt5_extract_ea_inputs`
- `mt5_run_backtest`
- `mt5_run_optimization`
- `mt5_run_walk_forward`
- `mt5_backtest_ea_source`
- `mt5_backtest_ea_file`
- `mt5_analyze_report`
- `mt5_analyze_optimization_report`
- `mt5_list_experiments`
- `mt5_get_experiment`
- `mt5_compare_experiments`
- `mt5_slice_performance`

The server now covers more than single backtests:

- structured `.set` generation
- EA input extraction
- normalized optimization XML parsing
- segmented walk-forward validation
- closed-loop `optimizeOnTrain -> best set -> out-of-sample test`
- experiment registry / leaderboard / lineage
- performance slicing

## Requirements

- MetaTrader 5 installed on Windows
- a Strategy Tester environment that can access the symbols and historical data you want to test
- Node.js 22+

Portable MT5 is still strongly recommended for automation, but non-portable setups are supported as long as `MT5_DATA_PATH` points to the real MT5 data directory.

## Install

```bash
npm install
npm run build
```

## Environment Variables

Copy `.env.example` and set at least:

```env
MT5_TERMINAL_PATH=C:\MT5Portable\terminal64.exe
MT5_METAEDITOR_PATH=C:\MT5Portable\metaeditor64.exe
MT5_DATA_PATH=C:\MT5Portable
MT5_PORTABLE_MODE=true
MT5_TIMEOUT_MS=1800000
```

If you are not using portable mode, `MT5_DATA_PATH` must point to the MT5 data folder that contains `MQL5/Experts`.

Optional variables:

```env
MT5_PROFILE=MCPEmpty
MT5_GENERATE_MARKDOWN_REPORT=true
MT5_CLEAN_HTML_REPORT=false
MT5_OUTPUT_LANGUAGE=en
```

`MT5_OUTPUT_LANGUAGE` controls generated user-facing text:

- backtest assessment text
- parsed summary text
- generated Markdown reports
- generated clean HTML reports
- walk-forward warnings

Supported values:

- `en`
- `zh-TW`
- `zh-CN`

## MCP Config Example

```json
{
  "mcpServers": {
    "mt5-backtest": {
      "command": "node",
      "args": [
        "/mnt/d/CodeProject/MT5MCP/dist/index.js"
      ],
      "env": {
        "MT5_TERMINAL_PATH": "C:\\MT5Portable\\terminal64.exe",
        "MT5_METAEDITOR_PATH": "C:\\MT5Portable\\metaeditor64.exe",
        "MT5_DATA_PATH": "C:\\MT5Portable",
        "MT5_PORTABLE_MODE": "true",
        "MT5_TIMEOUT_MS": "1800000",
        "MT5_OUTPUT_LANGUAGE": "en"
      }
    }
  }
}
```

## Install In Codex

This server is a local `stdio` MCP server, so Codex should launch it with `node dist/index.js`.

After `npm install` and `npm run build`, add it with the Codex CLI:

```bash
codex mcp add mt5-backtest \
  --env MT5_TERMINAL_PATH='C:\MT5Portable\terminal64.exe' \
  --env MT5_METAEDITOR_PATH='C:\MT5Portable\metaeditor64.exe' \
  --env MT5_DATA_PATH='C:\MT5Portable' \
  --env MT5_PORTABLE_MODE=true \
  --env MT5_TIMEOUT_MS=1800000 \
  --env MT5_OUTPUT_LANGUAGE=en \
  -- node /absolute/path/to/MetaTrader5-MCP/dist/index.js
```

Verify the server is registered:

```bash
codex mcp list
codex mcp get mt5-backtest --json
```

Codex CLI and the Codex IDE extension share the same MCP configuration. If you prefer editing the config directly, add this to `~/.codex/config.toml`:

```toml
[mcp_servers.mt5-backtest]
command = "node"
args = ["/absolute/path/to/MetaTrader5-MCP/dist/index.js"]

[mcp_servers.mt5-backtest.env]
MT5_TERMINAL_PATH = "C:\\MT5Portable\\terminal64.exe"
MT5_METAEDITOR_PATH = "C:\\MT5Portable\\metaeditor64.exe"
MT5_DATA_PATH = "C:\\MT5Portable"
MT5_PORTABLE_MODE = "true"
MT5_TIMEOUT_MS = "1800000"
MT5_OUTPUT_LANGUAGE = "en"
```

Start a new Codex session after adding the server so the tool list refreshes.

## Install In Claude Code

For Claude Code, the most practical setup is a project-scoped `.mcp.json` checked into the repo.

Create it with the Claude CLI:

```bash
claude mcp add --transport stdio --scope project \
  mt5-backtest \
  --env MT5_TERMINAL_PATH='C:\MT5Portable\terminal64.exe' \
  --env MT5_METAEDITOR_PATH='C:\MT5Portable\metaeditor64.exe' \
  --env MT5_DATA_PATH='C:\MT5Portable' \
  --env MT5_PORTABLE_MODE=true \
  --env MT5_TIMEOUT_MS=1800000 \
  --env MT5_OUTPUT_LANGUAGE=en \
  -- node /absolute/path/to/MetaTrader5-MCP/dist/index.js
```

The resulting `.mcp.json` should look like:

```json
{
  "mcpServers": {
    "mt5-backtest": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/absolute/path/to/MetaTrader5-MCP/dist/index.js"
      ],
      "env": {
        "MT5_TERMINAL_PATH": "C:\\MT5Portable\\terminal64.exe",
        "MT5_METAEDITOR_PATH": "C:\\MT5Portable\\metaeditor64.exe",
        "MT5_DATA_PATH": "C:\\MT5Portable",
        "MT5_PORTABLE_MODE": "true",
        "MT5_TIMEOUT_MS": "1800000",
        "MT5_OUTPUT_LANGUAGE": "en"
      }
    }
  }
}
```

Verify the installation:

```bash
claude mcp list
claude mcp get mt5-backtest
```

Inside Claude Code, run `/mcp` to confirm the server is connected. If you do not want to commit `.mcp.json`, use `--scope local` or `--scope user` instead of `--scope project`.

## Recommended Workflow

1. Call `mt5_get_environment`
2. Use `mt5_extract_ea_inputs` to inspect EA parameters
3. Use `mt5_generate_set_file` or `mt5_write_set_file` to prepare presets / optimization ranges
4. Use `mt5_write_ea_source` or `mt5_backtest_ea_source` to install the EA
5. Use `mt5_compile_ea` to verify compilation
6. Run `mt5_run_backtest`
7. Run `mt5_run_optimization`
8. Run `mt5_run_walk_forward`
9. Use `mt5_list_experiments` and `mt5_compare_experiments` to inspect research history

If you want a one-shot `write -> compile -> backtest -> analyze` flow, use `mt5_backtest_ea_source`.

If the EA already exists on disk and you want to avoid sending the whole source as a tool payload, use `mt5_backtest_ea_file`.

If you want AI-driven parameter search:

1. `mt5_extract_ea_inputs`
2. `mt5_generate_set_file`
3. `mt5_run_optimization`
4. `mt5_run_backtest` or `mt5_run_walk_forward`
5. `mt5_list_experiments` / `mt5_compare_experiments`

If you want a more realistic robustness loop:

1. `mt5_extract_ea_inputs`
2. `mt5_generate_set_file`
3. `mt5_run_walk_forward` with `optimizeOnTrain=true`
4. use `family` to group one research campaign
5. filter by `family` in `mt5_list_experiments`
6. compare families and baselines with `mt5_compare_experiments`

## Local Artifacts

The server creates `.mt5/` in the workspace root:

- `.mt5/configs/` generated MT5 `.ini` files
- `.mt5/reports/` copied HTML / XML reports
- `.mt5/research/experiments/` stored backtest / optimization / walk-forward telemetry
- `.mt5/research/index.json` experiment index for fast filtering and sorting

If `MT5_CLEAN_HTML_REPORT=true`, `.mt5/reports/*.htm` is rewritten into a simplified UTF-8 report that keeps:

- normalized summary metrics
- assessment text
- copied PNG charts
- parsed trade details

The original MT5 report still exists at `mt5ReportPath`.

Each `mt5_run_backtest`, `mt5_run_optimization`, and `mt5_run_walk_forward` call creates an experiment record by default and returns `experimentId`.

You can then use:

- `mt5_get_experiment`
- `mt5_compare_experiments`
- `mt5_slice_performance`

If you pass:

- `family`
- `parentIds`
- `baselineExperimentIds`

those relationships are also persisted into the registry for lineage tracking and baseline comparison.

## Concurrency

Backtests that target the same MT5 data directory are serialized on purpose. Multiple concurrent `/config` runs against the same terminal/profile are a reliable way to corrupt reports or race terminal state.

## Known Limitations

- this server depends on a real local MT5 + MetaEditor installation
- data availability, symbol support, and tester behavior still depend on the terminal and broker environment
- optimization XML parsing currently targets the MT5 Spreadsheet XML structure; unusual broker/build variations may still need more aliases
- `.set` files are written directly by the tool, but the content still has to be acceptable to MT5 itself
- complex multi-position / partial-close / hedging workflows should still be cross-checked against the original deals table
- `optimizeOnTrain=true` requires a `.set` file with optimization ranges
- the registry index is currently `index.json`, not SQLite or an append-only event log

## References

- MetaEditor CLI compilation: <https://www.metatrader5.com/en/metaeditor/help/beginning/integration_ide>
- MT5 `terminal64.exe /config` and `[Tester]` parameters: <https://www.metatrader5.com/en/terminal/help/start_advanced/start>
- MT5 testing report metrics: <https://www.metatrader5.com/en/terminal/help/algotrading/testing_report>
- MCP TypeScript SDK: <https://github.com/modelcontextprotocol/typescript-sdk>
- OpenAI Codex MCP setup: <https://developers.openai.com/learn/docs-mcp>
- Claude Code MCP setup: <https://code.claude.com/docs/en/mcp>
