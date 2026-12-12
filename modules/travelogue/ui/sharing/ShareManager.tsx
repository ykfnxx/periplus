"use client"
import { useI18n } from "@/lib/i18n/react"

import Link from "next/link"
import type { RefObject, ReactNode } from "react"
import { ArrowLeft, Check, Copy } from "lucide-react"
import type {
  ShareStatus,
  SharePreview,
} from "@/modules/domain/contracts/sharing"
import { Button } from "@/components/kumo/components/button/button"
import SharedJourneyDocument from "./SharedJourneyDocument"
import "./share-manager.css"
export default function ShareManager({
  status,
  preview,
  includeCosts,
  busy,
  loading,
  pending,
  error,
  notice,
  online,
  link,
  confirmation,
  returnHref,
  changeCosts,
  refresh,
  confirmPending,
  publish,
  stop,
  copy,
}: {
  status: ShareStatus
  preview: SharePreview
  includeCosts: boolean
  busy: boolean
  loading: boolean
  pending: boolean
  error: string
  notice: string
  online: boolean
  link: RefObject<HTMLInputElement | null>
  confirmation: ReactNode
  returnHref: string
  changeCosts: (value: boolean) => void
  refresh: () => void
  confirmPending: () => void
  publish: () => void
  stop: () => void
  copy: () => void
}) {
  const { t, localizeMessage, path } = useI18n()

  const blocked = busy || loading || !online || !!pending
  return (
    <main className="share-management">
      <header className="share-management-heading">
        <Link
          className="share-back"
          href={returnHref}
          aria-label={t("backToJourney")}
        >
          <ArrowLeft size={20} />
        </Link>
        <h1>{t("shareJourney")}</h1>
      </header>
      <div className="share-management-layout">
        <aside
          className="share-settings"
          aria-label={t("sharing")}
          aria-busy={busy || loading}
        >
          {status.url ? (
            <>
              <p className="share-published">
                <Check size={18} />
                {t("published")}
              </p>
              <h2>{t("shareYourJourney")}</h2>
              <label className="share-link-label">
                {t("shareLink")}{" "}
                <input
                  ref={link}
                  readOnly
                  value={status.url}
                  aria-label={t("shareLink")}
                />
              </label>
              <div className="share-buttons">
                <Button
                  className="share-action share-emphasis"
                  variant="primary"
                  onClick={copy}
                >
                  <Copy size={17} />
                  {t("copyLink")}
                </Button>
                <a
                  className="share-action"
                  href={path(new URL(status.url).pathname)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("viewJournal")}
                </a>
              </div>
              <p className="share-disclosure">
                {t("anyoneWithTheLinkCanView")}
              </p>
              <div className="share-management-divider">
                <h3>{t("updateSharedJournal")}</h3>
                <p className="share-disclosure">{t("sharePreviewHint")}</p>
              </div>
            </>
          ) : (
            <>
              <h2>
                {status.revokedAt ? t("shareAgain") : t("shareEntireJourney")}
              </h2>
              <p className="share-disclosure">{t("shareDescription")}</p>
              <p className="share-summary">
                {t("entries", preview.document.events.length)} ·{" "}
                {t(
                  "photoCount",
                  preview.document.events.reduce(
                    (sum, event) => sum + event.photos.length,
                    0
                  )
                )}
              </p>
            </>
          )}
          <label className="share-cost-setting">
            <span>{t("showExpenses")}</span>
            <input
              type="checkbox"
              checked={includeCosts}
              disabled={busy || !!pending}
              onChange={(event) => {
                void changeCosts(event.target.checked)
              }}
            />
          </label>
          {!online && (
            <p className="share-message" role="status">
              {t("shareOfflineHint")}
            </p>
          )}
          {loading && (
            <p className="share-disclosure" role="status">
              {t("updatingPreview")}
            </p>
          )}
          {error && (
            <div className="share-message" role="alert">
              <p>{localizeMessage(error)}</p>
              {!pending && (
                <Button
                  variant="ghost"
                  className="share-action"
                  disabled={blocked}
                  onClick={refresh}
                >
                  {t("refreshPreview")}
                </Button>
              )}
            </div>
          )}
          {notice && (
            <p className="share-notice" role="status">
              {localizeMessage(notice)}
            </p>
          )}
          {pending ? (
            <Button
              variant="primary"
              className="share-action share-primary"
              disabled={busy || !online}
              onClick={confirmPending}
            >
              {t("confirmLastAction")}
            </Button>
          ) : (
            <Button
              variant="primary"
              className="share-action share-primary"
              disabled={
                blocked ||
                !!error ||
                preview.includeCosts !== includeCosts ||
                !preview.document.events.length
              }
              onClick={publish}
            >
              {busy
                ? t("savingProgress")
                : status.url
                  ? t("updateJournal")
                  : t("createLink")}
            </Button>
          )}
          {status.url && (
            <Button
              variant="ghost"
              className="share-action share-stop"
              disabled={blocked}
              onClick={stop}
            >
              {t("stopSharing")}
            </Button>
          )}
          {!status.url && (
            <p className="share-disclosure">
              {t("anyoneWithTheLinkCanView")}
              <br />
              {t("sharePrivacy")}
            </p>
          )}
        </aside>
        <section className="share-preview-surface" aria-label={t("preview")}>
          {preview.document.events.length ? (
            <SharedJourneyDocument
              document={preview.document}
              photoUrls={preview.photoUrls}
              preview
            />
          ) : (
            <div className="share-empty">
              <h2>{t("noEntriesToShare")}</h2>
              <p>{t("shareEmptyHint")}</p>
              <Link href={returnHref}>{t("backToJourney")}</Link>
            </div>
          )}
        </section>
      </div>
      {confirmation}
    </main>
  )
}
