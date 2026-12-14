import type { Locale } from "@/lib/i18n/locale"

export type DocLocale = "zh" | "en"
export type DocPillarId = "intro" | "features" | "developers"

export interface LocalizedText {
  zh: string
  en: string
}

export interface DocPageMeta {
  slug: string
  pillar: DocPillarId
  groupKey: string
  title: LocalizedText
  description: LocalizedText
  agentSpec?: string
}

export interface DocSidebarGroup {
  key: string
  label: LocalizedText
  slugs: string[]
}

export interface DocPillarMeta {
  id: DocPillarId
  label: LocalizedText
  defaultSlug: string
  groups: DocSidebarGroup[]
}

export interface AgentSpecMeta {
  slug: string
  title: string
  summary: string
}

export interface DocTocItem {
  id: string
  text: string
  level: 2 | 3
}

export interface DocSearchEntry {
  slug: string
  pillar: DocPillarId
  pillarLabel: string
  groupLabel: string
  title: string
  description: string
  headings: { id: string; text: string }[]
  excerpt: string
}

export function toDocLocale(locale: Locale): DocLocale {
  return locale === "en" ? "en" : "zh"
}

export const DOC_PAGES: readonly DocPageMeta[] = [
  {
    slug: "welcome",
    pillar: "intro",
    groupKey: "get-started",
    title: { zh: "欢迎使用 Periplus", en: "Welcome" },
    description: {
      zh: "了解 Periplus 的定位、核心功能模块以及文档阅读顺序。",
      en: "Overview of Periplus, its core modules, and where to start.",
    },
  },
  {
    slug: "first-journey",
    pillar: "intro",
    groupKey: "get-started",
    title: { zh: "创建第一份游记", en: "Your first journey" },
    description: {
      zh: "使用邀请码注册账号，在书架新建游记并添加第一条记录和照片。",
      en: "Register with an invite code, create a journey in your library, and save your first entry and photos.",
    },
  },
  {
    slug: "plan-with-ai",
    pillar: "intro",
    groupKey: "get-started",
    title: { zh: "用内置 AI 规划路线", en: "Plan with built-in AI" },
    description: {
      zh: "在游记内打开路线规划，输入行程需求、确认备选方案并写入计划。",
      en: "Open Trip planner inside a journey, review route options, and apply planned stops.",
    },
  },
  {
    slug: "record-on-the-road",
    pillar: "intro",
    groupKey: "get-started",
    title: { zh: "旅途记录与离线草稿", en: "Record on the road" },
    description: {
      zh: "将计划转为实际记录、上传照片读取地点、拍账单记账，以及离线使用本机草稿箱。",
      en: "Mark planned stops as arrived, pick up locations from photos, scan receipts, and write offline drafts.",
    },
  },
  {
    slug: "write-together",
    pillar: "intro",
    groupKey: "share-and-extend",
    title: { zh: "共写、分享与地图偶遇", en: "Share and collaborate" },
    description: {
      zh: "邀请同行者一起记录、生成可撤销的只读分享链接，或开启地图偶遇。",
      en: "Invite collaborators, publish a revocable read-only link, or opt in to map encounters.",
    },
  },
  {
    slug: "connect-your-agent",
    pillar: "intro",
    groupKey: "share-and-extend",
    title: { zh: "接入你的外部 Agent", en: "Connect your agent" },
    description: {
      zh: "在账号设置中创建密钥、配置外部 AI 客户端并确认连接状态。",
      en: "Create an account key in settings, configure your AI client, and verify the connection.",
    },
  },
  {
    slug: "features/journeys",
    pillar: "features",
    groupKey: "journeys-and-map",
    title: { zh: "游记、记录与状态", en: "Journeys and entries" },
    description: {
      zh: "按行程顺序管理游览、用餐、住宿和交通记录，切换旅行状态并处理并发更新。",
      en: "Organize visits, meals, stays, and transit in order, manage journey status, and handle concurrent updates.",
    },
    agentSpec: "journeys",
  },
  {
    slug: "features/map-and-photos",
    pillar: "features",
    groupKey: "journeys-and-map",
    title: { zh: "地图与照片", en: "Map and photos" },
    description: {
      zh: "了解地图相纸标记、自动定位、照片拍摄地点读取、单独调整位置与大图浏览。",
      en: "How map photo markers, auto-focus, photo GPS pickup, per-photo locations, and full-screen viewing work.",
    },
    agentSpec: "map-and-photos",
  },
  {
    slug: "features/offline-drafts",
    pillar: "features",
    groupKey: "journeys-and-map",
    title: { zh: "本机草稿箱", en: "Local drafts" },
    description: {
      zh: "在无网环境将文字、照片和地点保存在本机，恢复网络后再提交到游记。",
      en: "Store notes, photos, and places locally while offline, then submit them to a journey when back online.",
    },
    agentSpec: "offline-drafts",
  },
  {
    slug: "features/planning",
    pillar: "features",
    groupKey: "planning-and-receipts",
    title: { zh: "内置路线规划", en: "Trip planner" },
    description: {
      zh: "使用内置路线规划查询地点、路程、列车与航班，通过备选卡片写入行程并随时撤销。",
      en: "Query places, travel times, trains, and flights, apply option cards, undo changes, and protect recorded entries.",
    },
    agentSpec: "planning",
  },
  {
    slug: "features/receipts",
    pillar: "features",
    groupKey: "planning-and-receipts",
    title: { zh: "拍账单与记账", en: "Receipts and expenses" },
    description: {
      zh: "拍摄或上传账单自动识别商户、日期与金额，核对后关联至记录并保留账单原图。",
      en: "Scan receipts to extract merchant, date, and totals, verify or enter fields manually, and keep originals attached.",
    },
    agentSpec: "receipts",
  },
  {
    slug: "features/collaboration",
    pillar: "features",
    groupKey: "sharing-and-encounters",
    title: { zh: "同行共写与权限", en: "Co-writing and roles" },
    description: {
      zh: "通过 7 天邀请链接邀请同行者，了解作者与同行者的编辑权限边界和素材隔离规则。",
      en: "Invite companions with 7-day links and understand owner vs. collaborator edit boundaries and asset isolation.",
    },
    agentSpec: "collaboration",
  },
  {
    slug: "features/sharing",
    pillar: "features",
    groupKey: "sharing-and-encounters",
    title: { zh: "分享页与地图偶遇", en: "Sharing and encounters" },
    description: {
      zh: "生成免登录只读分享页，或开启在他人地图中偶遇以浏览、点赞、评论和收藏公开游记。",
      en: "Publish no-sign-in read-only share links or opt in to map encounters with likes, comments, and bookmarks.",
    },
    agentSpec: "sharing",
  },
  {
    slug: "features/external-agents",
    pillar: "features",
    groupKey: "account-and-keys",
    title: { zh: "外部 Agent 与密钥管理", en: "External agents and keys" },
    description: {
      zh: "创建、管理与撤销账号级外部 Agent 密钥，配置权限范围、有效期并排查连接问题。",
      en: "Create, scope, expire, and revoke account-level external agent keys and troubleshoot connection status.",
    },
    agentSpec: "external-agents",
  },
  {
    slug: "developers/mcp",
    pillar: "developers",
    groupKey: "external-agents-and-mcp",
    title: { zh: "MCP 接入与工具目录", en: "MCP and tool reference" },
    description: {
      zh: "Streamable HTTP 端点、Bearer 密钥鉴权、whoami 接口以及按权限分组的全部 25 个 MCP 工具与错误码。",
      en: "Streamable HTTP /api/mcp endpoint, Bearer authentication, whoami, all 25 periplus_* tools by scope, and error codes.",
    },
    agentSpec: "mcp",
  },
  {
    slug: "developers/concurrency-and-batches",
    pillar: "developers",
    groupKey: "external-agents-and-mcp",
    title: { zh: "并发修订、幂等与批量写入", en: "Revisions and batches" },
    description: {
      zh: "乐观并发版本号、idempotencyKey 重放语义、batch_events 原子批量写入、已记录保护与修订撤销。",
      en: "Optimistic revisions, idempotency replay semantics, atomic batch_events, recorded-event protection, and revision undo.",
    },
    agentSpec: "concurrency",
  },
  {
    slug: "developers/media-and-receipts",
    pillar: "developers",
    groupKey: "external-agents-and-mcp",
    title: { zh: "照片上传与账单协议", en: "Media and receipts API" },
    description: {
      zh: "分阶段照片上传与 uploadId 幂等、完整 photo 列表替换规则、Range 读取以及账单 OCR 到落库流程。",
      en: "Staged photo uploads with uploadId idempotency, full photo list replacement, Range reads, and receipt OCR-to-save protocol.",
    },
    agentSpec: "media",
  },
  {
    slug: "developers/self-hosting",
    pillar: "developers",
    groupKey: "self-hosting",
    title: { zh: "本地开发与自部署", en: "Local setup and self-hosting" },
    description: {
      zh: "运行环境、PostgreSQL 与 OpenDAL 存储配置、PaddleOCR 与路线侧车服务以及常用开发验证命令。",
      en: "Runtime requirements, PostgreSQL and OpenDAL storage, PaddleOCR and travel sidecars, and development commands.",
    },
  },
] as const

export const DOC_PILLARS: readonly DocPillarMeta[] = [
  {
    id: "intro",
    label: { zh: "入门", en: "Introduction" },
    defaultSlug: "welcome",
    groups: [
      {
        key: "get-started",
        label: { zh: "快速开始", en: "Get started" },
        slugs: [
          "welcome",
          "first-journey",
          "plan-with-ai",
          "record-on-the-road",
        ],
      },
      {
        key: "share-and-extend",
        label: { zh: "协作与扩展", en: "Share & extend" },
        slugs: ["write-together", "connect-your-agent"],
      },
    ],
  },
  {
    id: "features",
    label: { zh: "功能", en: "Features" },
    defaultSlug: "features/journeys",
    groups: [
      {
        key: "journeys-and-map",
        label: { zh: "游记与地图", en: "Journeys & Map" },
        slugs: [
          "features/journeys",
          "features/map-and-photos",
          "features/offline-drafts",
        ],
      },
      {
        key: "planning-and-receipts",
        label: { zh: "智能规划与账单", en: "Planning & Receipts" },
        slugs: ["features/planning", "features/receipts"],
      },
      {
        key: "sharing-and-encounters",
        label: { zh: "共写、分享与偶遇", en: "Sharing & Encounters" },
        slugs: ["features/collaboration", "features/sharing"],
      },
      {
        key: "account-and-keys",
        label: { zh: "账号与密钥", en: "Account & Keys" },
        slugs: ["features/external-agents"],
      },
    ],
  },
  {
    id: "developers",
    label: { zh: "开发者", en: "Developers" },
    defaultSlug: "developers/mcp",
    groups: [
      {
        key: "external-agents-and-mcp",
        label: { zh: "外部 Agent 与 MCP", en: "External Agents & MCP" },
        slugs: [
          "developers/mcp",
          "developers/concurrency-and-batches",
          "developers/media-and-receipts",
        ],
      },
      {
        key: "self-hosting",
        label: { zh: "自部署与运行", en: "Self-hosting" },
        slugs: ["developers/self-hosting"],
      },
    ],
  },
] as const

export const AGENT_SPECS: readonly AgentSpecMeta[] = [
  {
    slug: "mcp",
    title: "MCP & Tool Reference",
    summary:
      "Streamable HTTP /api/mcp, Bearer sk_periplus_* auth, /api/agent/v1/whoami, scopes, 25 periplus_* tools, and error codes.",
  },
  {
    slug: "concurrency",
    title: "Concurrency, Idempotency & Batches",
    summary:
      "expectedRevision checks, idempotencyKey replay semantics, batch_events (1..100 ops, clientRef), RECORDED_EVENT_PROTECTED, revert_revision, and planBaselineRevision.",
  },
  {
    slug: "media",
    title: "Media & Receipts API",
    summary:
      "Multipart photo staging with uploadId, periplus_set_event_photos full-list replacement, signed/Range reads, and extract_receipt to add_receipt workflow.",
  },
  {
    slug: "planning",
    title: "Trip Planning",
    summary:
      "Built-in Pi planner endpoints, five travel tools, PLANNED vs RECORDED stage protection, option cards, undo, and journey.finish cleanup.",
  },
  {
    slug: "journeys",
    title: "Journeys & Entries",
    summary:
      "Event categories (VISIT/MEAL/STAY/TRANSIT), rank ordering, DRAFT/ACTIVE/COMPLETED lifecycle, transit fields, and command surface.",
  },
  {
    slug: "map-and-photos",
    title: "Map & Photos",
    summary:
      "WGS84 display coordinates, EXIF GPS datum conversion, per-photo location inheritance, 100-char caption limit, and cover rules.",
  },
  {
    slug: "offline-drafts",
    title: "Offline Local Drafts",
    summary:
      "Per-account IndexedDB draft storage, HTTPS service worker cache behavior, and reconciliation on submit.",
  },
  {
    slug: "receipts",
    title: "Receipts & OCR",
    summary:
      "Local PaddleOCR constraints (JPEG/PNG/WebP up to 20 MiB), candidate confirmation, decimal string amounts, and 3-letter ISO currency codes.",
  },
  {
    slug: "collaboration",
    title: "Collaboration & Permissions",
    summary:
      "7-day invitation tokens, OWNER vs MEMBER edit and delete rules, admin behavior under user vs agent credentials, and asset isolation.",
  },
  {
    slug: "sharing",
    title: "Sharing & Map Encounters",
    summary:
      "Revocable read-only share links (/{locale}/s/{token}), DRAFT vs ACTIVE/COMPLETED filtering, visibility=PUBLIC zoom tiers, and social endpoints.",
  },
  {
    slug: "external-agents",
    title: "External Agents & Keys",
    summary:
      "Account-level key TTLs (30d/90d/never), 20 active-key cap, rotation/revocation endpoints, HMAC verification, and auth error codes.",
  },
] as const

const pageBySlug = new Map(DOC_PAGES.map((page) => [page.slug, page]))
const specBySlug = new Map(AGENT_SPECS.map((spec) => [spec.slug, spec]))
const pillarById = new Map(DOC_PILLARS.map((pillar) => [pillar.id, pillar]))

export function findDocPage(slug: string): DocPageMeta | undefined {
  return pageBySlug.get(slug)
}

export function findAgentSpec(slug: string): AgentSpecMeta | undefined {
  return specBySlug.get(slug)
}

export function findDocPillar(id: DocPillarId): DocPillarMeta {
  return pillarById.get(id)!
}

export function getPrevNextPages(slug: string): {
  prev: DocPageMeta | null
  next: DocPageMeta | null
} {
  const index = DOC_PAGES.findIndex((page) => page.slug === slug)
  if (index === -1) return { prev: null, next: null }
  return {
    prev: index > 0 ? DOC_PAGES[index - 1] : null,
    next: index < DOC_PAGES.length - 1 ? DOC_PAGES[index + 1] : null,
  }
}

export function getDocAlternateMarkdownPath(
  locale: DocLocale,
  slug: string
): string | null {
  const page = findDocPage(slug)
  if (!page) return null
  if (page.agentSpec) return `/docs/agent/${page.agentSpec}.md`
  return `/${locale}/docs/${page.slug}.md`
}

export function getDocLinkHeader(
  locale: DocLocale,
  slug: string
): string | null {
  const altPath = getDocAlternateMarkdownPath(locale, slug)
  if (!altPath) return null
  return `<${altPath}>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"; type="text/plain"`
}
