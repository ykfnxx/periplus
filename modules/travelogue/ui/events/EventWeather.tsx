import { useI18n } from "@/lib/i18n/react"
import type { MessageKey } from "@/lib/i18n/messages/zh-CN"
import ContextInfo from "../workbench/ContextInfo"

import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
  Thermometer,
  type LucideIcon,
} from "lucide-react"
import type { EventWeather as Weather } from "@/modules/domain/contracts"

// WMO interpretation: https://open-meteo.com/en/docs/historical-weather-api
const conditions: Record<number, [MessageKey, LucideIcon]> = {
  0: ["clearSky", Sun],
  1: ["mainlyClear", CloudSun],
  2: ["partlyCloudy", Cloud],
  3: ["overcast", Cloud],
  45: ["fog", CloudFog],
  48: ["freezingFog", CloudFog],
  51: ["lightDrizzle", CloudDrizzle],
  53: ["drizzle", CloudDrizzle],
  55: ["heavyDrizzle", CloudDrizzle],
  56: ["lightFreezingDrizzle", CloudDrizzle],
  57: ["heavyFreezingDrizzle", CloudDrizzle],
  61: ["lightRain", CloudRain],
  63: ["rain", CloudRain],
  65: ["heavyRain", CloudRain],
  66: ["lightFreezingRain", CloudRain],
  67: ["heavyFreezingRain", CloudRain],
  71: ["lightSnow", CloudSnow],
  73: ["snow", CloudSnow],
  75: ["heavySnow", CloudSnow],
  77: ["snowGrains", Snowflake],
  80: ["lightShowers", CloudRain],
  81: ["showers", CloudRain],
  82: ["heavyShowers", CloudRain],
  85: ["lightSnowShowers", CloudSnow],
  86: ["heavySnowShowers", CloudSnow],
  95: ["thunderstorm", CloudLightning],
  96: ["thunderstormWithHail", CloudLightning],
  97: ["severeThunderstorm", CloudLightning],
  99: ["severeThunderstormWithHail", CloudLightning],
}

function WeatherValue({ weather }: { weather?: Weather | null }) {
  const { t } = useI18n()

  if (!weather) return null
  if (weather.precision === "DAILY")
    return (
      <span className="journal-weather" data-weather-precision="DAILY">
        {t("daily")}
        {Math.round(weather.temperatureMinC)}–
        {Math.round(weather.temperatureMaxC)}°C
      </span>
    )
  const condition = conditions[weather.weatherCode]
  const Icon = condition?.[1] || Thermometer
  return (
    <span className="journal-weather" data-weather-precision="HOURLY">
      <Icon size={16} aria-hidden="true" />
      <span>
        {condition && `${t(condition[0])} · `}
        <span className="whitespace-nowrap">
          {t("approximate")}
          {Math.round(weather.temperatureC)}°C
        </span>
      </span>
    </span>
  )
}

export default function EventWeather({
  weather,
}: {
  weather?: Weather | null
}) {
  const { t } = useI18n()

  if (!weather) return null
  return (
    <ContextInfo
      label={t("weatherSourceAndLicence")}
      className="cards-weather-trigger"
      content={
        <>
          <div className="cards-info-title">{t("weatherData")}</div>
          <WeatherAttribution weather={weather} />
        </>
      }
    >
      <WeatherValue weather={weather} />
    </ContextInfo>
  )
}

export function WeatherAttribution({ weather }: { weather?: Weather | null }) {
  const { t, locale } = useI18n()

  return weather ? (
    <span className="journal-weather-source">
      {t("weatherBy")}
      {locale === "en" && " "}
      <a
        href="https://open-meteo.com/"
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
      >
        Open-Meteo
      </a>
      {" · "}
      <a
        href="https://open-meteo.com/en/licence"
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => event.stopPropagation()}
      >
        CC BY 4.0
      </a>
    </span>
  ) : null
}
