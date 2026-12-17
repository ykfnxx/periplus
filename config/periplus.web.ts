import { periplusPublicConfig } from "./periplus"

function envString(name: string) {
  return process.env[name]?.trim() || ""
}

export const periplusWebConfig = {
  app: {
    get baseUrl() {
      return (
        envString("PERIPLUS_APP_URL") ||
        envString("BETTER_AUTH_URL") ||
        periplusPublicConfig.app.baseUrl
      )
    },
  },
  coreApi: {
    get baseUrl() {
      return envString("PERIPLUS_CORE_API_URL") || periplusWebConfig.app.baseUrl
    },
  },
} as const
