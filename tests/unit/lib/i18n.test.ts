import { expect, it } from "vitest"
import { en } from "@/lib/i18n/messages/en"
import { zh, type MessageKey } from "@/lib/i18n/messages/zh-CN"
import { translations } from "@/lib/i18n/translate"
import { preferredLocale } from "@/lib/i18n/locale"
import {
  dateLabel,
  formatTransitDuration,
  formatTransitDistance,
} from "@/modules/domain/formatting"
import { sharedTime, sharedTransit } from "@/modules/domain/shared-formatting"

it("keeps both dictionaries complete with matching interpolation slots", () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  const slots = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? []
  for (const key of Object.keys(zh) as MessageKey[]) {
    expect(en[key].trim(), key).not.toBe("")
    expect(zh[key].trim(), key).not.toBe("")
    expect(slots(en[key]), key).toEqual(slots(zh[key]))
  }
  expect(translations.en.t("fromTo", "{1}", "B")).toBe("{1} to B")
})
it("ignores unsupported and excluded languages and honors stable weights", () => {
  expect(preferredLocale("en", "zh")).toBe("en")
  expect(preferredLocale(undefined, "fr,en-GB;q=0,zh-TW;q=0.3")).toBe("zh-CN")
  expect(preferredLocale(undefined, "en-US;q=0.8,zh;q=0.8")).toBe("en")
  expect(preferredLocale("bad", "ja,fr")).toBe("zh-CN")
})
it("formats calendar dates and journey facts for the reader, including old snapshots", () => {
  expect(dateLabel("2026-04-12", "en")).toBe("Apr 12")
  expect(formatTransitDuration(8100, "en")).toBe("2h 15m")
  expect(formatTransitDistance(12001, "en")).toBe("12 km")
  expect(formatTransitDistance(12400, "en")).toBe("12 km")
  expect(formatTransitDistance(12400, "zh-CN")).toBe("12 公里")
  expect(sharedTime("至 4月12日 08:00", "en")).toBe("Until Apr 12 08:00")
  const legacy = {
    mode: "火车",
    duration: "2 小时 15 分钟",
    distance: "19 公里",
    fromName: "甲",
    toName: "乙",
    arrival: "00:30 +1天",
    departure: "22:15",
    line: null,
    note: "保留",
  }
  expect(sharedTransit(legacy, "en")).toEqual({
    ...legacy,
    arrival: "00:30 +1d",
  })
  expect(sharedTransit({ ...legacy, durationSeconds: 0 }, "en").duration).toBe(
    "0m"
  )
  expect(
    sharedTransit(
      {
        ...legacy,
        transportMode: "CAR",
        durationSeconds: 1800,
        distanceMeters: 2200,
      },
      "en"
    )
  ).toMatchObject({ mode: "Drive", duration: "30m", distance: "2.2 km" })
})
