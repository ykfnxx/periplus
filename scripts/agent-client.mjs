import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    origin: { type: "string", default: "https://beta.periplus.cc" },
    journey: { type: "string" },
    name: { type: "string" },
    args: { type: "string", default: "{}" },
    "args-file": { type: "string" },
    file: { type: "string" },
    mime: { type: "string" },
    "upload-id": { type: "string" },
  },
})
const origin = new URL(values.origin).origin
const resource = `${origin}/api/mcp`
function required(name) {
  if (!values[name]) throw new Error(`--${name} is required`)
  return values[name]
}
async function json(response) {
  const body = await response.json()
  if (!response.ok)
    throw new Error(`HTTP ${response.status}: ${JSON.stringify(body)}`)
  return body
}
const token = process.env.PERIPLUS_AGENT_KEY
if (!token) throw new Error("Set PERIPLUS_AGENT_KEY before connecting")
const headers = { authorization: `Bearer ${token}` }
if (positionals[0] === "whoami") {
  console.log(
    JSON.stringify(
      await json(await fetch(`${origin}/api/agent/v1/whoami`, { headers })),
      null,
      2
    )
  )
} else if (positionals[0] === "call" || positionals[0] === "upload") {
  if (positionals[0] === "upload") {
    const file = required("file")
    const mime =
      values.mime ||
      {
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
        webp: "image/webp",
        gif: "image/gif",
      }[file.split(".").at(-1).toLowerCase()]
    if (!mime) throw new Error("Supply --mime for this file extension")
    const body = new FormData()
    body.set(
      "file",
      new File([await readFile(file)], file.split("/").at(-1), {
        type: mime,
      })
    )
    body.set("uploadId", required("upload-id"))
    console.log(
      JSON.stringify(
        await json(
          await fetch(
            `${origin}/api/agent/v1/journeys/${encodeURIComponent(required("journey"))}/photos`,
            {
              method: "POST",
              headers,
              body,
            }
          )
        ),
        null,
        2
      )
    )
  } else {
    const client = new Client({
      name: "periplus-headless-example",
      version: "1.0.0",
    })
    try {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(resource), {
          requestInit: { headers },
        })
      )
      const name = required("name")
      const result =
        name === "tools/list"
          ? await client.listTools()
          : await client.callTool({
              name,
              arguments: JSON.parse(
                values["args-file"]
                  ? await readFile(values["args-file"], "utf8")
                  : values.args
              ),
            })
      console.log(JSON.stringify(result, null, 2))
      if (result.isError) process.exitCode = 1
    } finally {
      await client.close()
    }
  }
} else {
  throw new Error("Use whoami, call or upload. See docs/agent-access.md.")
}
