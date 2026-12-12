import { useI18n } from "@/lib/i18n/react"
import { useState } from "react"
import { Tabs } from "@base-ui/react/tabs"
import { ChevronRight, Eye, EyeOff } from "lucide-react"
import type { AgentScope } from "../contracts"
import CopyButton from "./CopyButton"

const capabilities: Record<AgentScope, string> = {
  "journey:read": "read journeys",
  "journey:write": "edit events",
  "photos:upload": "upload photos",
  "journey:create": "create journeys",
}

function instructions(mcpUrl: string, scopes: AgentScope[]) {
  return `Connect to the Periplus MCP server by following these steps:
1. Ask me for my Periplus API key and store it in the local environment variable PERIPLUS_AGENT_KEY or private client config. Never commit it to a repository or print it in logs.
2. Add a Streamable HTTP MCP server:
   - Name: periplus
   - URL: ${mcpUrl}
   - Header: Authorization: Bearer <PERIPLUS_AGENT_KEY>
3. Verify connectivity with GET ${new URL(mcpUrl).origin}/api/agent/v1/whoami${scopes.includes("journey:read") ? ", then list my journeys to confirm access" : ""}.
Granted capabilities: ${scopes.map((scope) => capabilities[scope]).join(", ")}.`
}

function commands(mcpUrl: string, upload: boolean, secret?: string) {
  const origin = new URL(mcpUrl).origin
  const auth = '-H "Authorization: Bearer $PERIPLUS_AGENT_KEY"'
  const check = `export PERIPLUS_AGENT_KEY="${secret ?? "<PERIPLUS_AGENT_KEY>"}"

# Verify key and scopes
curl -sS ${auth} "${origin}/api/agent/v1/whoami"

# List available MCP tools
curl -sS "${mcpUrl}" \\
  ${auth} \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`
  if (!upload) return check
  return (
    check +
    `

# Stage a trip photo
curl -sS "${origin}/api/agent/v1/journeys/<JOURNEY_ID>/photos" \\
  ${auth} \\
  -F "file=@photo.jpg" -F "uploadId=upload-1"`
  )
}

export default function AgentSetupMethods({
  mcpUrl,
  secret,
  scopes,
  onSaved,
}: {
  mcpUrl: string
  secret?: string
  scopes: AgentScope[]
  onSaved: () => void
}) {
  const { t } = useI18n()
  const [show, setShow] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [env, setEnv] = useState(!secret)
  const [method, setMethod] = useState(0)
  const methods = [
    {
      name: t("sendToAgent"),
      copy: t("copyPrompt"),
      hint: t("sendPromptHint"),
      value: instructions(mcpUrl, scopes),
      containsSecret: false,
    },
    {
      name: t("mcpConfig"),
      copy: t("copyJson"),
      hint: t("mcpConfigHint"),
      value: JSON.stringify(
        {
          mcpServers: {
            periplus: {
              type: "http",
              url: mcpUrl,
              headers: {
                Authorization:
                  "Bearer " + (env ? "${env:PERIPLUS_AGENT_KEY}" : secret),
              },
            },
          },
        },
        null,
        2
      ),
      containsSecret: !env,
    },
    {
      name: "HTTP / curl",
      copy: t("copyCommand"),
      hint: t("curlHint"),
      value: commands(mcpUrl, scopes.includes("photos:upload"), secret),
      containsSecret: !!secret,
    },
  ]
  const active = methods[method]
  const masked =
    secret && secret.slice(0, 16) + "•".repeat(28) + secret.slice(-6)
  return (
    <>
      {secret ? (
        <div className="py-4 border-b border-journal-line">
          <div className="mb-2 flex items-center justify-between">
            <strong className="text-[13px]">API Key</strong>
            <span className="text-xs text-journal-accent">
              {t("keyShownOnce")}
            </span>
          </div>
          <div className="gap-2 flex flex-wrap items-center justify-between">
            <code
              aria-label={t("agentKey")}
              className="min-w-0 sm:flex-1 basis-full text-[13px] break-all select-all"
            >
              {show ? secret : masked}
            </code>
            <div className="gap-1 ml-auto flex items-center">
              <button
                type="button"
                aria-label={show ? t("hideKey") : t("showKey")}
                className="size-10 grid place-items-center text-journal-muted"
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <CopyButton
                label={t("copyKey")}
                value={secret}
                onCopied={onSaved}
                primary
              />
            </div>
          </div>
        </div>
      ) : (
        <p className="py-4 border-b border-journal-line text-[13px] text-journal-muted">
          {t("keyPlaceholderHint")}
        </p>
      )}
      <Tabs.Root
        value={method}
        onValueChange={(value) => setMethod(Number(value))}
        className="pt-2"
      >
        <div className="gap-x-1 max-sm:[&>button]:px-0! flex flex-wrap items-center justify-between border-b border-journal-line [&>button]:ml-auto">
          <Tabs.List
            aria-label={t("setupMethods")}
            className="gap-2 sm:gap-5 flex"
          >
            {methods.map(({ name }, index) => (
              <Tabs.Tab
                key={name}
                value={index}
                className="min-h-11 aria-selected:font-semibold border-b-2 border-transparent text-[13px] whitespace-nowrap text-journal-muted aria-selected:border-action aria-selected:text-action"
              >
                {name}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <CopyButton
            key={method + String(env)}
            label={active.copy}
            value={active.value}
            onCopied={active.containsSecret ? onSaved : undefined}
          />
        </div>
        <Tabs.Panel value={method} className="pb-3">
          <div className="min-h-12 gap-x-3 py-1 text-xs flex items-center justify-between text-journal-muted">
            <span>{active.hint}</span>
            {method === 0 && (
              <button
                type="button"
                aria-expanded={expanded}
                className="min-h-10 flex shrink-0 items-center text-journal-ink"
                onClick={() => setExpanded(!expanded)}
              >
                <ChevronRight
                  size={14}
                  className={expanded ? "rotate-90" : ""}
                />
                {expanded ? t("hidePrompt") : t("showPrompt")}
              </button>
            )}
            {method === 1 && secret && (
              <label className="min-h-10 gap-1.5 flex items-center">
                <input
                  type="checkbox"
                  className="size-4 accent-action"
                  checked={env}
                  onChange={(event) => setEnv(event.target.checked)}
                />
                {t("useEnv")}
              </label>
            )}
          </div>
          {(method !== 0 || expanded) && (
            <pre className="text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap select-all">
              {!show && secret && masked
                ? active.value.replace(secret, masked)
                : active.value}
            </pre>
          )}
        </Tabs.Panel>
      </Tabs.Root>
    </>
  )
}
