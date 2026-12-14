---
title: MCP 接入与工具目录
description: Streamable HTTP 端点、Bearer 密钥鉴权、whoami 接口以及按权限分组的全部 25 个 MCP 工具与错误码。
---

# MCP 接入与工具目录

Periplus 通过无状态 Streamable HTTP 协议在 `/api/mcp` 暴露标准 MCP 服务端，外部 Agent 使用在 `/settings/agents` 签发的账号级密钥（前缀 `sk_periplus_`）以 Bearer Token 方式鉴权。

## 端点与鉴权

- **MCP 端点**：`POST <origin>/api/mcp`（Beta 环境为 `https://beta.periplus.cc/api/mcp`）
- **请求头**：`Authorization: Bearer <PERIPLUS_AGENT_KEY>`
- **身份自检**：`GET <origin>/api/agent/v1/whoami`

标准客户端 MCP 配置示例：

```json
{
  "mcpServers": {
    "periplus": {
      "type": "http",
      "url": "https://beta.periplus.cc/api/mcp",
      "headers": {
        "Authorization": "Bearer ${env:PERIPLUS_AGENT_KEY}"
      }
    }
  }
}
```

## 连通性校验（`whoami`）

使用 `GET /api/agent/v1/whoami` 验证密钥是否有效、查看授予的 Scope，并获取文档索引地址：

```bash
curl -sS -H "Authorization: Bearer $PERIPLUS_AGENT_KEY" \
  "https://beta.periplus.cc/api/agent/v1/whoami"
```

成功时返回（`Cache-Control: no-store`）：

```json
{
  "keyId": "019...",
  "name": "主力笔记本",
  "user": { "id": "...", "name": "..." },
  "scopes": ["journey:read", "journey:write", "photos:upload"],
  "expiresAt": "2027-03-14T00:00:00.000Z",
  "mcpUrl": "https://beta.periplus.cc/api/mcp",
  "docsUrl": "https://beta.periplus.cc/llms.txt"
}
```

首次成功鉴权会立即刷新密钥连接状态；后续 `lastUsedAt` 最多每 5 分钟更新一次。

## 权限 Scope 与全部 25 个工具

`tools/list` 仅返回当前密钥已获授 Scope 对应的工具。所有工具名均带有 `periplus_` 前缀，详细 JSON Schema 可通过 `tools/list` 动态获取。

| Scope | 包含的 `periplus_*` 工具 | 说明 |
| --- | --- | --- |
| `journey:create` | `periplus_create_journey` | 按用户要求新建私人游记；仅签发密钥不会创建游记 |
| `journey:read` | `periplus_list_journeys`, `periplus_get_journey`, `periplus_get_event`, `periplus_get_photo`, `periplus_extract_receipt`, `periplus_present_options`, `periplus_search_place`, `periplus_plan_route`, `periplus_plan_route_matrix`, `periplus_search_trains`, `periplus_search_flights` | 读取可访问游记、事件、照片、账单 OCR 候选及地点 / 路线 / 火车 / 航班查询 |
| `journey:write` | `periplus_update_journey`, `periplus_create_event`, `periplus_update_event`, `periplus_move_event`, `periplus_remove_event`, `periplus_set_event_photos`, `periplus_update_photo`, `periplus_move_photo`, `periplus_add_receipt`, `periplus_update_receipt`, `periplus_remove_receipt`, `periplus_batch_events`, `periplus_revert_revision` | 按账号的 OWNER / MEMBER 权限执行写入与撤销；需同时具备 `journey:read` |
| `photos:upload` | HTTP `POST /api/agent/v1/journeys/{journeyId}/photos` | 暂存图片素材（需同时具备 `journey:read`；挂载到事件需 `journey:write`） |

> 即使客户端缓存了工具清单并尝试调用未授权 Scope 的工具，服务端仍会通过 MCP `scopeChallenge` 拦截而不会执行。管理员账号通过 Agent 密钥访问时同样降权遵循普通成员与作者权限边界。

## 响应结构与错误码

### MCP 工具返回

- 除 `periplus_get_photo` 返回 MCP `image` 内容块外，其余工具的成功结果均位于 `structuredContent`。
- 业务错误返回 `isError: true`，并在 `structuredContent` 中携带 `{ code, message, issues? }`。

| 错误码 | 含义与处理方式 |
| --- | --- |
| `REVISION_CONFLICT` | `expectedRevision` 落后于服务端最新版本；重读游记并合并意图后使用新 `idempotencyKey` 提交 |
| `IDEMPOTENCY_CONFLICT` | 同一密钥下复用 `idempotencyKey` 但参数不同；更换新键或核对原请求 |
| `RECORDED_EVENT_PROTECTED` | 批量写入尝试改动 `RECORDED` 事件但未显式开启 `allowRecorded: true` |
| `FORBIDDEN` | 当前账号或密钥无权操作该游记、事件、照片或账单 |
| `NOT_FOUND` | 目标游记、事件、照片或账单不存在或不可见 |
| `INVALID_INPUT` | 参数不符合 Schema 校验（`issues` 含具体字段路径） |
| `OCR_UNAVAILABLE` / `OCR_FAILED` | OCR 服务不可用或未能识别；可改用手动确认字段调用 `periplus_add_receipt` |
| `STORAGE_UNAVAILABLE` | 对象存储读取或写入失败，可稍后重试 |

### HTTP 鉴权错误

| HTTP 状态 | 错误码 | 说明 |
| --- | --- | --- |
| `401` | `AGENT_KEY_MISSING` / `AGENT_KEY_INVALID` / `AGENT_KEY_EXPIRED` / `AGENT_KEY_REVOKED` | 缺失、无效、过期或已撤销密钥，附带 `WWW-Authenticate` 头 |
| `403` | `AGENT_KEY_FORBIDDEN` | 账号已停用、Origin 不合规或缺少 `photos:upload` 权限 |
| `409` | `AGENT_KEY_LIMIT_REACHED` | 活跃密钥已达 20 把上限（密钥管理接口返回；轮换不受上限阻断） |

## 内置 CLI 测试脚本

仓库自带 `scripts/agent-client.mjs`，可直接从环境变量读取 `PERIPLUS_AGENT_KEY` 进行联调：

```bash
ORIGIN=https://beta.periplus.cc
read -rs PERIPLUS_AGENT_KEY
export PERIPLUS_AGENT_KEY

node scripts/agent-client.mjs whoami --origin "$ORIGIN"
node scripts/agent-client.mjs call --origin "$ORIGIN" --name tools/list
node scripts/agent-client.mjs call --origin "$ORIGIN" --name periplus_list_journeys
```
