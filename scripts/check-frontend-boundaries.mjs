import ts from "typescript"
import path from "node:path"
import { fileURLToPath } from "node:url"

export function checkFrontendBoundaries(root = process.cwd()) {
  const config = ts.readConfigFile(
    path.join(root, "tsconfig.json"),
    ts.sys.readFile
  )
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root)
  const files = parsed.fileNames.filter(
    (file) => !file.includes("/.next/") && !file.endsWith(".d.ts")
  )
  const relative = (file) => path.relative(root, file).split(path.sep).join("/")
  const uiPackage = (file) =>
    /^packages\/ui\/(primitives|components|shared)\//.test(relative(file))
  const uiPrimitives = (file) =>
    /^(components\/(ui|kumo)\/|packages\/ui\/primitives\/)/.test(relative(file))
  const uiPreviewPackage = (file) =>
    /^packages\/ui\/preview\//.test(relative(file))
  const ui = (file) =>
    /^(modules\/(travelogue|auth|agent)\/ui\/|components\/(ui|kumo)\/|packages\/ui\/|app\/ui-preview\/)/.test(
      relative(file)
    )
  const business = (file) =>
    /^modules\/(travelogue|auth|agent)\/(?:(application|model)\/|ports\.ts$)/.test(
      relative(file)
    )
  const domain = (file) => /^modules\/domain\//.test(relative(file))
  const frontend = (file) => ui(file) || business(file)
  const server = (file) =>
    /^(app\/api\/|modules\/data\/|modules\/server\/|modules\/[^/]+\/server\/|config\/.*server)/.test(
      relative(file)
    )
  const client = (file) =>
    /^(components\/|packages\/ui\/|modules\/[^/]+\/(ui|react|application|adapters|model)\/)/.test(
      relative(file)
    )
  const webEntry = (file) =>
    /^(app\/(?!api\/(?!docs\/raw\/|livez\/))|proxy\.ts$|lib\/web\/|config\/periplus\.web\.ts$)/.test(
      relative(file)
    )
  const coreApiServer = (file) =>
    /^(app\/api\/(?!docs\/raw\/|livez\/)|modules\/data\/|modules\/server\/|modules\/(?!docs\/)[^/]+\/server\/|modules\/providers\/|config\/.*server)/.test(
      relative(file)
    )
  const production = (file) => !relative(file).startsWith("tests/")
  const program = ts.createProgram(files, parsed.options)
  const checker = program.getTypeChecker()
  const forbiddenUI = (file) =>
    /^(app\/(?!ui-preview)|modules\/data\/|modules\/server\/|modules\/[^/]+\/(?:(application|adapters|react|server)\/|ports\.ts$)|modules\/providers\/|config\/.*server)/.test(
      relative(file)
    )
  const edges = new Map()
  const errors = []
  for (const file of files) {
    const source = program.getSourceFile(file)
    const imports = []
    function visit(node) {
      let specifier
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
        specifier = node.moduleSpecifier
      if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      )
        specifier = node.moduleReference.expression
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) &&
            node.expression.text === "require"))
      ) {
        specifier = node.arguments[0]
        if ((frontend(file) || domain(file)) && !ts.isStringLiteralLike(specifier))
          errors.push(
            `${relative(file)}: non-literal module loading bypasses the frontend boundary`
          )
      }
      if (specifier && ts.isStringLiteralLike(specifier)) {
        const name = specifier.text
        const target = ts.resolveModuleName(
          name,
          file,
          parsed.options,
          ts.sys
        ).resolvedModule
        if (business(file) && /^(react($|\/)|next($|\/)|zustand$)/.test(name))
          errors.push(`${relative(file)} imports UI runtime ${name}`)
        if (
          domain(file) &&
          /^(react($|\/)|next($|\/)|zustand$|@prisma\/|node:|pg$|opendal$|better-auth)/.test(
            name
          )
        )
          errors.push(`${relative(file)} imports runtime dependency ${name}`)
        if (
          uiPackage(file) &&
          /^(next($|\/)|maplibre-gl($|\/)|supercluster$|@prisma\/|node:|pg$|opendal$|better-auth)/.test(
            name
          )
        )
          errors.push(`${relative(file)} imports host runtime ${name}`)
        if (
          webEntry(file) &&
          /^(@prisma\/|pg$|opendal$|better-auth(?!\/react))/.test(name)
        )
          errors.push(`${relative(file)} imports core server runtime ${name}`)
        if (target && !target.isExternalLibraryImport) {
          imports.push(target.resolvedFileName)
          if (
            (target.resolvedFileName.includes(".preview.") ||
              uiPreviewPackage(target.resolvedFileName)) &&
            !file.includes(".preview.") &&
            !relative(file).startsWith("app/ui-preview/") &&
            !uiPreviewPackage(file)
          )
            errors.push(`${relative(file)} imports a development-only preview`)
        }
      }
      if (ts.isIdentifier(node) && (frontend(file) || domain(file))) {
        const banned =
          business(file) || domain(file)
            ? [
                "window",
                "document",
                "HTMLElement",
                "HTMLImageElement",
                "indexedDB",
                "fetch",
              ]
            : ["fetch", "indexedDB", "XMLHttpRequest"]
        const parent = node.parent
        const propertyName =
          (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          ((ts.isPropertyAssignment(parent) ||
            ts.isPropertySignature(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isPropertyDeclaration(parent)) &&
            parent.name === node)
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? checker.getShorthandAssignmentValueSymbol(parent)
          : checker.getSymbolAtLocation(node)
        const local = symbol?.declarations?.some(
          (declaration) => !declaration.getSourceFile().isDeclarationFile
        )
        const globalProperty =
          ts.isPropertyAccessExpression(parent) &&
          parent.name === node &&
          ts.isIdentifier(parent.expression) &&
          parent.expression.text === "globalThis"
        if (
          banned.includes(node.text) &&
          ((!propertyName && !local) || globalProperty)
        )
          errors.push(
            `${relative(file)}: ${node.text} crosses the ${domain(file) ? "domain" : business(file) ? "business" : "UI"} boundary`
          )
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    edges.set(file, imports)
  }
  // Resolve the complete local graph so a barrel or dynamic import cannot hide an adapter.
  for (const entry of files.filter(
    (file) => frontend(file) || server(file) || domain(file) || webEntry(file)
  )) {
    const seen = new Set([entry])
    function walk(file) {
      for (const target of edges.get(file) || []) {
        if (seen.has(target)) continue
        seen.add(target)
        const invalid = uiPrimitives(entry)
          ? /^(modules\/|packages\/ui\/components\/)/.test(relative(target)) ||
            forbiddenUI(target)
          : domain(entry)
            ? !domain(target)
            : webEntry(entry) && !ui(entry)
              ? coreApiServer(target)
              : server(entry)
                ? client(target)
                : ui(entry)
                  ? forbiddenUI(target)
                  : ui(target) ||
                    /^(app\/|modules\/data\/|modules\/server\/|modules\/providers\/|config\/.*server)|modules\/[^/]+\/(adapters|react|server)\//.test(
                      relative(target)
                    )
        if (invalid)
          errors.push(
            `${relative(entry)} reaches ${relative(target)} through ${relative(file)}`
          )
        else walk(target)
      }
    }
    walk(entry)
  }

  // Reject circular dependencies across all production source files.
  const prodFiles = files.filter(production)
  const prodSet = new Set(prodFiles)
  const color = new Map() // 0/undefined=unvisited, 1=visiting, 2=done
  const stack = []
  const reportedCycles = new Set()
  function detectCycles(node) {
    color.set(node, 1)
    stack.push(node)
    for (const target of edges.get(node) || []) {
      if (!prodSet.has(target)) continue
      const state = color.get(target)
      if (state === 1) {
        const start = stack.indexOf(target)
        const cycle = [...stack.slice(start), target].map(relative)
        const key = [...cycle.slice(0, -1)].sort().join("|")
        if (!reportedCycles.has(key)) {
          reportedCycles.add(key)
          errors.push(`Circular dependency detected: ${cycle.join(" -> ")}`)
        }
      } else if (!state) {
        detectCycles(target)
      }
    }
    stack.pop()
    color.set(node, 2)
  }
  for (const file of prodFiles) {
    if (!color.get(file)) detectCycles(file)
  }

  return [...new Set(errors)]
}
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const errors = checkFrontendBoundaries()
  if (errors.length) {
    console.error(errors.join("\n"))
    process.exitCode = 1
  } else console.log("Frontend dependency boundaries passed")
}
