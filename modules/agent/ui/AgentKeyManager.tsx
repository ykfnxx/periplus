"use client"

import { useI18n } from "@/lib/i18n/react"
import Link from "next/link"
import { ArrowLeft, Plus } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { useConfirmation } from "@/components/ui/Modal"
import type { AgentKey, AgentKeyDialog, AgentKeyInput } from "../contracts"
import { keyStatus } from "../model/access"
import CreateAgentKeyModal from "./CreateAgentKeyModal"
import AgentSetupGuide from "./AgentSetupGuide"
import CopyButton from "./CopyButton"

export default function AgentKeyManager({
  keys,
  dialog,
  busy,
  error,
  paused,
  mcpUrl,
  now,
  onOpen,
  onSubmit,
  onRevoke,
  onResume,
}: {
  keys: AgentKey[]
  dialog: AgentKeyDialog
  busy: boolean
  error: string
  paused: boolean
  mcpUrl: string
  now: number
  onOpen: (dialog: AgentKeyDialog) => void
  onSubmit: (input: AgentKeyInput) => void
  onRevoke: (id: string) => void
  onResume: () => void
}) {
  const { t, path, localizeMessage } = useI18n()
  const { ask, confirmation } = useConfirmation()
  const visible = keys.filter((key) => !key.revokedAt)
  const count = visible.filter(
    (key) => keyStatus(key, now) !== "expired"
  ).length
  const full = count >= 20
  const close = () => onOpen(null)
  return (
    <main className="journal-workbench min-h-dvh bg-journal-canvas">
      <section className="px-4 pt-5 pb-16 sm:px-7 sm:pt-9 mx-auto max-w-[720px]">
        <header className="gap-x-2 gap-y-1 pb-5 flex flex-wrap items-center border-b border-journal-line">
          <Link
            href={path("/journeys")}
            aria-label={t("backToLibrary")}
            className="size-10 grid place-items-center hover:text-journal-accent"
          >
            <ArrowLeft size={20} />
          </Link>
          <h1 className="flex-1 whitespace-nowrap max-[360px]:text-[18px]!">
            {t("externalAgents")}
          </h1>
          {count >= 15 && (
            <span className="text-xs text-journal-muted tabular-nums max-[420px]:order-last max-[420px]:w-full max-[420px]:text-right">
              {count} / 20
            </span>
          )}
          <Button
            variant="primary"
            className="min-h-10"
            disabled={busy || full}
            onClick={() => onOpen("create")}
          >
            <Plus size={16} />
            {t("createKey")}
          </Button>
        </header>
        <div className="gap-x-4 py-3 flex flex-wrap items-center border-b border-journal-line">
          <span className="font-medium mr-auto">{t("mcpAddress")}</span>
          <code className="min-w-0 max-sm:order-last sm:flex-1 basis-full text-[13px] break-all text-journal-muted select-all">
            {mcpUrl}
          </code>
          <Link
            href={path("/docs/developers/mcp")}
            className="min-h-10 inline-flex items-center text-[13px] text-journal-muted hover:text-journal-accent hover:underline"
          >
            {t("developerDocs")}
          </Link>
          <CopyButton label={t("copy")} value={mcpUrl} />
        </div>
        {full && (
          <p className="py-3 border-b border-journal-line text-journal-accent">
            {t("activeKeyLimit")}
          </p>
        )}
        {error && !dialog && (
          <p role="alert" className="mt-4 text-coral">
            {localizeMessage(error)}
          </p>
        )}
        {!visible.length ? (
          <p className="py-9 border-b border-journal-line text-journal-muted">
            {t("noKeys")}
          </p>
        ) : (
          <ul>
            {visible.map((key) => {
              const status = keyStatus(key, now)
              const expired = status === "expired"
              return (
                <li
                  key={key.id}
                  className="gap-4 flex min-h-[54px] items-center border-b border-journal-line"
                >
                  <button
                    className="min-h-11 min-w-0 gap-3 flex flex-1 items-center text-left enabled:hover:text-journal-accent"
                    disabled={busy || expired}
                    onClick={() => onOpen({ id: key.id })}
                  >
                    <span
                      className={`size-2 shrink-0 rounded-full ${expired ? "bg-ink-30" : key.lastUsedAt ? "bg-olive" : "motion-safe:animate-pulse bg-russet"}`}
                    />
                    <span className="font-medium truncate">{key.name}</span>
                    <span className="shrink-0 text-[13px] text-journal-muted">
                      {t(status)}
                    </span>
                  </button>
                  <button
                    className="min-h-11 min-w-11 text-right text-[13px] text-coral hover:underline"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await ask(t("revokeWarning", key.name), {
                          title: t("deleteKey"),
                          confirmLabel: t("confirmDelete"),
                        })
                      )
                        onRevoke(key.id)
                    }}
                  >
                    {t("delete")}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {dialog === "create" ? (
          <CreateAgentKeyModal
            busy={busy}
            error={localizeMessage(error)}
            onClose={close}
            onSubmit={onSubmit}
          />
        ) : (
          dialog && (
            <AgentSetupGuide
              current={keys.find((key) => key.id === dialog.id)}
              secret={dialog.secret}
              now={now}
              mcpUrl={mcpUrl}
              busy={busy}
              error={localizeMessage(error)}
              paused={paused}
              onClose={close}
              onDiscard={() => onRevoke(dialog.id)}
              onResume={onResume}
            />
          )
        )}
        {confirmation}
      </section>
    </main>
  )
}
