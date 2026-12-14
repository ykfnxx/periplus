---
title: 并发修订、幂等与批量写入
description: 乐观并发版本号、idempotencyKey 重放语义、batch_events 原子批量写入、已记录保护与修订撤销。
---

# 并发修订、幂等与批量写入

Periplus 通过递增修订号（`revision`）和幂等键（`idempotencyKey`）保证 Web 端、同行者与外部 Agent 在并发编辑同一份游记时不会静默覆盖彼此的数据。

## 修订号与乐观并发

所有写类 MCP 工具均要求提供 `expectedRevision` 与 `idempotencyKey`：

1. 写入前先调用 `periplus_get_journey` 读取最新 `revision` 与 `events`。
2. 提交变更时携带 `expectedRevision`（当前修订号）与全局唯一的 `idempotencyKey`（服务端按 `(grantId, idempotencyKey)` 做 SHA-256 隔离）。
3. 每次有效写入会将 `revision` 严格加 1，并返回最新 `revision`、`replayed`、`eventIndex` 与 `journey` 元数据。

### 重试与冲突处理准则

- **网络超时 / 结果未知**：使用**完全相同的参数与 `idempotencyKey`** 重放请求。若服务端上次已提交，会直接返回原结果并标记 `replayed: true`，不会重复写入。
- **`IDEMPOTENCY_CONFLICT`**：说明同一 `idempotencyKey` 已被用于另一组不同参数，切勿强行复用。
- **`REVISION_CONFLICT`**：说明游记在读取后已被其他操作更新。必须重新调用 `periplus_get_journey` 读取最新状态、合并变更意图，并使用**新的 `idempotencyKey`** 与最新 `expectedRevision` 重新提交，切勿盲目把 `expectedRevision` 加 1 重试。

## 原子批量写入（`periplus_batch_events`）

当需要一次规划多站行程或成组调整顺序时，使用 `periplus_batch_events` 将 **1–100 条有序操作**在单次事务和单个 `revision` 中原子提交；任意一步失败会整体回滚。

支持的操作类型：

- `journey.update`（修改 `title`、`description`、`status`；不可在批量中修改 `visibility`）
- `event.add`（可选 `clientRef`，最长 64 字符）
- `event.update`（可选 `allowRecorded`）
- `event.move`（可选 `allowRecorded`）
- `event.remove`（可选 `allowRecorded`）

### 使用 `clientRef` 串联新建站点

批量中后序操作的 `afterEventId` 或 `eventId` 可以直接引用前序 `event.add` 定义的 `clientRef`；提交成功后返回的 `refMap` 会给出每个 `clientRef` 对应的真实事件 ID：

```json
{
  "journeyId": "<journey-id>",
  "expectedRevision": 1,
  "idempotencyKey": "plan-day-1",
  "operations": [
    {
      "name": "event.add",
      "clientRef": "lake",
      "afterEventId": null,
      "content": { "date": "2026-12-09", "category": "VISIT", "title": "西湖" }
    },
    {
      "name": "event.add",
      "clientRef": "lunch",
      "afterEventId": "lake",
      "content": { "date": "2026-12-09", "category": "MEAL", "title": "龙井山房" }
    }
  ]
}
```

> 事件的排列顺序仅由链式位置（`afterEventId`）决定，不由 `date` 自动排序。`afterEventId: null` 表示插入到最前。

## `PLANNED` 与 `RECORDED` 阶段保护

- 通过 `periplus_batch_events` 新增的事件默认 `stage: "PLANNED"`；手动调用单条创建接口默认 `stage: "RECORDED"`。
- 为 `PLANNED` 事件挂载照片、添加账单，或由用户在单条编辑器保存非空正文，都会自动将其转为 `RECORDED`。
- 在批量操作中修改、移动或删除 `RECORDED` 事件时，默认返回 `RECORDED_EVENT_PROTECTED`。仅在用户明确要求修改已记录内容时，才可由外部 Agent 在该条操作上设置 `allowRecorded: true`（内置规划器不允许越过此保护；且该标志不能绕过作者 / 同行者权限检查）。

## 修订撤销与规划基准（`planBaselineRevision`）

- **撤销调整**：游记所有者（OWNER）可调用 `periplus_revert_revision`，传入 `targetRevision: N - 1`、`expectedRevision: N` 与新的 `idempotencyKey`。撤销不会抹去历史，而是生成新的修订 `N + 1`。若修订 `N` 之后已有更新，调用会返回 `REVISION_CONFLICT`，不应覆盖后续编辑。已删除的历史图片素材不可通过撤销恢复。
- **读取历史快照**：登录会话端可通过 `GET /api/journeys/{id}/revisions/{revision}` 读取历史修订快照（仅当前所有者与成员可读）。
- **规划基准**：当一份计划首次变为 `ACTIVE` 或出现 `RECORDED` 事件时，游记会锁定 `planBaselineRevision` 指向原规划修订号，并在后续编辑和撤销过程中保持不变，供地图「规划对照」使用。
