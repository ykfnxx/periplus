import { useI18n } from "@/lib/i18n/react"

export default function AgentSchematic() {
  const { t } = useI18n()

  return (
    <section className="landing-band" aria-label={t("externalAgentTitle")}>
      <div className="band-container">
        <div className="split-band-grid">
          <div>
            <h2 className="section-heading">{t("externalAgentTitle")}</h2>
            <p className="section-lead">{t("externalAgentDesc")}</p>
            <div className="agent-meta-chips tabular">
              <span className="scope-chip">journey:read</span>
              <span className="scope-chip">journey:write</span>
              <span className="scope-chip">photos:upload</span>
              <span className="scope-chip">journey:create</span>
            </div>
          </div>

          <div
            className="agent-anim-stage"
            role="img"
            aria-label={t("agentAnimLabel")}
          >
            <div className="agent-anim-grid">
              <div className="agent-node">
                <div className="agent-node-head">
                  <div className="agent-glyph" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="18"
                      height="18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="4 17 10 11 4 5" />
                      <line x1="12" y1="19" x2="20" y2="19" />
                    </svg>
                  </div>
                  <div>
                    <div className="agent-node-title">
                      {t("animAgentTitle")}
                    </div>
                    <div className="agent-node-sub">Claude · Codex</div>
                  </div>
                </div>

                <div className="agent-key-pill">
                  <span className="status-dot is-online" />
                  <span>sk_periplus_···</span>
                </div>

                <div className="agent-client-row">
                  <span className="agent-proto-tag">MCP</span>
                  <span className="agent-proto-tag">HTTP</span>
                </div>
              </div>

              <div className="agent-conduit">
                <div className="conduit-lane is-read">
                  <span className="conduit-track" />
                  <span className="conduit-packet" />
                  <span className="conduit-pill tabular">
                    <span className="conduit-step-dot" />
                    <span>{t("animStepRead")}</span>
                  </span>
                </div>

                <div className="conduit-lane is-upload">
                  <span className="conduit-track" />
                  <span className="conduit-packet" />
                  <span className="conduit-pill">
                    <span className="conduit-step-dot" />
                    <span>{t("animStepUpload")}</span>
                  </span>
                </div>

                <div className="conduit-lane is-write">
                  <span className="conduit-track" />
                  <span className="conduit-packet" />
                  <span className="conduit-pill tabular">
                    <span className="conduit-step-dot" />
                    <span>{t("animStepWrite")}</span>
                  </span>
                </div>
              </div>

              <div className="journal-schematic">
                <div className="schematic-head">
                  <span className="schematic-title">
                    <span className="seal-stamp" aria-hidden="true">
                      <svg
                        viewBox="0 0 28 28"
                        width="16"
                        height="16"
                        fill="none"
                      >
                        <rect
                          x="2"
                          y="2"
                          width="24"
                          height="24"
                          rx="5"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <path
                          d="M8.5 19.5 C 12 16, 15 12, 19.5 8.5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    <span>{t("animJournalTitle")}</span>
                  </span>
                  <span className="rev-badge tabular">
                    <span className="rev-text-old">rev 4</span>
                    <span className="rev-text-new">rev 5 ✓</span>
                  </span>
                </div>

                <div className="schematic-map" aria-hidden="true">
                  <svg viewBox="0 0 200 82" fill="none">
                    <path
                      d="M-8 56 Q 60 44, 120 58 T 212 36"
                      stroke="#c8d4d1"
                      strokeWidth="1"
                    />
                    <path
                      d="M 24 76 C 65 56, 118 42, 178 16"
                      stroke="#cddce0"
                      strokeWidth="10"
                      strokeLinecap="round"
                      opacity="0.6"
                    />
                    <path
                      d="M 32 58 C 62 46, 86 42, 108 38"
                      stroke="var(--color-map-route)"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="32"
                      cy="58"
                      r="3.5"
                      fill="var(--color-map-route)"
                      stroke="var(--color-white)"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="108"
                      cy="38"
                      r="3.5"
                      fill="var(--color-map-route)"
                      stroke="var(--color-white)"
                      strokeWidth="1.5"
                    />
                    <path
                      className="schematic-new-seg"
                      d="M 108 38 C 132 34, 150 28, 168 22"
                      stroke="var(--color-journal-accent)"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    />
                    <circle
                      className="schematic-new-ring"
                      cx="168"
                      cy="22"
                      r="5"
                      stroke="var(--color-journal-accent)"
                      strokeWidth="1.2"
                      fill="none"
                    />
                    <circle
                      className="schematic-new-dot"
                      cx="168"
                      cy="22"
                      r="4.2"
                      fill="var(--color-journal-accent)"
                      stroke="var(--color-white)"
                      strokeWidth="1.5"
                    />
                  </svg>
                </div>

                <div className="schematic-entries">
                  <div className="schematic-row">
                    <span className="schematic-row-bar" />
                    <span className="schematic-row-lines">
                      <span className="schematic-line is-title" />
                      <span className="schematic-line" />
                    </span>
                  </div>
                  <div className="schematic-row is-incoming">
                    <span className="schematic-row-bar" />
                    <div>
                      <div className="schematic-row-label">
                        {t("animNewStop")}
                      </div>
                      <div className="schematic-row-meta tabular">
                        {t("animNewMeta")}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
