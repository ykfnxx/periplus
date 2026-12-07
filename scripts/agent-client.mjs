import { readFile, writeFile } from "node:fs/promises"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { parseArgs } from "node:util"
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client"

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    origin: { type: "string", default: "https://beta.periplus.cc" },
    "client-id": { type: "string" },
    "redirect-uri": {
      type: "string",
      default: "http://localhost:49871/callback",
    },
    cookies: { type: "string" },
    tokens: { type: "string" },
    creation: { type: "boolean", default: false },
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
async function saveTokens(tokens) {
  await writeFile(required("tokens"), JSON.stringify(tokens, null, 2) + "\n", {
    mode: 0o600,
  })
}
async function tokenRequest(clientId, fields) {
  return json(
    await fetch(`${origin}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, resource, ...fields }),
    })
  )
}

if (positionals[0] === "authorize") {
  // A Netscape cookie jar from the user's explicit sign-in; never sent to MCP.
  const jar = await readFile(required("cookies"), "utf8")
  const cookie = jar
    .split("\n")
    .filter(
      (line) => line && (!line.startsWith("#") || line.startsWith("#HttpOnly_"))
    )
    .map((line) => line.replace(/^#HttpOnly_/, "").split("\t"))
    .filter(
      ([domain, , path, secure, expiry]) =>
        new URL(origin).hostname === domain.replace(/^\./, "") &&
        "/api/agent/authorize".startsWith(path) &&
        (secure !== "TRUE" || origin.startsWith("https:")) &&
        (expiry === "0" || Number(expiry) * 1000 > Date.now())
    )
    .map((fields) => `${fields[5]}=${fields[6]}`)
    .join("; ")
  if (!cookie)
    throw new Error("The cookie jar has no active session for this origin")
  const clientId = required("client-id")
  const scopes = values.creation
    ? ["journey:create", "offline_access"]
    : ["journey:read", "journey:write", "photos:upload", "offline_access"]
  if (!values.creation) required("journey")
  const verifier = randomBytes(32).toString("base64url")
  const state = randomUUID()
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: values["redirect-uri"],
    resource,
    scope: scopes.join(" "),
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  })
  const started = await fetch(`${origin}/api/auth/oauth2/authorize?${query}`, {
    headers: { cookie, accept: "text/html" },
    redirect: "manual",
  })
  // The Next.js auth adapter returns a JSON redirect; the provider also supports HTTP 302.
  const location =
    started.status === 302
      ? started.headers.get("location")
      : (await json(started)).url
  if (typeof location !== "string")
    throw new Error("Authorization did not return a consent URL")
  const consent = new URL(location, origin)
  if (consent.origin !== origin || consent.pathname !== "/agent/authorize")
    throw new Error("Sign in before granting Agent access")
  const names = new Set([
    "sig",
    "ba_param",
    ...consent.searchParams.getAll("ba_param"),
  ])
  const oauthQuery = new URLSearchParams(
    [...consent.searchParams].filter(([key]) => names.has(key))
  ).toString()
  const result = await json(
    await fetch(
      `${origin}/api/agent/${values.creation ? "authorize-creation" : "authorize"}`,
      {
        method: "POST",
        headers: { cookie, origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          oauthQuery,
          accept: true,
          ...(values.creation
            ? {}
            : {
                journeyId: values.journey,
                scopes: scopes.filter((scope) => scope !== "offline_access"),
              }),
        }),
      }
    )
  )
  const callback = new URL(result.url)
  if (callback.searchParams.get("state") !== state)
    throw new Error("OAuth state does not match")
  const issued = await tokenRequest(clientId, {
    grant_type: "authorization_code",
    code: callback.searchParams.get("code"),
    code_verifier: verifier,
    redirect_uri: values["redirect-uri"],
  })
  await saveTokens({
    ...issued,
    clientId,
    resource,
    expiresAt: Date.now() + issued.expires_in * 1000,
  })
  console.log(
    values.creation
      ? "Creation permission granted. No Journey was created."
      : `Access granted for Journey ${values.journey}.`
  )
} else if (positionals[0] === "call" || positionals[0] === "upload") {
  let tokens = JSON.parse(await readFile(required("tokens"), "utf8"))
  if (tokens.resource !== resource)
    throw new Error("Token resource does not match --origin")
  if (Date.now() >= tokens.expiresAt) {
    const issued = await tokenRequest(tokens.clientId, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    })
    tokens = {
      ...tokens,
      ...issued,
      expiresAt: Date.now() + issued.expires_in * 1000,
    }
    await saveTokens(tokens)
  }
  if (positionals[0] === "upload") {
    const file = required("file")
    const body = new FormData()
    body.set(
      "file",
      new File([await readFile(file)], file.split("/").at(-1), {
        type: required("mime"),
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
              headers: { authorization: `Bearer ${tokens.access_token}` },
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
          authProvider: { token: async () => tokens.access_token },
        })
      )
      const name = required("name")
      const result =
        name === "tools/list"
          ? await client.listTools()
          : await client.callTool({ name, arguments: JSON.parse(values["args-file"] ? await readFile(values["args-file"], "utf8") : values.args) })
      console.log(JSON.stringify(result, null, 2))
      if (result.isError) process.exitCode = 1
    } finally {
      await client.close()
    }
  }
} else {
  throw new Error("Use authorize, call or upload. See docs/agent-access.md.")
}
