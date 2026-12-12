import type { PreviewVariant } from "@/modules/travelogue/ui/workbench/fixtures.preview"
import AgentKeyManager from "./AgentKeyManager"

export default function AgentKeyPreview({
  variant,
}: {
  variant: PreviewVariant
}) {
  return (
    <AgentKeyManager
      keys={
        variant === "empty"
          ? []
          : [
              {
                id: "example",
                name: "旅行规划脚本",
                maskedKey: "sk_periplus_19b4***",
                scopes: ["journey:read", "journey:write"],
                createdAt: "2026-12-12T08:00:00Z",
                expiresAt: null,
                revokedAt: null,
                lastUsedAt: null,
              },
            ]
      }
      dialog={null}
      issued={null}
      busy={variant === "busy"}
      error={variant === "error" ? "请先登录。" : ""}
      mcpUrl="https://example.test/api/mcp"
      now={0}
      onOpen={() => {}}
      onSubmit={() => {}}
      onRevoke={() => {}}
    />
  )
}
