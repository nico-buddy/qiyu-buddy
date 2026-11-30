# qiyub Troubleshooting

## 先跑 doctor

```bash
qiyub doctor --format json
```

`doctor` 会实际发一次模板列表请求探活。按 `data` 定位：

| 字段 | 含义 / 异常原因 |
|---|---|
| `reachable` | `true` 表示模板列表请求成功；失败则 doctor 本身会以错误信封退出 |
| `configPath` | 实际生效的配置文件路径 |
| `profile` | 当前 profile 名 |
| `baseUrl` / `host` | 生效的 baseUrl（已去掉末尾斜杠）与 host |
| `appKey` | 脱敏后的 appKey；来源见 `appKeySource` |
| `appKeySource` / `appSecretSource` | `env:<NAME>` 或 `config` |
| `timeoutMs` | 生效超时 |
| `permissions` | 权限策略摘要（mode/allow/deny） |
| `permissionsConfigured` | profile 是否有 `permissions` 块 |
| `templateCount` | 模板数量，用于确认接口真的返回了数据 |

## 按错误码/退出码

### `USAGE` / `CONFIG` / exit 2

- **找不到配置文件**：复制 `qiyub.config.example.json` 为 `qiyub.config.json`，或用 `--config`/`QIYUB_CONFIG` 指定。
- **配置缺 `profiles` 或为空**：必须配置非空 `profiles`，每个 profile 必须有 `baseUrl`（http/https）。
- **未知 profile**：`--profile` 名不在 profiles 中；多 profile 且无 `defaultProfile` 时会提示用 `--profile` 指定。
- **凭据缺失**：profile 缺少 `appKey`/`appSecret`（或对应 `appKeyEnv`/`appSecretEnv`/全局 `QIYUB_APP_KEY`/`QIYUB_APP_SECRET`）。`appKeyEnv` 指向的环境变量为空也会报 `CONFIG`。
- **baseUrl 非法**：必须是合法 http/https URL。
- **缺必填参数**：按报错补 `--<flag>`，例如 `ticket list` 要 `--staffId`+`--filterId`，`ticket create` 要 `--title`/`--content` + 用户标识。
- **参数交叉校验失败**：`ticket create` 的 `uid`/`userMobile` 至少给一个、`fromType=8` 需 `--userEmail`；`ticket modify` 的 `type` 只能 0|1|2|3 且与 `customId`/`fieldId` 搭配；`ticket transfer` 需目标 group/staff；`wxwork create-task` 的 `taskType` 只能 1/2 且 `contents` 非空；`session export` 的 start 不能晚于 end。
- **JSON 参数非法**：`--customFields`/`--contents`/`--customerList`/`--attachments` 等必须是合法 JSON，且类型要对（数组/对象）。
- **`ms` 时间非法**：`--startTime`/`--endTime`/`--start`/`--end` 必须是纯数字毫秒或可解析日期。
- **`--data` 用错命令**：只有 `wecall task-save` 支持 `--data`，其他命令传了直接报 `USAGE`。
- **参数类型错误**：`--timeout` 必须是 >=1 的整数；`--columns` 不能为空；模板 ID 必须正整数。
- 注意：exit 2 且 `--format json` 时错误信封在 **stdout**；table 时在 **stderr**。

### `PERMISSION` / exit 3

- **只读拦截**：`profile "<name>" 为只读模式，禁止执行写操作 <id>`。把该 profile 的 `permissions.mode` 改为 `readwrite` 才会执行；`readonly` 下即使 `allow` 写了也不开放。
- **deny 命中**：`permissions.deny` 优先级最高；常见于 `deny: ["wecall.*"]` 挡住外呼，或 `ticket.finish` 被禁。
- **allow 未包含**：`permissions.allow` 非空时，未匹配的操作被拦截；确认包含目标操作 id 或 `read`/`write`/`ticket.*` 等。
- 拦截在构建 client 之前完成，`durationMs:0`，**零请求**。这是安全设计，不是 bug。

### `UPSTREAM` / exit 1

- 接口返回业务错误或 HTTP 非 2xx。错误信封的 `upstream` 字段含 `httpStatus`、`apiCode`、`apiMessage`、`uri`，据此定位。
- 不要把上游的业务错误当成权限拦截；权限拦截是 exit 3 且 `upstream` 为空。

### `AUTH` / exit 1

- 签名或 appKey/appSecret 错误。更新来源（环境变量优先），**不要回显密钥**；改完再 `doctor`。
- `wecall` 走独立签名通道（`X-YS-APIKEY`/`X-YS-TIME`/`X-YS-SIGNATURE`），其鉴权错误与其他接口不同源。

### `NETWORK` / exit 4

- 网络不通、baseUrl 不可达或连接失败。先确认网络/VPN 与 baseUrl 正确，再 `doctor`。
- `baseUrl` 末尾斜杠会自动去掉；若出现 `//openapi/` 之类的奇怪路径，检查 baseUrl 是否写错。

### `TIMEOUT` / exit 4

- 请求超时。用 `--timeout <ms>` 调大（最小 1），或改 profile 的 `timeoutMs`（默认 15000）。
- 反复超时先缩小时间范围/分页大小，而不是无限调大。

## 结果不符合预期

- **`data` 是 `{ id }` / `{ status }` / `{ key }` / `{ link }`**：正常。建工单、转派、创建导出任务、导出检查分别把接口 `message` 字段解包成这些结构。
- **`user-profile` 返回解析后的 JSON**：该接口把 `message` 当 JSON 字符串解析；解析失败时退回原始 `data`。
- **`template list` 的 `--grep` 没效果**：它是本地过滤（对整条记录 JSON 做小写包含匹配），不是服务端搜索；确认关键词大小写无关。
- **模板字段 `options` 显示预览**：超过 5 项时会截断为前 5 项 + `(N 项)`，原始完整选项在 JSON 里按 `--columns` 取原字段。
- **`fieldId` 与 `id` 混淆**：建工单 `customFields[].fieldId` 用 `fieldId`，不是 `id`。
- **HTTP 明文告警**：`baseUrl` 用 `http://` 时签名请求体会明文传输；改用 `https://`。
- **计数与数组长度**：`count` 是返回条目数；`total`/`totalPage` 仅当接口返回时才有，不要把 `count` 当总数。

## 凭据与配置

- 配置发现顺序：`--config`/`QIYUB_CONFIG` > `./qiyub.config.json` > 工具目录 > 用户配置。
- 凭据顺序：全局 `QIYUB_APP_KEY`/`QIYUB_APP_SECRET` > `appKeyEnv`/`appSecretEnv` > 内联值（全局优先级最高）。
- `.env` 自动加载且不覆盖已有环境变量。
- **不要读取/打印** appSecret、`.env` 或配置里的凭据值；排查认证只看 `doctor` 的脱敏 appKey 与来源字段。
- `doctor` 显示 `appKey` 头尾字符、中间用 `*` 遮盖；长度 <=8 时全遮盖。

## CLI 不可用

```bash
qiyub --version
# command not found:
cd /d D:/workspace/tools/qiyuBuddy && npm link
# 或直接用绝对路径:
node D:/workspace/tools/qiyuBuddy/dist/cli.js --version
```

源码改动后重新构建：`cd /d D:/workspace/tools/qiyuBuddy && npm run build`。

用 `qiyub <命令> --help` 查看单个命令的子命令清单与读写标记；写操作务必在明确的 `readwrite` profile 下执行。
