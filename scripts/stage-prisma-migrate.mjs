import fs from "node:fs"
import path from "node:path"

// Stage only the Prisma CLI dependency closure needed by `prisma migrate deploy`
// inside the slim standalone Docker image, dropping duplicate query engines,
// client WASM bundles, source maps, and TypeScript sources.
const targetDir = process.argv[2]
if (!targetDir) {
  console.error("Usage: node scripts/stage-prisma-migrate.mjs <targetDir>")
  process.exit(1)
}

fs.rmSync(targetDir, { recursive: true, force: true })
const dstModules = path.join(targetDir, "node_modules")
fs.mkdirSync(dstModules, { recursive: true })

const seen = new Set()
function copyPackage(name) {
  if (seen.has(name)) return
  const src = path.join("node_modules", name)
  const pkgPath = path.join(src, "package.json")
  if (!fs.existsSync(pkgPath)) return
  seen.add(name)
  const dst = path.join(dstModules, name)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.cpSync(src, dst, { recursive: true })
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"))
  for (const dep of Object.keys({
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
  })) {
    copyPackage(dep)
  }
}

copyPackage("prisma")

for (const rel of [
  "prisma/prisma-client",
  "prisma/build/public",
  "effect/src",
  "effect/dist/dts",
]) {
  fs.rmSync(path.join(dstModules, rel), { recursive: true, force: true })
}

for (const dir of ["prisma", "@prisma/engines"]) {
  const full = path.join(dstModules, dir)
  if (!fs.existsSync(full)) continue
  for (const entry of fs.readdirSync(full)) {
    if (entry.startsWith("libquery_engine")) {
      fs.rmSync(path.join(full, entry), { force: true })
    }
  }
}

const prismaBuild = path.join(dstModules, "prisma/build")
if (fs.existsSync(prismaBuild)) {
  for (const entry of fs.readdirSync(prismaBuild)) {
    if (/^query_(engine|compiler)_bg\./.test(entry)) {
      fs.rmSync(path.join(prismaBuild, entry), { force: true })
    }
  }
}

function stripNonRuntimeFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) stripNonRuntimeFiles(full)
    else if (
      entry.name.endsWith(".map") ||
      entry.name.endsWith(".d.ts") ||
      entry.name.endsWith(".d.mts") ||
      entry.name.endsWith(".d.cts")
    ) {
      fs.rmSync(full, { force: true })
    }
  }
}

stripNonRuntimeFiles(dstModules)
