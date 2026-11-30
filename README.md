# qiyub — 七鱼 OpenAPI CLI

把 `D:/workspace/sdk/qiyu` 里的七鱼接口封装成命令行工具。统一 JSON 信封、`table|json` 输出、退出码 `0/1/2/3/4`。

**所有写操作都受 profile 权限配置控制。权限拦截发生在请求发出之前，被拦截时退出码为 3，不会碰服务端。**

## 安装

```bash
cd D:/workspace/tools/qiyuBuddy
npm install
npm run build
npm link          # 之后可直接用 qiyub
```

## 配置

```bash
cp qiyub.config.example.json qiyub.config.json   # 已被 .gitignore 忽略
```

`qiyub.config.json` 支持多 profile：

```json
{
  "defaultProfile": "test",
  "profiles": {
    "test": {
      "baseUrl": "http://qiyukf.com",
      "appKey": "…",
      "appSecret": "…",
      "permissions": { "mode": "readonly" }
    },
    "online": {
      "baseUrl": "http://qiyukf.com",
      "appKeyEnv": "QIYUB_ONLINE_KEY",
      "appSecretEnv": "QIYUB_ONLINE_SECRET",
      "permissions": {
        "mode": "readwrite",
        "allow": ["ticket.list", "ticket.detail", "ticket.create"],
        "deny": ["wecall.*"]
      }
    }
  },
  "output": { "format": "auto", "maxColWidth": 60 }
}
```

凭据来源优先级：环境变量 `QIYUB_APP_KEY` / `QIYUB_APP_SECRET` → profile 的 `appKeyEnv` / `appSecretEnv` → 内联 `appKey` / `appSecret`。工作目录下的 `.env` 会自动加载，不覆盖已有环境变量。

**安全提示**：`baseUrl` 用 `http://` 时，appKey、appSecret 参与签名的请求体和响应会明文传输。如果服务端支持 HTTPS，务必改用 `https://`。示例配置沿用 PHP SDK 文档里的 `http://` 形式，上线前请自行确认。

配置文件查找顺序：`--config` → `QIYUB_CONFIG` → `./qiyub.config.json` → 工具目录的 `qiyub.config.json` → `%APPDATA%\qiyub\config.json`（Linux/macOS 为 `~/.config/qiyub/config.json`）。

## 权限控制

每个 profile 的 `permissions` 块：

| 字段 | 取值 | 说明 |
|---|---|---|
| `mode` | `readonly`（默认）/ `readwrite` | `readonly` 禁止**所有**写操作；`readwrite` 默认放开 |
| `allow` | 操作模式数组 | 非空时，只允许匹配的操作，其余一律拦截 |
| `deny` | 操作模式数组 | 优先级最高，命中即拦截 |

模式语法：

- `*` —— 全部操作
- `read` / `write` —— 按读写性质
- `ticket.*` —— 某个命令组下的全部操作
- `ticket.create` —— 精确某个操作

优先级：`deny` > `readonly` 对写的阻断 > `allow` 白名单 > 放行。
**`readonly` 对写操作是硬阻断**：即使 `allow` 里写了 `ticket.create` 也不会开放。要开放写操作必须把 `mode` 改成 `readwrite`，再用 `allow`/`deny` 收窄范围。

典型场景：测试环境只读，线上只允许查工单和创建工单，禁止外呼。

```json
"permissions": { "mode": "readonly" }
```

```json
"permissions": {
  "mode": "readwrite",
  "allow": ["ticket.*", "staff.list"],
  "deny": ["ticket.finish", "wecall.*"]
}
```

被拦截时的 JSON 信封：

```json
{
  "ok": false,
  "command": "ticket",
  "action": "ticket.create",
  "profile": "test",
  "code": "PERMISSION",
  "reason": "profile \"test\" 为只读模式，禁止执行写操作 ticket.create。如需开放，请设置 profiles.test.permissions.mode = \"readwrite\"",
  "durationMs": 0
}
```

`qiyub doctor` 会显示当前 profile 实际生效的权限策略。

## 命令

`qiyub <命令> --help` 查看该命令的全部子命令。所有接口均为 POST。全局参数：`--profile`、`--config`、`--format`、`--timeout`、`-h`、`-v`。

标记 `[写]` 的子命令需要 `permissions.mode = "readwrite"` 且未被 `deny` 命中。

### template — 工单模板（读）

```bash
qiyub template list [--status -1|0|1] [--grep 关怀] [--columns id,name]
qiyub template fields <templateId> [--columns fieldId,name,type]
```

### ticket — 工单

```bash
# 读
qiyub ticket list --staffId 123 --filterId 1 [--limit 20 --offset 0 --sortBy ct --order desc]
qiyub ticket detail <ticketId>
qiyub ticket log <ticketId>
qiyub ticket filters [--staffId 123 --status 1]

# 写
qiyub ticket create --title 标题 --content 内容 --staffId 123 --uid user1
qiyub ticket modify <ticketId> --staffId 123 --type 0 --value 新值
qiyub ticket batch-modify <ticketId> --staffId 123 --customFields '[{"fieldId":1,"value":"x"}]'
qiyub ticket finish <ticketId> --staffId 123 --comment 已完成
qiyub ticket transfer <ticketId> --staffId 123 --targetGroupId 9
```

`create` 的 `--uid` 映射到接口字段 `uid`；`uid` 与 `userMobile` 至少给一个。`modify` 的 `customId`/`fieldId` 即使为 0 也会显式发送（SDK 的校验要求）。

### staff — 客服账号（读）

```bash
qiyub staff list [--status 1 --role 0]
qiyub staff detail [--id 123 | --nickname 张三 | --phone 138…]
```

### session — 会话报表与导出

```bash
# 读
qiyub session quality|attendance|workload|satisfaction [--model 1 --page 1 --pageSize 100 --startTime "2024-01-01" --endTime "2024-01-02"]
qiyub session salary-detail --staffId 123 --startTime "2024-01-01"
qiyub session review [--sessionOrigin 0 --staffIds 1,2]
qiyub session summary-result --sessionId <id>
qiyub session export-check --key <key>
qiyub session export-one|export-message|user-profile --sessionId <id>

# 写
qiyub session summary --sessionId <id>
qiyub session export --start "2024-01-01" --end "2024-01-02"
```

`startTime`/`endTime`/`start`/`end` 接受 `YYYY-MM-DD[ HH:mm:ss]` 或毫秒时间戳。

### ipcc — 在线会话（读为主）

```bash
qiyub ipcc list --startTime "2024-01-01" --endTime "2024-01-02"
qiyub ipcc detail --sessionId <id>
qiyub ipcc summary-result --sessionId <id>
qiyub ipcc submit-summary --sessionId <id> --templateId 123     # 写
```

### wxwork — 企业微信消息任务

```bash
qiyub wxwork query-task --taskId <id>                            # 读
qiyub wxwork create-task --requestId r1 --sendUserId u1 --taskType 1 --targetIds a,b --contents '[{"contentId":"c1","contentType":1,"text":"hi"}]'   # 写
```

### wecall — 外呼任务（全部为写）

外呼接口使用独立签名（`X-YS-APIKEY` / `X-YS-TIME` / `X-YS-SIGNATURE`，HMAC-SHA256，毫秒时间戳，无 `/openapi/` 前缀），CLI 已单独实现。

```bash
qiyub wecall task-save --taskName 任务 --botId 2 --robotSeat 3 --recall 0 --startType 0 \
  --data '{"lineType":3,"didNumbers":["4000000000"]}'
qiyub wecall task-import --taskId 8 --customerList '[{"phone":"138…","properties":{}}]'
qiyub wecall task-start --taskId 8
```

`--data` 只在 `wecall task-save` 上可用，用于传复杂嵌套参数；其余命令传 `--data` 会直接报错。

## 输出

- `table`：key-value 摘要 + 表格；`json`：完整信封 `{ ok, command, action, profile, host, data, warnings?, durationMs }`
- `--columns a,b` 写接口原始字段名
- 退出码：`0` 成功 / `1` 业务或上游失败 / `2` 用法或配置错误 / `3` 权限拦截 / `4` 网络或超时

## 实现要点

- 接口路径、字段名严格照抄 PHP SDK，包括 `statistic/staffworklod`、`v2/ticket/new/detail`、`wecall/v1/task/importCustomerWhitResult` 等原始拼写。
- 部分接口把数据放在 `message` 里（JSON 字符串或纯文本），CLI 按接口类型分别解包：创建工单取 `message` 作为 `id`，转派取 `status`，用户画像解析 `message` 里的 JSON。
- `baseUrl` 末尾斜杠会自动去掉，避免拼出 `//openapi/`。
- 所有写命令在参数校验和权限检查之后才发请求；参数错误同样不会发请求。

## 测试

```bash
npm test          # 签名 / 配置解析 / 权限 / 接口映射 / CLI 信封
npm run build
npm run typecheck
```

## 作为 Plugin 安装（AI agent 推荐）

CLI `undefined` 随 plugin 包一起分发在插件根目录 `bin/`，插件启用后自动进入 PATH，无需 `npm link`。同时附带 `undefined` skill，让 agent 知道在什么场景用哪个命令。

发布包由 GitHub Actions 构建（tag `v*` 或手动触发 CI），四种格式同时产出：

| 目标 | Manifest 位置 |
|---|---|
| WorkBuddy / CodeBuddy | `.codebuddy-plugin/plugin.json` |
| Claude Code | `.claude-plugin/plugin.json` |
| Cursor | `.cursor-plugin/plugin.json` |
| Agent Plugins 开放标准 | 根目录 `plugin.json` |

CI 只上传构建产物 artifact（`buddy-plugin-packages`），不推送市场仓库。想随更新保留自己的场景，请用 buddy-kit 安装：

```bash
npm install -g github:nico-buddy/buddy-kit
buddy-kit catalog add gh https://github.com/nico-buddy --scan
buddy-kit install qiyu@gh
buddy-kit scenario path qiyu   # 查看可写的场景目录
```

skill 的 `scenarios/` 目录归使用者所有：新建 `xxx.md` 并在 `INDEX.md` 登记触发条件即可，无需改 `SKILL.md`，安装/更新也不会覆盖它。发布包只带空模板，你本地写的场景不会被打包出去。

