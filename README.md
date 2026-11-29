# qiyub — 七鱼工单模板 CLI（只读）

读取七鱼（网易）工单**模板列表**和**指定模板的字段配置**，风格与 `dbb` / `slsb` / `pdsb` / `jirab` 一致：
手写参数分发、统一 JSON 信封、`table|json` 输出、退出码 `0/1/2/4`。

只读：只调用 `v2/ticket/template/list` 和 `v2/ticket/template/fields`，没有创建/修改/完成工单的能力。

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
    "test":   { "baseUrl": "http://qiyukf.com", "appKey": "...", "appSecret": "..." },
    "online": { "baseUrl": "http://qiyukf.com", "appKey": "...", "appSecret": "..." }
  },
  "output": { "format": "auto", "maxColWidth": 60 }
}
```

凭据来源（优先级从高到低）：

1. 环境变量 `QIYUB_APP_KEY` / `QIYUB_APP_SECRET`
2. profile 的 `appKeyEnv` / `appSecretEnv` 指向的环境变量
3. profile 里内联的 `appKey` / `appSecret`

配置文件查找顺序：`--config` → `QIYUB_CONFIG` → `./qiyub.config.json` →
本工具目录下的 `qiyub.config.json`（`npm link` 后从任意目录也能用）→
`%APPDATA%\qiyub\config.json`（Linux/macOS 为 `~/.config/qiyub/config.json`）。
工作目录下的 `.env` 会自动加载，且不覆盖已有环境变量。

## 命令

```bash
qiyub template list                          # 全部模板（status=-1）
qiyub template list --status 1               # 只看启用中的
qiyub template list --grep 关怀              # 按名称/任意字段模糊过滤
qiyub template list --columns id,name,status # 用接口原始字段名裁剪列
qiyub template list --profile online         # 切线上工作区

qiyub template fields 4965636                # 指定模板的字段配置（别名 show/get/detail）
qiyub template fields 4965636 --columns fieldId,name,type,required,description

qiyub doctor                                 # 配置 + 连通性 + 签名自检
qiyub --format json                          # 管道/agent 模式（默认 auto：TTY=表格，管道=JSON）
```

全局参数：

| 参数 | 说明 |
|---|---|
| `--profile <name>` | 选择 profile（默认 `defaultProfile`，可用 `QIYUB_PROFILE`） |
| `--config <path>` | 指定配置文件（或 `QIYUB_CONFIG`） |
| `--format table\|json\|auto` | 输出格式 |
| `--timeout <ms>` | 覆盖 profile 超时 |
| `-h, --help` / `-v, --version` | 帮助 / 版本 |

## 输出

- `table`：key-value 摘要 + 表格；`json`：完整信封
  `{ ok, command, action, profile, host, data, durationMs }`
- `--columns a,b` 里写的是**接口原始字段名**（列表：`id/name/status/createTime/...`；字段：`fieldId/name/type/required/description/...`）
- 退出码：`0` 成功 / `1` 业务或上游失败 / `2` 用法或配置错误 / `4` 网络或超时

## 实现要点

签名与 `eainc/qiyu` PHP SDK 完全对齐（见 `src/qiyu/sign.ts`）：

```
content-md5 = UPPER(hex(md5(body)))
checksum    = hex(sha1(appSecret + LOWER(hex(md5(body))) + time))
URL         = {baseUrl}/openapi/{path}?appKey=...&checksum=...&time=...
```

两个接口的特殊行为：

- 模板列表/字段的响应体是 `{ "code": 200, "message": "[{...}]" }` —— 数据是 **JSON 字符串**放在 `message` 里，不在 `data`。CLI 会自动解析并归一化到 `data`。
- `template list` 返回项包含 `id/name/status/createTime(epoch ms)/autoFlow/...`。
- `template fields` 返回项的关键字段：
  - `fieldId`：创建工单时 `customFields[].fieldId` 用的值
  - `id`：模板字段实例 id（与 `fieldId` 不同）
  - `type`：字段类型（数字枚举，CLI 原样输出）
  - `required`：0/1
  - `description`：下拉类字段的选项，格式为 `[{"text":"..."}]` 的 JSON 字符串；CLI 在默认视图里折算成 `options` 列

## 测试

```bash
npm test          # 签名向量 / 配置解析 / 命令 / CLI 信封
npm run build
npm run typecheck
```
