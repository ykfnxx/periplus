import { useState } from "react"
import type { PreviewVariant } from "@/modules/travelogue/ui/workbench/fixtures.preview"
import type { AgentKey, AgentKeyDialog } from "../contracts"
import AgentKeyManager from "./AgentKeyManager"

const example: AgentKey = {
  id: "example",
  name: "办公电脑",
  maskedKey: "example***",
  scopes: ["journey:read", "journey:write"],
  createdAt: "2026-12-12T08:00:00Z",
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
}

export default function AgentKeyPreview({
  variant,
}: {
  variant: PreviewVariant
}) {
  const [keys, setKeys] = useState<AgentKey[]>(
    variant === "empty"
      ? []
      : [
          example,
          {
            ...example,
            id: "connected",
            name: "随身笔记本",
            lastUsedAt: example.createdAt,
          },
          {
            ...example,
            id: "expired",
            name: "旧手机",
            expiresAt: example.createdAt,
          },
        ]
  )
  const [dialog, setDialog] = useState<AgentKeyDialog>(null)
  const [paused, setPaused] = useState(variant === "conflict")
  return (
    <AgentKeyManager
      keys={keys}
      dialog={dialog}
      paused={paused}
      busy={variant === "busy"}
      error={variant === "error" ? "请先登录。" : ""}
      mcpUrl="https://example.test/api/mcp"
      now={Date.parse("2026-12-12T09:00:00Z")}
      onOpen={setDialog}
      onResume={() => setPaused(false)}
      onSubmit={({ name, scopes }) => {
        const id = crypto.randomUUID()
        setKeys([{ ...example, id, name, scopes }, ...keys])
        setDialog({ id, secret: "example-key-for-preview-only" })
      }}
      onRevoke={(id) => {
        setKeys(keys.filter((key) => key.id !== id))
        setDialog(null)
      }}
    />
  )
}
