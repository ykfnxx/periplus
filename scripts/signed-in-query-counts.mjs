import { readFileSync } from "node:fs"

const groups = new Map()
let group
for (const line of readFileSync(0, "utf8").split("\n")) {
  const start = line.match(/ AS perf_probe_(atlas|directory)_start\s*$/)
  if (start) {
    group = { phase: "postgres", endpoint: start[1], statements: 0, executionMs: 0, tables: {} }
    groups.set(group.endpoint, group)
    continue
  }
  if (/ AS perf_probe_(atlas|directory)_end\s*$/.test(line)) {
    group = undefined
    continue
  }
  const query = line.match(/duration: ([\d.]+) ms\s+(?:execute .*|statement): (.*)$/)
  if (!group || !query) continue
  const table = query[2].match(/FROM "public"\."(\w+)"/)?.[1] ?? "other"
  group.statements++
  group.executionMs += Number(query[1])
  group.tables[table] = (group.tables[table] ?? 0) + 1
}
if (groups.size !== 2) throw new Error("Missing PostgreSQL measurement markers")
for (const result of groups.values()) console.log(JSON.stringify({ ...result, executionMs: Math.round(result.executionMs * 100) / 100 }))
