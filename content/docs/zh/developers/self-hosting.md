---
title: 本地开发与自部署
description: 运行环境、PostgreSQL 与 OpenDAL 存储配置、PaddleOCR 与路线侧车服务以及常用开发验证命令。
---

# 本地开发与自部署

Periplus 使用 Next.js 16（App Router）统一承载 Web 页面与产品 API，默认端口 `3001`。本页汇总基础依赖、核心环境变量与验证命令。

## 运行环境要求

- **Node.js**：22.x（容器构建基线为 `node:22.23.0-trixie-slim`，OpenDAL Linux 原生绑定需要 glibc 2.38+）
- **数据库**：PostgreSQL 15+（使用 Prisma ORM 管理 Schema 与迁移）
- **对象存储**：任意 S3 兼容私有存储桶（通过 OpenDAL 接入），本地开发或隔离测试可切换为 `fs` 或进程内 `memory`
- **地图底图**：MapLibre GL + OpenFreeMap，无需地图 API Key（保留地图署名）

## 初始化与启动

```bash
npm ci
cp .env.example .env.local
```

在 `.env.local` 中配置数据库连接、认证密钥与存储参数后，在空数据库执行初始化：

```bash
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

`npm run db:seed` 仅接受空数据库；生产环境请使用 `npx prisma migrate deploy` 执行迁移，切勿对已有生产库运行 seed。

## 核心环境变量

浏览器仅能读取 `NEXT_PUBLIC_*` 变量；所有私有配置由 `config/periplus.server.ts` 读取：

| 分组 | 关键变量 | 说明 |
| --- | --- | --- |
| 数据库 | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | 应用运行连接池地址；Neon 等环境为 Prisma CLI 提供直连地址 |
| 认证与密钥 | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `PERIPLUS_AGENT_KEY_HMAC_SECRET` | `BETTER_AUTH_URL` 为服务端规范 Origin；`PERIPLUS_AGENT_KEY_HMAC_SECRET`（至少 32 字符）可独立配置 Agent Key HMAC 密钥，多实例须一致 |
| 存储（OpenDAL） | `PERIPLUS_STORAGE_SCHEME`, `PERIPLUS_STORAGE_BUCKET`, `PERIPLUS_STORAGE_ENDPOINT`, `PERIPLUS_STORAGE_REGION`, `PERIPLUS_STORAGE_ACCESS_KEY_ID`, `PERIPLUS_STORAGE_SECRET_ACCESS_KEY`, `PERIPLUS_STORAGE_ROOT`, `PERIPLUS_STORAGE_DIRECT_PHOTO_READS` | 支持 `s3` / `fs` / `memory`；仅在 S3 端点对浏览器可达时开启 `DIRECT_PHOTO_READS` |
| 内置路线规划 | `PERIPLUS_AGENT_PROVIDER`, `PERIPLUS_AGENT_MODEL`, `PERIPLUS_AGENT_BASE_URL`, `PERIPLUS_AGENT_API_KEY`, `PERIPLUS_AGENT_MAX_STEPS`, `PERIPLUS_AGENT_TIMEOUT_MS` | 默认预算 12 步 / 120 秒；未配置 API Key 时返回 `AGENT_UNAVAILABLE` |
| 地理与班次侧车 | `PERIPLUS_PHOTON_URL`, `PERIPLUS_NOMINATIM_URL`, `PERIPLUS_VALHALLA_URL`, `PERIPLUS_MOTIS_RAIL_URL`, `PERIPLUS_FLIGHT_SIDECAR_URL` | 为地点检索、道路算路、城际火车与航班查询提供上游能力 |
| 账单 OCR | `PERIPLUS_OCR_URL`, `PERIPLUS_OCR_TIMEOUT_MS` | 本地 PaddleOCR 服务地址（默认 `http://127.0.0.1:8106/ocr`），账单原图不发送到外部托管模型 |
| 历史天气 | `PERIPLUS_WEATHER_ARCHIVE_URL`, `PERIPLUS_WEATHER_API_KEY`, `PERIPLUS_WEATHER_TIMEOUT_MS` | 历史天气查询接口（默认 Open-Meteo Archive） |

## 本地 PaddleOCR 侧车

账单原图由服务端经 OpenDAL 读取后发往本地 PaddleOCR。在独立 Python 3.11 环境中安装依赖并启动：

```bash
pip install -r ops/ocr/requirements.txt
bash ops/ocr/start.sh
```

首次启动会自动下载模型，默认监听 `127.0.0.1:8106`；修改监听端口时需同步设置 `PERIPLUS_OCR_PORT` 与 Web 端的 `PERIPLUS_OCR_URL`。

## 邀请码创建与运维健康检查

- **签发注册邀请码**：`npm run invite:create`（调用 `scripts/create-invite.ts`）
- **存活探针**：`GET /api/livez`（零数据库查询，用于容器 `HEALTHCHECK`）
- **就绪检查**：`GET /api/health`
- **容器构建**：仓库根目录 `Dockerfile` 为多阶段构建，内置 `.next`、Prisma Client、`content/docs` 与 `public`。

## 常用开发与验证命令

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 运行 `next typegen && tsc --noEmit` |
| `npm run lint` | 运行前端依赖边界检查与 ESLint |
| `npm run test:unit -- --run` | 运行单元测试、UI 组件测试与应用层测试 |
| `npm run test:schema` | 校验 Prisma Schema 基线 |
| `npm run test:e2e` | 运行 Playwright 端到端测试 |
| `npm run build` / `npm start` | 构建与运行生产版本 |
