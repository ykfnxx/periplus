import { useI18n } from "@/lib/i18n/react"
import { useState } from "react"
import { Check, ChevronRight, RefreshCw } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { Button } from "@/components/kumo/components/button/button"
import type { AgentKey } from "../contracts"
import { keyStatus, starterPrompts } from "../model/access"
import { modalLayout } from "./CreateAgentKeyModal"
import AgentSetupMethods from "./AgentSetupMethods"
import CopyButton from "./CopyButton"

export default function AgentSetupGuide({
  current,
  secret,
  now,
  mcpUrl,
  busy,
  error,
  paused,
  onClose,
  onDiscard,
  onResume,
}: {
  current?: AgentKey
  secret?: string
  now: number
  mcpUrl: string
  busy: boolean
  error: string
  paused: boolean
  onClose: () => void
  onDiscard: () => void
  onResume: () => void
}) {
  const { t } = useI18n()
  const [saved, setSaved] = useState(false)
  const [guard, setGuard] = useState<"unsaved" | "discard" | null>(null)
  const [trouble, setTrouble] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const status = current && keyStatus(current, now)
  const connected = status === "connected"
  const waiting = status === "waitingForConnection"
  const unsaved = waiting && secret && !saved
  const confirm =
    waiting && (guard === "discard" || (unsaved && guard === "unsaved"))
  const discard = guard === "discard"
  const whoami = new URL(mcpUrl).origin + "/api/agent/v1/whoami"

  function beforeClose() {
    if (busy) return false
    if (unsaved) {
      setGuard("unsaved")
      return false
    }
    return true
  }
  return (
    <Modal
      title={current?.name ?? t("externalAgents")}
      className={modalLayout}
      beforeClose={beforeClose}
      onClose={onClose}
    >
      {(close) => (
        <>
          <div className="min-h-0 overflow-y-auto">
            <div
              role="status"
              className="min-h-14 gap-2 flex items-center justify-between border-b border-journal-line"
            >
              {connected ? (
                <div className="gap-2 flex items-center text-olive">
                  <Check size={18} />
                  <strong>{t("connected")}</strong>
                  <span className="text-xs text-journal-muted">
                    {t("firstAuthSuccess")}
                  </span>
                </div>
              ) : !waiting ? (
                <span>{t("keyDisabled")}</span>
              ) : paused ? (
                <>
                  <span className="text-journal-muted">
                    {t("checksPaused")}
                  </span>
                  <button
                    className="min-h-10 gap-1 flex items-center text-journal-accent"
                    onClick={onResume}
                  >
                    <RefreshCw size={14} />
                    {t("resumeChecks")}
                  </button>
                </>
              ) : (
                <>
                  <span className="gap-2 flex items-center">
                    <span className="size-2 motion-safe:animate-pulse rounded-full bg-russet" />
                    {t("waitingForFirstConnection")}
                  </span>
                  <button
                    className="min-h-10 text-[13px] text-journal-muted"
                    aria-expanded={trouble}
                    onClick={() => setTrouble(!trouble)}
                  >
                    {trouble ? t("hideTrouble") : t("showTrouble")}
                  </button>
                </>
              )}
            </div>
            {waiting && trouble && (
              <div className="pt-3 pb-1 border-b border-journal-line text-[13px] text-journal-muted">
                <ol className="space-y-1 pl-5 list-decimal [overflow-wrap:anywhere]">
                  <li>{t("checkKey")}</li>
                  <li>
                    {t("checkMcp", mcpUrl, "Authorization: Bearer <API Key>")}
                  </li>
                  <li>{t("checkWhoami", "GET " + whoami)}</li>
                </ol>
                <CopyButton
                  label={t("copyCheck")}
                  value={`curl -i -H "Authorization: Bearer ${secret ?? "$PERIPLUS_AGENT_KEY"}" "${whoami}"`}
                />
              </div>
            )}
            {current && connected && (
              <div className="pt-4">
                <strong>{t("tryAsking")}</strong>
                {starterPrompts(current.scopes).map((prompt) => (
                  <div
                    key={prompt}
                    className="min-h-12 gap-3 flex items-center justify-between border-b border-journal-line text-[13px]"
                  >
                    <span>{t(prompt)}</span>
                    <CopyButton label={t("copy")} value={t(prompt)} />
                  </div>
                ))}
                <button
                  aria-expanded={expanded}
                  className="min-h-12 gap-1 flex items-center text-[13px] text-journal-muted"
                  onClick={() => setExpanded(!expanded)}
                >
                  <ChevronRight
                    size={15}
                    className={expanded ? "rotate-90" : ""}
                  />
                  {expanded ? t("hideSetup") : t("showSetup")}
                </button>
              </div>
            )}
            {current && (waiting || (connected && expanded)) && (
              <AgentSetupMethods
                secret={secret}
                scopes={current.scopes}
                mcpUrl={mcpUrl}
                onSaved={() => setSaved(true)}
              />
            )}
          </div>
          {error && (
            <p role="alert" className="mb-2 text-coral">
              {error}
            </p>
          )}
          <div className="gap-2 pt-3 flex shrink-0 flex-wrap items-center justify-between border-t border-journal-line">
            {confirm ? (
              <>
                <span role="alert" className="text-[13px] text-journal-accent">
                  {discard ? t("discardQuestion") : t("unsavedKey")}
                </span>
                <div className="gap-2 ml-auto flex">
                  <Button
                    variant="secondary"
                    className="min-h-10"
                    disabled={busy}
                    onClick={() => setGuard(null)}
                  >
                    {discard ? t("keep") : t("backToCopy")}
                  </Button>
                  <Button
                    variant={discard ? "destructive" : "primary"}
                    className="min-h-10"
                    disabled={busy}
                    onClick={discard ? onDiscard : onClose}
                  >
                    {discard ? t("confirmDelete") : t("closeAnyway")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                {waiting && secret && (
                  <button
                    className="min-h-10 text-[13px] text-coral"
                    disabled={busy}
                    onClick={() => setGuard("discard")}
                  >
                    {t("discardKey")}
                  </button>
                )}
                <Button
                  className="min-h-10 ml-auto"
                  variant={waiting ? "secondary" : "primary"}
                  disabled={busy}
                  onClick={close}
                >
                  {waiting ? t("setupLater") : t("done")}
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
