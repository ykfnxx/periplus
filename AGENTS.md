# Periplus - Agent Instructions

> 旅行轨迹规划平台 - 面向开发者的协作指南

---

## 1. 项目阶段声明

**当前处于初期开发迭代阶段。**

- **不考虑向后兼容** — API、数据结构、接口随时可能重构，无需保留废弃代码或兼容性层
- **不考虑迁移策略** — 数据库 schema 变更直接改，不维护旧版本数据迁移
- **快速验证优先** — 功能先跑通再优化，不要过度设计
- **随时可能推翻重来** — 如果某个方案被证明不合适，直接重写，不要修补

---

## 2. 代码规范

### 2.1 注释规则

**注释和实现写在一处，不要拆分。**

- 正确：

  ```typescript
  // Convert recorded coordinates to WGS84 before rendering.
  const path = points.map((p) => [p.lng, p.lat])
  ```

- 错误（不要单独写注释文件或注释块）：

  ```typescript
  // 见 docs/coordinate-system.md 了解坐标系说明
  const path = points.map((p) => [p.lng, p.lat])
  ```

- **禁止创建独立的注释/说明文档来阐述代码逻辑** — 代码本身 + 行内注释就是全部文档
- **复杂逻辑必须在代码旁立即解释**，不要让读者跳转到别处查看

### 2.2 其他规范

- 遵循现有代码风格（TypeScript 严格模式、Tailwind CSS、Kumo 组件源码（统一 Lucide 图标））
- 颜色/阴影一律使用 `packages/ui/styles/theme.css` `@theme` 中注册的 token 类（如 `bg-ink`、`text-russet`、`border-ink-10`、`shadow-periplus`），禁止再写 `var(--periplus-*)` 或 `rgb(44_36_22_/N%)` 形式的 arbitrary value；地图 SDK 相关的 JS 色值常量在 `lib/ui/map-theme.ts`，与 CSS token 双改
- 每个文件一个明确职责，保持小而聚焦
- 使用 Zustand 进行客户端状态管理
- 地图使用 MapLibre GL 与 OpenFreeMap；`lib/map.ts` 管理底图与视野，显示坐标统一为 WGS84
- **禁止使用 emoji**：代码、注释、UI 文案、提交信息、设计文档和 Agent 输出中都不得新增 emoji，除非用户明确要求处理既有 emoji 内容

---

## 3. 提交规则

### 3.1 docs/superpowers 目录

**docs/superpowers/ 目录下的文件不提交到 Git。**

- 该目录已从 Git 跟踪中移除，并加入 `.gitignore`
- 设计文档、实现计划等文件保留在本地工作区，不进入版本控制
- 如果后续需要提交 docs 目录下的其他文件，**必须经用户明确同意**

### 3.2 提交前检查

```bash
npm run typecheck   # TypeScript 类型检查
npm run test        # 单元测试
npm run build       # 生产构建
```

三项全部通过后再提交。

---

## 4. 技术栈

| 层级   | 技术                    |
| ------ | ----------------------- |
| 框架   | Next.js 16 (App Router) |
| 语言   | TypeScript 5 (严格模式) |
| 样式   | Tailwind CSS 4 + Kumo   |
| 地图   | MapLibre GL + OpenFreeMap     |
| 数据库 | PostgreSQL / OpenDAL    |
| ORM    | Prisma                  |
| 状态   | Zustand                 |
| 布局   | react-resizable-panels  |
| 拖拽   | @dnd-kit/react          |
| 动效   | Motion                  |
| 图标   | Lucide                  |
| 测试   | Vitest + Playwright     |

---

## 5. 项目配置

应用配置通过 env 文件提供，代码中只保留薄配置读取层：

- `.env.local`：本机开发实际配置，已被 `.gitignore` 忽略
- `.env.example`：可提交的配置模板
- `config/periplus.ts`：浏览器可见配置读取层，只读取 `NEXT_PUBLIC_*`
- `config/periplus.server.ts`：服务端配置读取层，读取数据库、认证、资源存储和 OCR 等配置

**注意**：

- OpenFreeMap 底图无需 API Key，保留地图署名
- 新增配置项应先加入 `.env.example`，再通过 `config/periplus.ts` 或 `config/periplus.server.ts` 读取
- 运行本地命令时不要再临时前缀 `DATABASE_URL=...`，配置应来自 `.env.local`

## 6. 前端业务与 UI 边界

- `modules/{travelogue,auth,agent}/ui` 接收数据与明确操作回调，不引用业务状态、HTTP、数据库或 IndexedDB。
- `application` 管理保存、队列、重试与恢复；`model` 放纯数据转换和规则；两者不依赖 React、DOM 或具体适配器。
- `ports.ts` 定义外部能力，`adapters` 实现 HTTP／本机存储，`react` 负责实例生命周期、订阅和页面接线。账号或旅程切换必须隔离旧实例。
- 图片临时预览 URL 由 UI 创建和释放，业务层只保留文件及上传状态。
- `Component.preview.tsx` 与组件同目录，通过开发模式 `/ui-preview` 检查；生产返回 404。预览使用本地数据和回调，不需要登录或可用数据库，但 Next 启动仍需有效格式的配置。
- `npm run lint` 同时检查静态、动态、相对路径和 barrel 导出后的依赖边界。新增业务规则测 `tests/application`；纯组件测 `tests/ui`，其 setup 不加载服务端配置。

---

_本文件如有变更，直接提交，无需用户额外同意。_
