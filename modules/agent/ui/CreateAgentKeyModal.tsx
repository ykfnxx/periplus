"use client"
import { useI18n } from "@/lib/i18n/react"
import type { MessageKey } from "@/lib/i18n/messages/zh-CN"

import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
import {
  AGENT_SCOPES,
  type AgentScope,
  type AgentKey,
  type AgentKeyInput,
  type IssuedAgentKey,
} from "../contracts"

export const scopeLabels: Record<AgentScope, MessageKey> = {
  "journey:read": "readPermission",
  "journey:write": "editEntries",
  "photos:upload": "uploadPhotos",
  "journey:create": "newJourney",
}

export function CopyButton({ label, value }: { label: string; value: string }) {
  const { t } = useI18n()

  const [notice, setNotice] = useState("")
  return (
    <Button
      type="button"
      variant="ghost"
      className="min-h-10 text-sm! shrink-0"
      aria-live="polite"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setNotice(t("copied"))
        } catch {
          setNotice(t("copyManually"))
        }
        setTimeout(() => setNotice(""), 2000)
      }}
    >
      {notice === t("copied") ? <Check size={15} /> : <Copy size={15} />}
      {notice || label}
    </Button>
  )
}

function Connection({
  issued,
  current,
  mcpUrl,
  close,
}: {
  issued: IssuedAgentKey
  current?: AgentKey
  mcpUrl: string
  close: () => void
}) {
  const { t } = useI18n()

  const [cli, setCli] = useState(false)
  const { apiKey } = issued
  const origin = new URL(mcpUrl).origin
  const snippet = cli
    ? `export PERIPLUS_AGENT_KEY="${apiKey}"\nnode scripts/agent-client.mjs whoami --origin "${origin}"\nnode scripts/agent-client.mjs call --origin "${origin}" --name tools/list`
    : JSON.stringify(
        {
          mcpServers: {
            periplus: {
              type: "http",
              url: mcpUrl,
              headers: { Authorization: "Bearer " + apiKey },
            },
          },
        },
        null,
        2
      )
  return (
    <>
      <div className="gap-2 flex flex-wrap justify-between">
        <strong className="text-journal-accent">{t("saveKeyNow")}</strong>
        <span
          role="status"
          className={current?.lastUsedAt ? "text-olive" : "text-journal-muted"}
        >
          {!current || current.revokedAt
            ? t("inactive")
            : current.lastUsedAt
              ? t("connected")
              : t("waitingForFirstConnection")}
        </span>
      </div>
      <div className="my-4 gap-1 rounded-lg p-3 flex items-center bg-journal-chip">
        <code
          aria-label={t("agentKeys")}
          className="min-w-0 text-sm flex-1 break-all select-all"
        >
          {apiKey}
        </code>
        <CopyButton label={t("copyKey")} value={apiKey} />
      </div>
      <div className="gap-1 flex flex-wrap items-center">
        {["MCP JSON", t("environmentCli")].map((label, index) => (
          <Button
            key={label}
            type="button"
            variant={cli === !!index ? "primary" : "ghost"}
            aria-pressed={cli === !!index}
            className="min-h-10 px-2! text-sm!"
            onClick={() => setCli(!!index)}
          >
            {label}
          </Button>
        ))}
      </div>
      <pre className="my-3 rounded-lg p-3 text-xs leading-5 max-h-[min(15rem,32dvh)] overflow-y-auto border border-journal-line bg-journal-canvas break-all whitespace-pre-wrap select-all">
        {snippet}
      </pre>
      <div className="flex items-center justify-between">
        <CopyButton
          key={String(cli)}
          label={t("copySnippet")}
          value={snippet}
        />
        <Button variant="primary" className="min-h-10" onClick={close}>
          {t("done")}
        </Button>
      </div>
    </>
  )
}

export default function CreateAgentKeyModal({
  original,
  issued,
  current,
  mcpUrl,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  original: AgentKey | null
  issued: IssuedAgentKey | null
  current?: AgentKey
  mcpUrl: string
  busy: boolean
  error: string
  onSubmit: (input: AgentKeyInput) => void
  onClose: () => void
}) {
  const { t, localizeMessage } = useI18n()

  const [name, setName] = useState(original?.name || "")
  const [scopes, setScopes] = useState<AgentScope[]>(
    original?.scopes ?? [...AGENT_SCOPES]
  )
  const [expiresInDays, setExpiry] =
    useState<AgentKeyInput["expiresInDays"]>(90)
  const needsRead =
    scopes.includes("journey:write") || scopes.includes("photos:upload")
  function toggle(scope: AgentScope) {
    if (scopes.includes(scope)) setScopes(scopes.filter((s) => s !== scope))
    else if (
      (scope === "journey:write" || scope === "photos:upload") &&
      !scopes.includes("journey:read")
    )
      setScopes(["journey:read", ...scopes, scope])
    else setScopes([...scopes, scope])
  }
  return (
    <Modal
      title={
        issued
          ? issued.key.name
          : original
            ? t("rotateKey")
            : t("createAgentKey")
      }
      className="w-[min(520px,calc(100vw-24px))] max-w-none! [overflow-wrap:anywhere]"
      beforeClose={() => !busy}
      onClose={onClose}
    >
      {(close) => (
        <>
          {error && (
            <p role="alert" className="mb-3 text-coral">
              {localizeMessage(error)}
            </p>
          )}
          {issued ? (
            <Connection
              issued={issued}
              current={current}
              mcpUrl={mcpUrl}
              close={close}
            />
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                onSubmit({ name: name.trim(), scopes, expiresInDays })
              }}
              className="space-y-5"
            >
              {original ? (
                <p className="break-all">{t("rotateWarning", original.name)}</p>
              ) : (
                <>
                  <label className="block">
                    {t("name")}{" "}
                    <Input
                      className="mt-2 w-full"
                      autoFocus
                      maxLength={100}
                      required
                      value={name}
                      placeholder={t("agentNameExample")}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <fieldset>
                    <legend>{t("permissionsForAllJourneys")}</legend>
                    <div className="mt-2 gap-x-2 sm:grid-cols-2 grid grid-cols-1">
                      {AGENT_SCOPES.map((scope) => (
                        <label
                          key={scope}
                          className="min-h-10 gap-2 flex items-center"
                        >
                          <input
                            className="size-4 accent-journal-accent"
                            type="checkbox"
                            checked={scopes.includes(scope)}
                            disabled={needsRead && scope === "journey:read"}
                            onChange={() => toggle(scope)}
                          />
                          {t(scopeLabels[scope])}
                        </label>
                      ))}
                    </div>
                    {needsRead && (
                      <p className="mt-1 text-xs text-journal-muted">
                        {t("readRequired")}
                      </p>
                    )}
                  </fieldset>
                </>
              )}
              <fieldset>
                <legend>{t("expiresIn")}</legend>
                <div className="mt-2 gap-1.5 flex flex-wrap">
                  {([30, 90, null] as const).map((days) => (
                    <Button
                      type="button"
                      className="min-h-10 flex-1 justify-center! whitespace-nowrap max-sm:px-2!"
                      key={String(days)}
                      aria-pressed={expiresInDays === days}
                      variant={expiresInDays === days ? "primary" : "secondary"}
                      onClick={() => setExpiry(days)}
                    >
                      {days ? t("days", days) : t("neverExpires")}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <div className="gap-2 flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-10"
                  disabled={busy}
                  onClick={close}
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  className="min-h-10"
                  disabled={busy || !name.trim() || !scopes.length}
                >
                  {busy
                    ? t("generating")
                    : original
                      ? t("confirmRotation")
                      : t("generateKey")}
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  )
}
