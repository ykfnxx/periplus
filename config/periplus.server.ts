import { periplusPublicConfig } from "./periplus"

function envString(name: string, fallback = "") {
  return process.env[name] || fallback
}

function envNumber(name: string, fallback: number) {
  const value = envString(name)
  if (!value) return fallback

  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const periplusServerConfig = {
  development: {
    get bypassLogin() {
      // A public client flag must never grant an identity. Production ignores
      // this switch even if a development env file was accidentally reused.
      return (
        process.env.NODE_ENV === "development" &&
        envString("PERIPLUS_DEVELOPER_MODE") === "true"
      )
    },
  },
  app: {
    get baseUrl() {
      return envString("BETTER_AUTH_URL", periplusPublicConfig.app.baseUrl)
    },
  },
  auth: {
    get secret() {
      if (
        process.env.NODE_ENV === "production" &&
        !envString("BETTER_AUTH_SECRET")
      )
        throw new Error("BETTER_AUTH_SECRET is required in production")
      return envString(
        "BETTER_AUTH_SECRET",
        "periplus-dev-secret-change-before-production-000000"
      )
    },
  },
  database: {
    get directUrl() {
      return process.env.DATABASE_URL_UNPOOLED || undefined
    },
    get url() {
      const url = envString("DATABASE_URL")
      if (!/^postgres(?:ql)?:\/\//.test(url)) {
        throw new Error("DATABASE_URL must be a PostgreSQL connection URL")
      }
      return url
    },
  },
  travelTools: {
    get photon() {
      return envString("PERIPLUS_PHOTON_URL", "http://127.0.0.1:24232")
    },
    get nominatim() {
      return envString("PERIPLUS_NOMINATIM_URL")
    },
    get valhalla() {
      return envString("PERIPLUS_VALHALLA_URL", "http://127.0.0.1:24802")
    },
    get motis() {
      return envString("PERIPLUS_MOTIS_RAIL_URL", "https://api.transitous.org")
    },
    get flights() {
      return envString("PERIPLUS_FLIGHT_SIDECAR_URL", "http://127.0.0.1:24803")
    },
  },
  evalJudge: {
    get provider() {
      return envString("PERIPLUS_EVAL_JUDGE_PROVIDER")
    },
    get model() {
      return envString("PERIPLUS_EVAL_JUDGE_MODEL")
    },
    get apiKey() {
      return envString("PERIPLUS_EVAL_JUDGE_API_KEY")
    },
    get baseUrl() {
      return envString("PERIPLUS_EVAL_JUDGE_BASE_URL")
    },
  },
  agent: {
    get keyHmacSecret() {
      const secret = envString("PERIPLUS_AGENT_KEY_HMAC_SECRET")
      if (secret && secret.length < 32)
        throw new Error(
          "PERIPLUS_AGENT_KEY_HMAC_SECRET must have at least 32 characters"
        )
      return secret
    },
    get provider() {
      return envString("PERIPLUS_AGENT_PROVIDER", "deepseek")
    },
    get model() {
      return envString("PERIPLUS_AGENT_MODEL", "deepseek-flash")
    },
    get apiKey() {
      return envString("PERIPLUS_AGENT_API_KEY")
    },
    get baseUrl() {
      return envString("PERIPLUS_AGENT_BASE_URL", "https://api.deepseek.com")
    },
    get maxSteps() {
      return envNumber("PERIPLUS_AGENT_MAX_STEPS", 12)
    },
    get timeoutMs() {
      return envNumber("PERIPLUS_AGENT_TIMEOUT_MS", 120000)
    },
  },
  weather: {
    get archiveUrl() {
      return envString(
        "PERIPLUS_WEATHER_ARCHIVE_URL",
        "https://archive-api.open-meteo.com/v1/archive"
      )
    },
    get apiKey() {
      return envString("PERIPLUS_WEATHER_API_KEY")
    },
    get timeoutMs() {
      return envNumber("PERIPLUS_WEATHER_TIMEOUT_MS", 10000)
    },
  },
  ocr: {
    get url() {
      return envString("PERIPLUS_OCR_URL", "http://127.0.0.1:8106/ocr")
    },
    get timeoutMs() {
      return envNumber("PERIPLUS_OCR_TIMEOUT_MS", 60000)
    },
  },
  storage: {
    get directPhotoReads() {
      return envString("PERIPLUS_STORAGE_DIRECT_PHOTO_READS") === "true"
    },
    get scheme() {
      const scheme = envString("PERIPLUS_STORAGE_SCHEME", "s3")
      if (scheme !== "s3" && scheme !== "fs" && scheme !== "memory") {
        throw new Error("Unsupported PERIPLUS_STORAGE_SCHEME")
      }
      return scheme
    },
    get root() {
      return envString("PERIPLUS_STORAGE_ROOT", "./uploads")
    },
    get bucket() {
      return envString("PERIPLUS_STORAGE_BUCKET")
    },
    get region() {
      return envString("PERIPLUS_STORAGE_REGION", "us-east-1")
    },
    get endpoint() {
      return envString("PERIPLUS_STORAGE_ENDPOINT")
    },
    get accessKeyId() {
      return envString("PERIPLUS_STORAGE_ACCESS_KEY_ID")
    },
    get secretAccessKey() {
      return envString("PERIPLUS_STORAGE_SECRET_ACCESS_KEY")
    },
  },
} as const
