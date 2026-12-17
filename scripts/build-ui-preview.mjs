import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import esbuild from "esbuild"
import postcss from "postcss"
import tailwindcss from "@tailwindcss/postcss"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const outDir = path.join(root, ".ui-preview-dist")
const previewDir = path.join(root, "packages/ui/preview")

export async function buildUiPreview(targetDir = outDir) {
  mkdirSync(targetDir, { recursive: true })

  const cssPath = path.join(previewDir, "preview.css")
  const cssResult = await postcss([tailwindcss({ base: root })]).process(
    readFileSync(cssPath, "utf8"),
    { from: cssPath, to: path.join(targetDir, "preview.css") }
  )
  writeFileSync(path.join(targetDir, "preview.css"), cssResult.css)

  await esbuild.build({
    entryPoints: [path.join(previewDir, "main.tsx")],
    bundle: true,
    format: "esm",
    jsx: "automatic",
    target: ["es2022"],
    outfile: path.join(targetDir, "preview.js"),
    tsconfig: path.join(root, "tsconfig.json"),
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    plugins: [
      {
        name: "forbid-host-runtimes",
        setup(build) {
          build.onResolve(
            { filter: /^(next($|\/)|maplibre-gl($|\/)|@prisma\/|pg$|opendal$)/ },
            (args) => ({
              errors: [
                {
                  text: `Standalone UI preview cannot import host runtime "${args.path}"`,
                },
              ],
            })
          )
        },
      },
    ],
  })

  writeFileSync(
    path.join(targetDir, "index.html"),
    `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Periplus UI Standalone Preview</title>
  <link rel="stylesheet" href="./preview.css" />
</head>
<body>
  <div id="root"></div>
  <script type="module" src="./preview.js"></script>
</body>
</html>
`
  )
  return targetDir
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const output = await buildUiPreview()
  console.log(`Built standalone UI preview at ${output}`)
}
