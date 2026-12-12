"use client"

import { useI18n } from "@/lib/i18n/react"
import { useState } from "react"
import type { MessageKey } from "@/lib/i18n/messages/zh-CN"
import { LockKeyhole } from "lucide-react"
import { Modal } from "@/components/ui/Modal"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
import { AGENT_SCOPES, type AgentScope, type AgentKeyInput } from "../contracts"

export const modalLayout =
  "flex flex-col overflow-hidden! max-w-none! sm:w-[540px]! top-auto! sm:top-1/2! bottom-0 sm:bottom-auto! translate-y-0 sm:-translate-y-1/2 max-h-[90dvh] sm:max-h-[calc(100dvh-32px)] max-sm:rounded-b-none! max-sm:before:absolute max-sm:before:top-2 max-sm:before:left-1/2 max-sm:before:h-1 max-sm:before:w-9 max-sm:before:-translate-x-1/2 max-sm:before:rounded-full max-sm:before:bg-journal-canvas-line max-sm:pb-[max(16px,env(safe-area-inset-bottom))]! [&>h2]:truncate [&>h2]:shrink-0 [&>h2]:border-b [&>h2]:border-journal-line [&>h2]:pb-4 [&>h2]:mb-0!"

const scopeLabels: Record<AgentScope, MessageKey> = {
  "journey:read": "readPermission",
  "journey:write": "editEntries",
  "photos:upload": "uploadPhotos",
  "journey:create": "newJourney",
}
const presets = [
  ["fullAccess", AGENT_SCOPES],
  ["readWrite", ["journey:read", "journey:write"]],
  ["readOnly", ["journey:read"]],
] as const

export default function CreateAgentKeyModal({
  busy,
  error,
  onSubmit,
  onClose,
}: {
  busy: boolean
  error: string
  onSubmit: (input: AgentKeyInput) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [name, setName] = useState("")
  const [custom, setCustom] = useState(false)
  const [scopes, setScopes] = useState<AgentScope[]>([...AGENT_SCOPES])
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
      title={t("createKey")}
      className={modalLayout}
      beforeClose={() => !busy}
      onClose={onClose}
    >
      {(close) => (
        <form
          className="min-h-0 flex flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            onSubmit({ name: name.trim(), scopes, expiresInDays })
          }}
        >
          <div className="-mx-1 px-1 overflow-y-auto">
            <label className="py-4 block border-b border-journal-line">
              {t("name")}
              <Input
                aria-label={t("name")}
                className="mt-2 w-full"
                autoFocus
                maxLength={100}
                required
                value={name}
                placeholder={t("agentNameExample")}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <fieldset
              className="py-2 border-b border-journal-line"
              aria-label={t("keyPresets")}
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-[13px]">
                  {t("permissions")}
                </span>
                <button
                  type="button"
                  aria-expanded={custom}
                  className="min-h-10 text-[13px] text-journal-muted hover:text-journal-accent"
                  onClick={() => setCustom(!custom)}
                >
                  {custom ? t("hideScopes") : t("customizeScopes")}
                </button>
              </div>
              <div className="gap-x-4 sm:gap-x-6 flex flex-wrap">
                {presets.map(([label, values]) => (
                  <label
                    key={t(label)}
                    className="min-h-10 gap-1.5 flex items-center"
                  >
                    <input
                      className="size-4 accent-action"
                      type="radio"
                      name="scopes"
                      checked={
                        values.length === scopes.length &&
                        values.every((s) => scopes.includes(s))
                      }
                      onChange={() => setScopes([...values])}
                    />
                    {t(label)}
                  </label>
                ))}
              </div>
              {custom && (
                <div className="pt-1 grid grid-cols-2 border-t border-journal-line">
                  {AGENT_SCOPES.map((scope) => {
                    const locked = scope === "journey:read" && needsRead
                    return (
                      <label
                        key={scope}
                        className="min-h-10 gap-2 flex items-center"
                      >
                        <input
                          className="size-4 accent-action"
                          type="checkbox"
                          checked={scopes.includes(scope)}
                          disabled={locked}
                          onChange={() => toggle(scope)}
                        />
                        {t(scopeLabels[scope])}
                        {locked && (
                          <LockKeyhole
                            size={13}
                            className="text-journal-muted"
                          />
                        )}
                      </label>
                    )
                  })}
                </div>
              )}
            </fieldset>
            <fieldset className="mt-4 mb-3">
              <legend className="mb-1">{t("expiresIn")}</legend>
              <div className="gap-x-5 sm:gap-x-6 flex flex-wrap">
                {([30, 90, null] as const).map((days) => (
                  <label
                    key={String(days)}
                    className="min-h-10 gap-1.5 flex items-center"
                  >
                    <input
                      type="radio"
                      className="size-4 accent-action"
                      name="expiry"
                      checked={expiresInDays === days}
                      onChange={() => setExpiry(days)}
                    />
                    {days ? t("days", days) : t("never")}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {error && (
            <p role="alert" className="mb-3 text-coral">
              {error}
            </p>
          )}
          <div className="gap-2 pt-4 flex shrink-0 justify-end border-t border-journal-line">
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
              {busy ? t("generating") : t("generateKey")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
