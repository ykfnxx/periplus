import { zh, type MessageKey } from "./messages/zh-CN"

const errors: Record<string, MessageKey> = {
  INVALID_EMAIL_OR_PASSWORD: "invalidCredentials",
  INVALID_PASSWORD: "invalidCredentials",
  INVALID_EMAIL: "invalidEmail",
  PASSWORD_TOO_SHORT: "passwordTooShort",
  PASSWORD_TOO_LONG: "passwordTooLong",
  USER_ALREADY_EXISTS: "emailExists",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "emailExists",
  BANNED_USER: "accountDisabled",
  OCR_UNAVAILABLE: "ocrUnavailable",
  OCR_FAILED: "ocrFailed",
  STORAGE_UNAVAILABLE: "storageUnavailable",
  INVALID_MULTIPART: "invalidMultipart",
}
export function errorMessage(code?: string) {
  if (code && Object.hasOwn(errors, code)) return zh[errors[code]]
}
