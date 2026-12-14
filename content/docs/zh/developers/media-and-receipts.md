---
title: 照片上传与账单协议
description: 分阶段照片上传与 uploadId 幂等、完整 photo 列表替换规则、Range 读取以及账单 OCR 到落库流程。
---

# 照片上传与账单协议

外部 Agent 上传图片与写入账单均采用「先通过 HTTP 暂存素材，再通过 MCP 工具关联到事件」的两阶段协议，确保大文件二进制传输与修订号提交解耦。

## 阶段一：暂存图片（HTTP Multipart）

- **端点**：`POST /api/agent/v1/journeys/{journeyId}/photos`
- **鉴权与权限**：`Authorization: Bearer <PERIPLUS_AGENT_KEY>`，密钥须同时具备 `journey:read` 与 `photos:upload`
- **格式与限制**：`JPEG`、`PNG`、`WebP` 或 `GIF`，单文件最大 **64 MiB**
- **表单字段**：`file`（二进制图片）与 `uploadId`（同一密钥下的幂等键）

```bash
curl -sS "https://beta.periplus.cc/api/agent/v1/journeys/$JOURNEY_ID/photos" \
  -H "Authorization: Bearer $PERIPLUS_AGENT_KEY" \
  -F "file=@lunch.png;type=image/png" \
  -F "uploadId=lunch-photo-1"
```

规则说明：

- 上传图片不会修改游记 `revision`，也不会自动挂载到任何事件。
- 若响应丢失，复用相同的 `uploadId` 和相同字节重试，服务端保证只存储一次并返回同一 `assetId`。
- 一把密钥暂存的素材不能被另一把密钥挂载。
- 对于普通浏览器会话，上传走 `POST /api/assets`（二进制流 + `Content-Type` + `X-Upload-Id` + 可选 URL 编码的 `X-File-Name`）。

## 阶段二：挂载、调整与读取照片

### 完整替换事件照片列表（`periplus_set_event_photos`）

`periplus_set_event_photos` 会替换单个事件的**完整有序照片列表**（单条事件上限 100 张）：

- 调用前必须先读取该事件当前的 `photos`，保留不想解除关联的既有照片；遗漏某张照片会将其从该事件解除关联（不会删除底层对象）。
- 非空的 `coverAssetId` 必须存在于本次提交的 `photos` 列表中。
- 新增或修改的图片说明（`caption`）上限为 **100 个字符**；若替换列表时包含早期的超长历史说明，保持原样不变即可通过校验。

### 单张照片更新与移动

- `periplus_update_photo`：单独修改照片的 `caption`（最多 100 字符）或 `location`（传 `null` 恢复跟随所属事件地点）。
- `periplus_move_photo`：在同一份游记的两个事件之间移动照片（通过 `fromEventId`、`toEventId` 与 `afterAssetId` 控制顺序）。

### 读取已关联照片

仅当图片当前已作为照片或账单关联到目标游记时才可读取（仅暂存未关联的图片不可通过以下接口读取）：

- **MCP**：调用 `periplus_get_photo`（`journeyId`, `assetId`），返回标准 MCP `image` base64 内容块。
- **HTTP**：`GET /api/agent/v1/journeys/{journeyId}/photos/{assetId}`（支持 `HEAD` 与单段字节 `Range`，开启直读时可能 307/302 重定向到短期签名 URL）。

## 账单识别与保存协议

账单同样先通过 `POST /api/agent/v1/journeys/{journeyId}/photos` 上传账单原图获得 `assetId`，随后按需调用 OCR 并保存：

1. **可选 OCR 识别（`periplus_extract_receipt`）**：
   - 需要 `journey:read` 权限，支持 `JPEG`、`PNG`、`WebP`，单张上限 **20 MiB**；可读取已关联素材或当前密钥刚暂存的素材。
   - 返回候选 `fields` 与识别文本 `lines`，**不会写入数据库**。
   - 遇到 `OCR_UNAVAILABLE` 或 `OCR_FAILED` 时，仍可直接走手动确认字段写入。
2. **确认后写入（`periplus_add_receipt`）**：
   - 需先与用户核对候选字段；金额使用十进制字符串（如 `"12.30"`），币种为 3 位大写字母（如 `"CNY"`、`"SGD"`），未知字段传 `null`，单条事件最多 20 张账单。
3. **修改与移除（`periplus_update_receipt` / `periplus_remove_receipt`）**：
   - `periplus_update_receipt` 接收完整 `fields`（不含 `assetId`）；`periplus_remove_receipt` 仅解除关联，不删除原图素材。
   - 同行者（MEMBER）仅可修改或移除本人添加的账单。
