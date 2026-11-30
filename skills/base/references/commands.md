# qiyub Command Reference

顶层命令（8 个）：`template`、`doctor`、`ticket`、`staff`、`session`、`ipcc`、`wxwork`、`wecall`。共 36 个子操作：24 读 / 12 写。写操作标记 `[写]`，需要 `permissions.mode=readwrite`。所有接口均为 POST。

## 配置与凭据

- 配置发现顺序：`--config` / `QIYUB_CONFIG` > `./qiyub.config.json` > 工具目录的 `qiyub.config.json` > `%APPDATA%\qiyub\config.json`（Linux/macOS `~/.config/qiyub/config.json`）。取第一个存在的文件。
- 配置文件必须含非空 `profiles`，每个 profile 必须有 `baseUrl`（http/https），末尾斜杠会自动去掉。
- profile 选择：`--profile` > `QIYUB_PROFILE` > `defaultProfile` > 若只有一个 profile 则自动选它 > 否则报错。
- 凭据优先级：全局 `QIYUB_APP_KEY`/`QIYUB_APP_SECRET` > profile 的 `appKeyEnv`/`appSecretEnv` 指向的环境变量 > 内联 `appKey`/`appSecret`。全局环境变量优先级最高。
- 工作目录 `.env` 自动加载（不覆盖已设置变量）。
- `timeoutMs` 默认 15000；`--timeout <ms>` 覆盖（最小 1）。`output.format` 默认 auto，`output.maxColWidth` 默认 60。
- `doctor` 的 `appKeySource`/`appSecretSource` 标注来源（`env:<NAME>` 或 `config`），`appKey` 脱敏显示；**不显示 appSecret**。
- HTTP 明文传输时 appKey/appSecret 参与签名会暴露；支持 HTTPS 时改用 `https://`。

配置样例（脱敏）：

```json
{
  "defaultProfile": "test",
  "profiles": {
    "test": {
      "baseUrl": "<base-url>",
      "appKey": "<APP_KEY>",
      "appSecret": "<APP_SECRET>",
      "timeoutMs": 15000,
      "permissions": { "mode": "readonly" }
    },
    "online": {
      "baseUrl": "<base-url>",
      "appKeyEnv": "<APP_KEY_ENV>",
      "appSecretEnv": "<APP_SECRET_ENV>",
      "timeoutMs": 15000,
      "permissions": {
        "mode": "readwrite",
        "deny": ["wecall.*"]
      }
    }
  },
  "output": { "format": "auto", "maxColWidth": 60 }
}
```

## 权限模型

| 字段 | 说明 |
|---|---|
| `mode` | `readonly`（默认）禁止**所有**写；`readwrite` 默认放行 |
| `allow` | 非空时只放行匹配的操作，其余拦截 |
| `deny` | 优先级最高，命中即拦截 |

模式语法：`*`、`read`/`write`、`read.*`/`write.*`、`ticket.*`（命令组全部）、`ticket.create`（精确）。优先级：`deny` > `readonly` 对写的硬阻断 > `allow` 白名单 > 放行。拦截在构建 client 之前完成，被拦截时零请求、exit 3。

写操作 id（12 个）：`ticket.create`、`ticket.modify`、`ticket.batch-modify`、`ticket.finish`、`ticket.transfer`、`session.summary`、`session.export`、`ipcc.submit-summary`、`wxwork.create-task`、`wecall.task-save`、`wecall.task-import`、`wecall.task-start`。其余 24 个为读操作。

## 参数类型与全局参数

- 全局：`--profile`、`--config`、`--format table|json|auto`、`--timeout <ms>`、`-h/--help`、`-v/--version`。另有 `--status`、`--grep`、`--columns` 及每个操作声明的字段 flag。
- 参数类型：
  - `string`：原样
  - `int`：整数
  - `json`：JSON 解析（失败报 `USAGE`）
  - `csv`：逗号拆分并 trim
  - `ms`：纯数字当毫秒，否则 `Date.parse`（失败报 `USAGE`）
  - `bool`：`true|false|1|0`
- `--columns a,b` 指定接口原始字段名；`--grep` 为本地字符串包含匹配（按记录 JSON）。
- `qiyub <命令> --help` 打印该命令的子命令与读写标记。

## 命令与子操作

### `qiyub doctor`（读）

- 实际发一次模板列表请求探活。
- `data`：`{ configPath, profile, baseUrl, host, appKey(脱敏), appKeySource, appSecretSource, timeoutMs, permissions, permissionsConfigured, templateCount, reachable }`。

### `qiyub template`（读）

- `template list`（别名 `ls`）：不接受位置参数。`--status` 默认 -1，只能 -1/0/1；`--grep` 本地过滤；`--columns` 选列。`data`： `{ count, items, total?, totalPage? }`。
- `template fields <templateId>`（别名 `show`/`get`/`detail`）：模板 ID 必须正整数。`data`： `{ templateId, templateName?, fieldCount?, fields? }`；字段默认列含 `fieldId/name/type/required/options/status/hint/id`，选项会汇总为前 5 项预览。

### `qiyub ticket`

读：
- `list`：必填 `--staffId`(int)、`--filterId`(int)；可选 `--limit`、`--offset`、`--sortBy`、`--order`。
- `detail <ticketId>`、`log <ticketId>`：位置参数 ticketId 为正整数。
- `filters`：`--staffId`(int)、`--status`(int，只能 0/1)。

写 `[写]`：
- `create`：必填 `--title`、`--content`；`--uid`（别名 `--userAccount`）与 `--userMobile` 至少给一个；非 `fromType=8` 时需 `--staffId`；`fromType=8` 需 `--userEmail`。可选 `--uniqueId`、`--fromType`、`--userName`、`--userEmail`、`--toEmail`、`--typeId`、`--targetGroupId`、`--targetStaffId`、`--priority`、`--templateId`、`--connectionId`、`--followerIds`(csv)、`--attachments`(json)、`--customFields`(json)、`--properties`(json)。响应解包为 `{ id }`。
- `modify <ticketId>`：必填 `--staffId`、`--type`（0|1|2|3）；`--customId`/`--fieldId` 默认 0（即使未用也发送）；`--value`。`type!=0` 时 `customId` 必须为 0，`type=0` 时 `fieldId` 必须为 0。
- `batch-modify <ticketId>`：必填 `--staffId`、`--customFields`(json)。
- `finish <ticketId>`：必填 `--staffId`；可选 `--comment`、`--attachments`(json)。
- `transfer <ticketId>`：必填 `--staffId`，且 `targetGroupId`/`targetStaffId` 至少给一个；可选 `--comment`、`--attachments`(json)。响应解包为 `{ status }`。

ticket 别名：`ls`→list、`show`→detail、`new`→create、`edit`→modify、`close`→finish。

### `qiyub staff`（读）

- `list`（别名 `ls`）：`--status`(int)、`--role`(int)。
- `detail`（别名 `show`）：`--id`/`--nickname`/`--email`/`--phone`/`--workNumber`/`--realname` 至少给一个。

### `qiyub session`

读：
- `quality`、`attendance`、`workload`、`satisfaction`、`review`：共享 stat 参数 `--model`、`--page`、`--pageSize`、`--startTime`(ms)、`--endTime`(ms)、`--staffGroupList`(csv)、`--staffIdList`(csv)；`review` 另有 `--sessionOrigin`、`--staffIds`(csv)、`--distributeIds`(csv)、`--distributeStaffIds`(csv)。
- `salary-detail`（别名 `salary`）：必填 `--staffId`(int)，可选 `--startTime`(ms)。
- `summary-result`：必填 `--sessionId`。
- `export-check`：必填 `--key`，响应解包为 `{ link }`。
- `export-one`、`export-message`：必填 `--sessionId`。
- `user-profile`：必填 `--sessionId`，`message` 中的 JSON 会被解析。

写 `[写]`：
- `summary`：必填 `--sessionId`。
- `export`：必填 `--start`(ms)、`--end`(ms)，且 start 不晚于 end；响应解包为 `{ key }`。

### `qiyub ipcc`

读：
- `list`：必填 `--startTime`(ms)、`--endTime`(ms)；响应解包 `data` 数组为 `{ list }`。
- `detail`、`summary-result`：必填 `--sessionId`。

写 `[写]`：
- `submit-summary`：必填 `--sessionId`、`--templateId`(int)。

### `qiyub wxwork`

- `query-task`（读）：必填 `--taskId`。
- `create-task` `[写]`：必填 `--requestId`、`--sendUserId`、`--taskType`(1 客户群发 / 2 客户群群发)、`--targetIds`(csv)、`--contents`(json，非空数组)。

### `qiyub wecall`（全部 `[写]`，独立签名通道）

- `task-save`：必填 `--taskName`、`--botId`(int)、`--robotSeat`(int)、`--recall`(int)、`--startType`(int)；可选 `--taskId`(int)；**唯一支持 `--data '<json 对象>'`** 的操作，用于嵌套参数。交叉校验：`lineType=0/3` 需 `didNumbers`、`lineType=1` 需 `linePolicyId`、`startType=1` 需 `executeBeginTime/executeEndTime/cycle/executeTimeInterval`、`flashSms=1` 需 `flashSmsConf`、`hangupSmsMod=1` 需 `hangupSmsAdvancedConf`。
- `task-import`：必填 `--taskId`(int)、`--customerList`(json 数组，1~100 项，每项含 `phone` 与 `properties`)；可选 `--removeRepeat`/`--encryptedPhone`/`--onCall`(bool)。
- `task-start`：必填 `--taskId`(int)。

## 输出与退出码

成功：

```json
{ "ok": true, "command": "ticket", "action": "detail", "profile": "<name>", "host": "<host>", "data": { "...": "..." }, "durationMs": 42 }
```

失败：

```json
{ "ok": false, "command": "ticket", "action": "create", "profile": "<name>", "code": "PERMISSION", "reason": "profile \"test\" 为只读模式，禁止执行写操作 ticket.create。...", "durationMs": 0 }
```

| 退出码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | 业务/上游失败（`UPSTREAM`）、认证失败（`AUTH`）、未知（`UNKNOWN`） |
| 2 | 用法/配置错误（`USAGE`/`PARAM`/`CONFIG`） |
| 3 | 权限拦截（`PERMISSION`，零请求） |
| 4 | 网络/超时（`NETWORK`/`TIMEOUT`） |

`--format`：`auto|table|json`；`auto` 在 TTY 下为 table，管道为 json。`--format json` 时错误信封走 stdout，table 时走 stderr。

## 常用组合

```bash
# 自检
qiyub doctor --format json

# 先取筛选器 id 再查工单列表
qiyub ticket filters --staffId <id> --format json
qiyub ticket list --staffId <id> --filterId <id> --format json

# 工单详情 + 操作日志
qiyub ticket detail <ticketId> --format json
qiyub ticket log <ticketId> --format json

# 会话报表按时间范围
qiyub session workload --model 1 --page 1 --pageSize 100 --startTime '2024-01-01' --endTime '2024-01-02' --format json

# 导出任务：创建（写）→ 查询结果（读）
qiyub session export --start '2024-01-01' --end '2024-01-02' --format json
qiyub session export-check --key <key> --format json
```
