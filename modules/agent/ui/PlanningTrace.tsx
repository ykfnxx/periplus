"use client"
import { ChevronRight } from "lucide-react"
import type { PlanningToolStep } from "../planning-contracts"

const verbs: Record<string, string> = {
  periplus_get_journey: "读取行程",
  periplus_search_place: "查找地点",
  periplus_plan_route: "查询路线",
  periplus_plan_route_matrix: "比较路线",
  periplus_search_trains: "查询列车",
  periplus_search_flights: "查询航班",
  periplus_present_options: "整理备选",
  periplus_batch_events: "更新行程",
}

export default function PlanningTrace({
  steps,
  activity,
}: {
  steps: PlanningToolStep[]
  activity?: string
}) {
  const list = (
    <ol className="planning-steps">
      {steps.map((step, index) => (
        <li key={step.callId ?? index}>
          {step.summary ||
            [verbs[step.toolName] ?? "处理行程", step.target]
              .filter(Boolean)
              .join(" · ")}
          {step.isError && " · 未完成"}
        </li>
      ))}
    </ol>
  )
  if (activity)
    return (
      <div className="planning-trace" role="status">
        {steps.length > 0 && list}
        <span className="planning-activity">{activity}</span>
      </div>
    )
  if (!steps.length) return null
  return (
    <details className="planning-trace">
      <summary>
        <ChevronRight size={12} />
        执行了 {steps.length} 步
      </summary>
      {list}
    </details>
  )
}
