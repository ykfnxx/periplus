import { parseArgs } from "node:util"
import { pathToFileURL } from "node:url"
import { z } from "zod"
import { periplusServerConfig } from "@/config/periplus.server"
import { prisma } from "@/modules/data/db/prisma"
import { runEvalSuite, type RunnerOptions } from "./runner"

export function parseRunnerOptions(args: string[]): RunnerOptions | null {
  const { values } = parseArgs({
    args,
    options: {
      suite: { type: "string", default: "evals/agent/datasets/dev.json" },
      cases: { type: "string" },
      mode: { type: "string", default: "recorded-geo" },
      transport: { type: "string", default: "in_process" },
      model: { type: "string", default: "live" },
      judge: { type: "string", default: "off" },
      "allow-same-model-judge": { type: "boolean", default: false },
      k: { type: "string", default: "1" },
      concurrency: { type: "string", default: "3" },
      output: { type: "string", default: "eval-output" },
      compare: { type: "string" },
      "record-geo": { type: "string" },
      "geo-snapshot": { type: "string" },
      help: { type: "boolean" },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) return null
  const positive = z.coerce.number().int().positive().safe()
  return {
    suite: values.suite,
    cases: values.cases?.split(",").map((s) => s.trim()),
    mode: z.enum(["recorded-geo", "live-geo"]).parse(values.mode),
    transport: z.enum(["in_process", "http_mcp"]).parse(values.transport),
    model: z.enum(["live", "scripted"]).parse(values.model),
    judge: z.enum(["live", "off"]).parse(values.judge),
    allowSameModelJudge: values["allow-same-model-judge"],
    k: positive.parse(values.k),
    concurrency: positive.parse(values.concurrency),
    output: values.output,
    compare: values.compare,
    recordGeo: values["record-geo"],
    geoSnapshot: values["geo-snapshot"],
  }
}
export function requireDisposableDatabase(url: string) {
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname))
    throw new Error(
      "Evaluation requires a disposable database on 127.0.0.1 or localhost. Trial records are retained; discard the database after evaluation."
    )
}
export async function main(args: string[]) {
  const options = parseRunnerOptions(args)
  if (!options) {
    console.log(`Agent benchmark runner
npm run eval:agent -- --suite <path> --cases <id,id> --model live|scripted
  --mode recorded-geo|live-geo --geo-snapshot <path> --record-geo <path>
  --transport in_process|http_mcp --judge live|off --allow-same-model-judge
  --k <positive integer> --concurrency <positive integer> --output <dir> --compare <report.json>
Defaults: dev suite, live model, recorded-geo, in_process, judge off, k=1, concurrency=3.
Scripted mode exercises get_journey and clarification only; it does not measure model quality.
Replay requires exact normalized keys and fails on a missing geographic response.
HTTP MCP requires a running app sharing this isolated database and configured app URL.
DATABASE_URL must use 127.0.0.1/localhost. Immutable trial records remain in the disposable database; discard it after evaluation.
Live Judge requires PERIPLUS_EVAL_JUDGE_PROVIDER/MODEL/API_KEY/BASE_URL.
Only --allow-same-model-judge permits explicitly labelled reuse of PERIPLUS_AGENT_*.
Exit status: 0 all trials passed, 1 failed grades/runtime/Judge, 2 invalid configuration or setup.`)
    return 0
  }
  requireDisposableDatabase(periplusServerConfig.database.url)
  const report = await runEvalSuite(options)
  console.log(
    JSON.stringify({
      runId: report.runId,
      output: options.output,
      ...report.summary,
    })
  )
  return report.cases.every((grade) => grade.overallPassed) ? 0 : 1
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Evaluation failed")
    process.exitCode = 2
  } finally {
    await prisma.$disconnect()
  }
}
