"use client"
import { useI18n } from "@/lib/i18n/react"

import Link from "next/link"
import { ArrowLeft, Plus } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { useConfirmation } from "@/components/ui/Modal"
import type { AgentKey, AgentKeyInput, IssuedAgentKey } from "../contracts"
import CreateAgentKeyModal, {
  CopyButton,
  scopeLabels,
} from "./CreateAgentKeyModal"

export default function AgentKeyManager({
  keys,
  dialog,
  issued,
  busy,
  error,
  mcpUrl,
  now,
  onOpen,
  onSubmit,
  onRevoke,
}: {
  keys: AgentKey[]
  dialog: "create" | AgentKey | null
  issued: IssuedAgentKey | null
  busy: boolean
  error: string
  mcpUrl: string
  now: number
  onOpen: (dialog: "create" | AgentKey | null) => void
  onSubmit: (input: AgentKeyInput) => void
  onRevoke: (id: string) => void
}) {
  const { t, path, localizeMessage } = useI18n()

  const { ask, confirmation } = useConfirmation()
  return (
    <main className="journal-workbench">
      <section className="max-w-3xl px-4 pt-6 pb-16 sm:px-8 sm:pt-14 mx-auto">
        <header className="gap-3 flex items-center">
          <Link
            href={path("/journeys")}
            aria-label={t("backToLibrary")}
            className="size-10 grid place-items-center rounded-full hover:bg-journal-soft"
          >
            <ArrowLeft size={20} />
          </Link>
          <h1 className="flex-1">{t("agentKeys")}</h1>
          <Button
            variant="primary"
            className="min-h-10"
            disabled={busy}
            onClick={() => onOpen("create")}
          >
            <Plus size={16} />
            {t("createKey")}
          </Button>
        </header>
        <p className="mt-4 text-journal-muted">{t("keyScopeDescription")}</p>
        <div className="mt-5 gap-x-3 rounded-xl px-4 py-2 sm:flex grid grid-cols-[1fr_auto] items-center bg-journal-soft">
          <strong>MCP</strong>
          <code className="min-w-0 pb-2 text-sm sm:pb-0 col-span-2 row-start-2 flex-1 break-all">
            {mcpUrl}
          </code>
          <CopyButton label={t("copyUrl")} value={mcpUrl} />
        </div>
        {error && !dialog && (
          <p role="alert" className="mt-4 text-coral">
            {localizeMessage(error)}
          </p>
        )}
        {!keys.length ? (
          <p className="py-16 text-center text-journal-muted">
            {t("createKeyHint")}
          </p>
        ) : (
          <ul className="mt-5 divide-y divide-journal-line">
            {keys.map((key) => {
              const expired = key.expiresAt && Date.parse(key.expiresAt) <= now
              const status = key.revokedAt
                ? t("revoked")
                : expired
                  ? t("expired")
                  : ""
              return (
                <li
                  key={key.id}
                  className="gap-x-4 gap-y-2 py-5 flex flex-wrap items-center justify-between"
                >
                  <div className="min-w-0 flex-[1_1_18rem]">
                    <div className="gap-x-3 gap-y-1 flex flex-wrap items-baseline">
                      <h3 className="break-all">{key.name}</h3>
                      <code className="text-xs text-journal-muted">
                        {key.maskedKey}
                      </code>
                      {status && (
                        <span className="text-sm text-journal-muted">
                          {status}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 gap-1.5 flex flex-wrap">
                      {key.scopes.map((scope) => (
                        <span
                          key={scope}
                          className="rounded-md px-2 py-0.5 text-xs bg-journal-chip"
                        >
                          {t(scopeLabels[scope])}
                        </span>
                      ))}
                    </div>
                    <div className="mt-2 gap-x-4 text-xs leading-5 flex flex-wrap text-journal-muted tabular-nums">
                      <span>
                        {key.lastUsedAt
                          ? t("lastUsed") +
                            key.lastUsedAt.slice(0, 16).replace("T", " ") +
                            " UTC"
                          : t("neverUsed")}
                      </span>
                      <span>
                        {key.revokedAt
                          ? t("revokedOn", key.revokedAt.slice(0, 10))
                          : key.expiresAt
                            ? t("keyExpiresOn", key.expiresAt.slice(0, 10))
                            : t("neverExpires")}
                      </span>
                    </div>
                  </div>
                  {!status && (
                    <div className="gap-2 ml-auto flex">
                      <Button
                        variant="secondary"
                        className="min-h-10"
                        disabled={busy}
                        onClick={() => onOpen(key)}
                      >
                        {t("rotate")}
                      </Button>
                      <Button
                        variant="ghost"
                        className="min-h-10 text-coral!"
                        disabled={busy}
                        onClick={async () => {
                          if (
                            await ask(t("revokeWarning", key.name), {
                              title: t("revokeKey"),
                              confirmLabel: t("confirmRevocation"),
                            })
                          )
                            onRevoke(key.id)
                        }}
                      >
                        {t("revoke")}
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {dialog && (
          <CreateAgentKeyModal
            original={dialog === "create" ? null : dialog}
            issued={issued}
            current={keys.find((key) => key.id === issued?.key.id)}
            mcpUrl={mcpUrl}
            busy={busy}
            error={error}
            onClose={() => onOpen(null)}
            onSubmit={onSubmit}
          />
        )}
        {confirmation}
      </section>
    </main>
  )
}
