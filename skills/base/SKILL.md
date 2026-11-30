---
name: qiyu-playbook
description: "通过 qiyub CLI 访问七鱼（qiyukf）OpenAPI：读工单/客服/会话报表/企微任务/工单模板，以及受控写操作（建/改/完成/转派工单、提交会话总结、创建导出任务、外呼任务等）。Use this skill when the user asks to query 七鱼工单/工单详情/操作日志/筛选器, 看客服列表/详情, 查会话质检/考勤/工作量/满意度/薪资/总览/用户画像, 导出会话, 查企微消息任务, 看工单模板/模板字段, doctor 连通性自检, or explicitly wants to create/modify/finish/transfer a 工单, create 导出/总结任务, or manage 外呼任务. 写操作必须在 profile 里配置 permissions.mode=readwrite。Do NOT trigger for generic web pages or unrelated CRM."
agent_created: true
---

# 七鱼 OpenAPI Playbook（通用基线）

`qiyub` CLI 的**路由层**：决定用哪个命令/子命令、参数怎么传、写操作如何受权限守卫。本 skill 不直接调 HTTP；所有七鱼接口统一走 `qiyub`。

> 这是随工具分发的通用说明书，不要在里面写自己的场景。各团队的 baseUrl、appKey/appSecret、profile 权限策略不同，写在同目录的 `scenarios/` 里（见文末「本地场景」）。

## ⚠️ 强制前置（gate）

**任何七鱼任务，先加载本 skill，再走决策树；不要绕过 CLI 直接调 OpenAPI。**

- 先确认 CLI 可用：`qiyub --version`。插件方式安装时 `qiyub` 随包分发在插件的 `bin/`，插件启用后自动进 PATH，无需 npm link。若命令丢失，说明插件未启用或 PATH 未刷新；从源码安装时才需要 `npm run build && npm link`。
- 首次使用或环境可疑：`qiyub doctor --format json`，确认 `data.reachable=true`，并看 `data.permissions`、`data.appKeySource`/`appSecretSource`。doctor 会实际发一次模板列表请求。
- profile 选择：`--profile <name>` 或 `QIYUB_PROFILE`；都没给时用配置的 `defaultProfile`，多 profile 且无默认会报错。
- 凭据发现顺序：全局 `QIYUB_APP_KEY`/`QIYUB_APP_SECRET` > profile 的 `appKeyEnv`/`appSecretEnv` 指定的环境变量 > 内联 `appKey`/`appSecret`。**不要读取或回显任何 appKey/appSecret**；排查只看 `doctor` 的脱敏 `appKey` 与来源。工作目录 `.env` 自动加载。
- **读写边界**：默认**只读**。所有接口均为 POST，但只有部分子命令是写操作；写操作必须把该 profile 的 `permissions.mode` 改成 `readwrite`（且不被 `deny` 命中）才会执行。权限拦截发生在请求发出之前（exit 3），被拦截时不会碰服务端。参数校验失败同样不会发请求。

## qiyub 调用约定

顶层命令：`template`（读）、`doctor`（读）、`ticket`、`staff`、`session`、`ipcc`、`wxwork`、`wecall`。子命令用 `qiyub <命令> --help` 查看。

| 用途 | 命令 |
|---|---|
| 环境/权限自检 | `qiyub doctor --format json` |
| 工单模板列表 | `qiyub template list [--status -1|0|1] [--grep 关键词] [--columns id,name]` |
| 模板字段 | `qiyub template fields <templateId> [--columns fieldId,name,type]` |
| 工单列表 | `qiyub ticket list --staffId <id> --filterId <id> [--limit 20 --offset 0 --sortBy ct --order desc]` |
| 工单详情/日志 | `qiyub ticket detail <ticketId>` / `qiyub ticket log <ticketId>` |
| 工单筛选器 | `qiyub ticket filters [--staffId 123 --status 1]` |
| 客服列表/详情 | `qiyub staff list [--status 1 --role 0]` / `qiyub staff detail --id <id>` |
| 会话报表 | `qiyub session quality|attendance|workload|satisfaction|review [--model 1 --page 1 --pageSize 100]` |
| 薪资明细 | `qiyub session salary-detail --staffId <id> --startTime "2024-01-01"` |
| 总结/导出查询结果 | `qiyub session summary-result --sessionId <id>` / `qiyub session export-check --key <key>` |
| 导出单个会话/画像 | `qiyub session export-one|export-message|user-profile --sessionId <id>` |
| 在线会话 | `qiyub ipcc list --startTime ... --endTime ...` / `qiyub ipcc detail --sessionId <id>` |
| 企微任务查询 | `qiyub wxwork query-task --taskId <id>` |
| 写操作（示例） | `qiyub ticket create --title 标题 --content 内容 --staffId 123 --uid user1` |

全局参数：`--profile <name>`、`--config <path>`、`--format table|json|auto`、`--timeout <ms>`（最小 1）、`-h/--help`、`-v/--version`。

参数类型：字符串按原样传；`int` 按整数；`json` 解析 JSON；`csv` 按逗号拆数组；`ms` 接受毫秒时间戳或可解析日期（如 `YYYY-MM-DD`）；`bool` 接受 `true|false|1|0`。`--columns a,b` 指定原始接口字段名。

## 决策树

```
用户给的是什么?
├── 连通性/配置/权限问题            → doctor
├── 工单模板 / 模板字段             → template list / fields
├── 工单
│   ├── 列工单（需 staffId+filterId）→ ticket list
│   ├── 某工单详情/日志             → ticket detail / log <ticketId>
│   ├── 筛选器列表                  → ticket filters
│   └── 明确要建/改/完成/转派       → ticket create/modify/batch-modify/finish/transfer（写，需 readwrite）
├── 客服账号                        → staff list / staff detail（读）
├── 会话报表/导出
│   ├── 质检/考勤/工作量/满意度/总览 → session quality|attendance|workload|satisfaction|review（读）
│   ├── 薪资明细                    → session salary-detail（读）
│   ├── 查总结/导出结果             → session summary-result / export-check（读）
│   ├── 导出单个会话/消息/画像      → session export-one|export-message|user-profile（读）
│   └── 提交总结 / 创建导出任务     → session summary / export（写，需 readwrite）
├── 在线会话
│   ├── 会话列表/详情/总结结果      → ipcc list|detail|summary-result（读）
│   └── 提交智能小结                → ipcc submit-summary（写，需 readwrite）
├── 企微消息任务
│   ├── 查发送结果                  → wxwork query-task（读）
│   └── 创建任务                    → wxwork create-task（写，需 readwrite）
└── 外呼任务（wecall，全部为写）     → task-save / task-import / task-start（需 readwrite）
```

## 输出约定

- 成功 JSON 信封：`{ ok:true, command, action?, profile, host, data, warnings?, durationMs }`。`data` 是接口按类型解包后的结果。
- 失败 JSON：`{ ok:false, command, action?, profile?, code, reason, upstream?, durationMs }`。
- 错误码：`USAGE`/`CONFIG`（exit 2）、`PERMISSION`（3）、`AUTH`/`UPSTREAM`/`UNKNOWN`（1）、`TIMEOUT`/`NETWORK`（4）。
- 退出码：`0` 成功、`1` 业务/上游失败、`2` 用法/配置、`3` 权限拦截、`4` 网络/超时。
- `--format auto`：TTY 输出 table，管道输出 JSON。agent 场景默认拿 JSON。
- 部分接口把数据放在 `message` 字段里，CLI 按接口类型解包：建工单取 `message` 为 `{ id }`、转派取 `{ status }`、导出任务取 `{ key }`、导出检查取 `{ link }`、用户画像解析 `message` 里的 JSON。不要误以为这些是空数据。
- `warnings` 同时写 stderr 并出现在 JSON 中，属正常。错误输出位置：`--format json` 时错误信封走 **stdout**；table 时走 **stderr**。以退出码为准。

## Common Pitfalls

1. **默认只读，写操作要显式授权** — `ticket.create/modify/batch-modify/finish/transfer`、`session.summary/export`、`ipcc.submit-summary`、`wxwork.create-task`、所有 `wecall.*` 都是写操作；`readonly` 下即使 allow 写了也会被硬阻断。要开放必须 `mode=readwrite` 再用 allow/deny 收窄。
2. **权限拦截零请求** — 被拦截时 exit 3、`durationMs:0`，不会碰服务端；参数错误也不会发请求。看到 `PERMISSION` 先查 profile 权限，不要重试。
3. **`wecall` 全部为写** — 外呼走独立签名通道（无 `/openapi/` 前缀），且都是写操作；通常应在 profile 里 `deny: ["wecall.*"]`，除非明确要发外呼。
4. **`--data` 只用于 `wecall task-save`** — 它把 JSON 对象合并进请求体，用于嵌套参数；其他命令传 `--data` 直接报 `USAGE`。
5. **必填参数与交叉校验** — `ticket list` 需要 `--staffId` + `--filterId`；`ticket create` 需要 `--title`/`--content`，且 `uid` 与 `userMobile` 至少给一个（`fromType=8` 邮件工单另需 `--userEmail`）；`ticket modify` 的 `customId`/`fieldId` 即使为 0 也会发送；`ticket transfer` 需要 `targetGroupId` 或 `targetStaffId`；`wxwork create-task` 的 `contents` 必须是非空 JSON 数组。
6. **时间参数用 `ms` 类型** — `startTime`/`endTime`/`start`/`end` 接受 `YYYY-MM-DD[ HH:mm:ss]` 或毫秒时间戳；`session export` 要求 `--start` 不晚于 `--end`。
7. **原始字段名照抄 SDK** — 路径里的 `staffworklod`、`importCustomerWhitResult` 等看似拼写错误，实际是接口约定，不要"修正"。
8. **alias 子命令** — `ticket ls/show/new/edit/close` 分别映射到 `list/detail/create/modify/finish`；`template ls/show/get/detail` 映射到 `list/fields`。`session salary` = `salary-detail`。
9. **`template list` 的 `--grep` 是本地过滤** — 对整条记录 JSON 做小写包含匹配，不是服务端搜索；`--status` 默认 -1（全部），只能是 -1/0/1。
10. **模板字段的 `fieldId`** — 建工单 `customFields[].fieldId` 用的是 `fieldId`，`id` 是模板字段实例 id，两者不要混。
11. **`baseUrl` 可能明文传输** — 用 `http://` 时 appKey/appSecret 参与签名的请求体会明文传输；服务端支持 HTTPS 时优先用 `https://`。
12. **不要读配置里的密钥** — 凭据来源看 `doctor` 的 `appKeySource`/`appSecretSource` 与脱敏 `appKey`；不要打印 appSecret 或 `.env` 内容。
13. **`--timeout` 是毫秒** — 最小 1，覆盖 profile 的 `timeoutMs`（默认 15000ms）。

## Examples

```bash
qiyub --version
qiyub doctor --format json
qiyub template list --status -1 --grep 关怀 --format json
qiyub template fields <templateId> --columns fieldId,name,type --format json
qiyub ticket list --staffId <id> --filterId <id> --limit 20 --format json
qiyub ticket detail <ticketId> --format json | jq '.data'
qiyub ticket log <ticketId> --format json
qiyub staff list --status 1 --role 0 --format json
qiyub session workload --model 1 --page 1 --pageSize 100 --format json
qiyub session salary-detail --staffId <id> --startTime '2024-01-01' --format json
qiyub session export-check --key <key> --format json
qiyub ipcc list --startTime '2024-01-01' --endTime '2024-01-02' --format json
qiyub wxwork query-task --taskId <id> --format json
# 写操作（仅 readwrite profile）
qiyub ticket create --title 标题 --content 内容 --staffId <id> --uid <user> --format json
qiyub session export --start '2024-01-01' --end '2024-01-02' --format json
```

## Related

- 完整命令/子命令/参数与数据结构见同目录 `references/commands.md`。
- 连通性/权限/参数错误的排查见 `references/troubleshooting.md`。
- 其他数据源（日志、DB、Kafka）走各自对应的 playbook。

## 本地场景（可选）

本 skill 的 `scenarios/` 目录用于存放使用者自己的场景，安装和更新都不会覆盖它。

处理请求前：

1. 若 `scenarios/INDEX.md` 存在，读取它并按「触发条件」匹配当前问题；
2. 读取匹配到的场景文件，按其中的约定执行；
3. 目录不存在、索引为空或无匹配时，忽略本节，按上面的通用流程处理。

场景文件与通用说明不一致时，以场景文件为准——它更贴近使用者的实际环境。

维护场景目录（不需要任何额外工具）：

在本 skill 所在目录新建 `scenarios/`，写 `INDEX.md` 登记触发条件与场景文件，再写对应场景文件即可。目录不存在时忽略本节。

注意：从官方 marketplace 安装的插件，其目录由工具托管，插件更新会整体替换。若需要定制内容跨更新保留，请将整个 skill 目录复制到你自己的位置，用 buddy-kit 管理（场景目录在 build/update 时原样保留）。
