"use client"
import { useI18n } from "@/lib/i18n/react"

import { ChevronRight } from "lucide-react"
import type { PlanningToolStep } from "../planning-contracts"

export default function PlanningTrace({
  steps,
  activity,
}: {
  steps: PlanningToolStep[]
  activity?: string
}) {
  const { t, localizeMessage } = useI18n()
  const verbs: Record<string, string> = {
    periplus_get_journey: t("readItinerary"),
    periplus_search_place: t("findPlaces"),
    periplus_plan_route: t("findRoutes"),
    periplus_plan_route_matrix: t("compareRoutes"),
    periplus_search_trains: t("checkTrains"),
    periplus_search_flights: t("checkFlights"),
    periplus_present_options: t("prepareOptions"),
    periplus_batch_events: t("updateItinerary"),
  }

  const list = (
    <ol className="planning-steps">
      {steps.map((step, index) => (
        <li key={step.callId ?? index}>
          {step.summary ||
            [verbs[step.toolName] ?? t("processItinerary"), step.target]
              .filter(Boolean)
              .join(" · ")}
          {step.isError && t("incomplete")}
        </li>
      ))}
    </ol>
  )
  if (activity)
    return (
      <div className="planning-trace" role="status">
        {steps.length > 0 && list}
        <span className="planning-activity">{localizeMessage(activity)}</span>
      </div>
    )
  if (!steps.length) return null
  return (
    <details className="planning-trace">
      <summary>
        <ChevronRight size={12} />
        {t("steps", steps.length)}
      </summary>
      {list}
    </details>
  )
}
