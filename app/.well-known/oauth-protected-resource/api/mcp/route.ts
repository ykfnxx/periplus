import {
  agentIssuer,
  agentResource,
  oauthScopes,
} from "@/modules/agent/server/oauth"
export function GET() {
  return Response.json(
    {
      resource: agentResource,
      authorization_servers: [agentIssuer],
      scopes_supported: oauthScopes,
      bearer_methods_supported: ["header"],
    },
    {
      headers: { "Access-Control-Allow-Origin": "*" },
    }
  )
}
