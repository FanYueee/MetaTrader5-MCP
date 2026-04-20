# MetaTrader5-MCP

[English](./README.md)

這是一個本地 `stdio` MCP server，專門把 MetaTrader 5 的 EA 開發流程串起來：

- 把 EA 原始碼寫進 MT5 的 `MQL5/Experts`
- 用 `MetaEditor64.exe` 命令列編譯
- 用 `terminal64.exe /config:...` 觸發歷史回測與最佳化
- 解析 MT5 匯出的 HTML / XML report，整理出淨利、勝率、回撤、交易數、最佳化結果等核心指標
- 把研究流程落地成可重用的 experiment registry，讓 AI 可以累積回測、最佳化、walk-forward 結果

## 目前範圍

已完成：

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

目前不只支援「單次回測 + HTML report 分析」，也已經把第一階段研究流程做進 MCP：

- 結構化 `.set` 產生
- EA input 萃取
- 最佳化 XML 正規化
- walk-forward 分段驗證
- fold 內 `optimizeOnTrain -> best set -> out-of-sample test` 的閉環流程
- experiment registry / leaderboard / lineage
- 績效切片分析

## 需求

- Windows 上已安裝 MetaTrader 5
- 該 MT5 需要能正常打開 Strategy Tester，並已能下載或存取你要測試的商品歷史資料
- Node.js 22+

仍然建議使用專門給自動化的 **portable** MT5，但非 portable 模式也支援，只要 `MT5_DATA_PATH` 指到正確的資料目錄即可。

## 安裝

```bash
npm install
npm run build
```

## 環境變數

複製 `.env.example`，至少設定：

```env
MT5_TERMINAL_PATH=C:\MT5Portable\terminal64.exe
MT5_METAEDITOR_PATH=C:\MT5Portable\metaeditor64.exe
MT5_DATA_PATH=C:\MT5Portable
MT5_PORTABLE_MODE=true
MT5_TIMEOUT_MS=1800000
```

如果不是 portable 模式，`MT5_DATA_PATH` 要指到真正的 MT5 data folder，而且該目錄底下必須看得到 `MQL5/Experts`。

額外可選：

```env
MT5_PROFILE=MCPEmpty
MT5_GENERATE_MARKDOWN_REPORT=true
MT5_CLEAN_HTML_REPORT=false
MT5_OUTPUT_LANGUAGE=zh-TW
```

`MT5_OUTPUT_LANGUAGE` 會控制產生出的使用者文字語系，包括：

- backtest assessment
- summary text
- Markdown report
- clean HTML report
- walk-forward warnings

目前支援：

- `en`
- `zh-TW`
- `zh-CN`

## MCP 設定範例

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
        "MT5_OUTPUT_LANGUAGE": "zh-TW"
      }
    }
  }
}
```

## 安裝到 Codex

這個 server 是本地 `stdio` MCP server，所以 Codex 需要用 `node dist/index.js` 來啟動它。

在 `npm install` 與 `npm run build` 完成後，可以直接用 Codex CLI 加入：

```bash
codex mcp add mt5-backtest \
  --env MT5_TERMINAL_PATH='C:\MT5Portable\terminal64.exe' \
  --env MT5_METAEDITOR_PATH='C:\MT5Portable\metaeditor64.exe' \
  --env MT5_DATA_PATH='C:\MT5Portable' \
  --env MT5_PORTABLE_MODE=true \
  --env MT5_TIMEOUT_MS=1800000 \
  --env MT5_OUTPUT_LANGUAGE=zh-TW \
  -- node /absolute/path/to/MetaTrader5-MCP/dist/index.js
```

加入後可用以下指令確認：

```bash
codex mcp list
codex mcp get mt5-backtest --json
```

Codex CLI 與 Codex IDE extension 會共用同一份 MCP 設定。如果你想直接改設定檔，可在 `~/.codex/config.toml` 加上：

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
MT5_OUTPUT_LANGUAGE = "zh-TW"
```

加入後建議重新開一個 Codex session，讓工具清單重新載入。

## 安裝到 Claude Code

對 Claude Code 來說，最實際的方式通常是使用 project-scoped 的 `.mcp.json`，並把它跟專案一起管理。

可以直接用 Claude CLI 產生：

```bash
claude mcp add --transport stdio --scope project \
  mt5-backtest \
  --env MT5_TERMINAL_PATH='C:\MT5Portable\terminal64.exe' \
  --env MT5_METAEDITOR_PATH='C:\MT5Portable\metaeditor64.exe' \
  --env MT5_DATA_PATH='C:\MT5Portable' \
  --env MT5_PORTABLE_MODE=true \
  --env MT5_TIMEOUT_MS=1800000 \
  --env MT5_OUTPUT_LANGUAGE=zh-TW \
  -- node /absolute/path/to/MetaTrader5-MCP/dist/index.js
```

產生出的 `.mcp.json` 結構應該會像這樣：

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
        "MT5_OUTPUT_LANGUAGE": "zh-TW"
      }
    }
  }
}
```

可用以下方式確認：

```bash
claude mcp list
claude mcp get mt5-backtest
```

在 Claude Code 互動介面裡，可再用 `/mcp` 確認 server 是否真的連上。若你不想把 `.mcp.json` 放進版本控制，可以把 `--scope project` 改成 `--scope local` 或 `--scope user`。

## 推薦工作流

1. 先呼叫 `mt5_get_environment`
2. 用 `mt5_extract_ea_inputs` 看 EA 的 input 結構
3. 用 `mt5_generate_set_file` 或 `mt5_write_set_file` 準備 preset / optimization ranges
4. 用 `mt5_write_ea_source` 或 `mt5_backtest_ea_source` 放入 EA
5. 用 `mt5_compile_ea` 驗證編譯
6. 用 `mt5_run_backtest` 跑單次回測
7. 用 `mt5_run_optimization` 跑最佳化
8. 用 `mt5_run_walk_forward` 做分段穩定性檢查
9. 用 `mt5_list_experiments` / `mt5_compare_experiments` 讀出研究歷史

如果你想把「寫 EA -> 編譯 -> 回測 -> 分析」一次做完，直接用 `mt5_backtest_ea_source`。

如果 EA 已經在本地檔案，想避免把整份程式碼當成 tool payload 傳進來，直接用 `mt5_backtest_ea_file`。

如果你要讓 AI 自己做參數搜索，建議流程是：

1. `mt5_extract_ea_inputs`
2. `mt5_generate_set_file`
3. `mt5_run_optimization`
4. `mt5_run_backtest` 或 `mt5_run_walk_forward`
5. `mt5_list_experiments` / `mt5_compare_experiments`

如果你要讓 AI 做更接近實戰的穩定性驗證，建議改用：

1. `mt5_extract_ea_inputs`
2. `mt5_generate_set_file`
3. `mt5_run_walk_forward`，並設定 `optimizeOnTrain=true`
4. 用 `family` 把同一輪研究串成一個 lineage
5. 用 `mt5_list_experiments` 篩 `family`
6. 用 `mt5_compare_experiments` 比不同 family / baseline

## 本地產物

Server 會在專案根目錄建立 `.mt5/`：

- `.mt5/configs/`：本次產生的 MT5 `.ini` 設定檔
- `.mt5/reports/`：複製回 workspace 的 HTML / XML report
- `.mt5/research/experiments/`：自動記錄的 backtest / optimization / walk-forward JSON telemetry
- `.mt5/research/index.json`：experiment registry 的索引檔，供快速篩選與排序

如果 `MT5_CLEAN_HTML_REPORT=true`，workspace 內的 `.mt5/reports/*.htm` 會被改寫成較精簡的 UTF-8 報表，保留：

- 正規化 summary 指標
- assessment 文字
- 複製回來的 PNG 圖表
- 已解析的 trade details

MT5 原始 HTML 仍然保留在 `mt5ReportPath` 指向的位置。

每次 `mt5_run_backtest`、`mt5_run_optimization`、`mt5_run_walk_forward` 預設都會自動建立 experiment record，回傳 `experimentId`。

後續可以直接拿這個 id 做：

- `mt5_get_experiment`
- `mt5_compare_experiments`
- `mt5_slice_performance`

如果你在 tool input 裡帶入：

- `family`
- `parentIds`
- `baselineExperimentIds`

這些資訊也會被寫進 experiment registry，方便 AI 做 lineage、baseline compare、策略演化追蹤。

## 併發行為

同一個 MT5 data folder 的回測會自動序列化。這是刻意的，因為多個專案同時對同一份 terminal/profile 發出 `/config` 回測，很容易互相踩到 report 與 terminal 狀態。

## 已知限制

- 這個 server 依賴本機真的有 MT5 與 MetaEditor
- MT5 是否能下載到歷史資料、Symbol 是否可測，仍取決於你的 terminal / 帳戶環境
- 最佳化 XML 解析目前以 MT5 匯出的 Spreadsheet XML 結構為主；若 broker / build 輸出格式明顯不同，可能還需要再補 alias
- `.set` 檔由工具直接寫入，但內容格式仍以 MT5 自身可接受的 preset 為準
- 複雜多倉、部分平倉、對沖流程仍建議另外核對原始 deals table
- `optimizeOnTrain=true` 必須提供可最佳化的 `.set` ranges
- experiment index 目前是 `index.json`，還不是 SQLite 或 append-only event log

## 參考依據

- MetaEditor CLI 編譯：<https://www.metatrader5.com/en/metaeditor/help/beginning/integration_ide>
- MT5 `terminal64.exe /config` 與 `[Tester]` 參數：<https://www.metatrader5.com/en/terminal/help/start_advanced/start>
- MT5 測試報表指標定義：<https://www.metatrader5.com/en/terminal/help/algotrading/testing_report>
- MCP TypeScript SDK：<https://github.com/modelcontextprotocol/typescript-sdk>
- OpenAI Codex MCP 設定：<https://developers.openai.com/learn/docs-mcp>
- Claude Code MCP 設定：<https://code.claude.com/docs/en/mcp>
