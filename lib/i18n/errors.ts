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
  INVITE_CODE_REQUIRED: "inviteRequired",
  INVITE_CODE_INVALID: "inviteInvalid",
  INVITE_CODE_EXPIRED: "inviteExpired",
  INVITE_CODE_USED: "inviteUsed",
  JOURNEY_INVITATION_INVALID: "invitationInvalid",
  AGENT_KEY_LIMIT_REACHED: "keyLimit",
  AGENT_KEY_NOT_FOUND: "keyInactive",
  PLANNING_CONFLICT: "planningConflict",
  SHARE_VERSION_CONFLICT: "shareVersionConflict",
  SHARE_JOURNEY_CHANGED: "shareJourneyChanged",
  SHARE_NO_ENTRIES: "shareNoEntries",
  SHARE_FILE_MISSING: "shareFileMissing",
  SHARE_PHOTO_UNAVAILABLE: "sharePhotoUnavailable",
  SHARE_REQUEST_REUSED: "shareRequestReused",
  OCR_UNAVAILABLE: "ocrUnavailable",
  OCR_FAILED: "ocrFailed",
  STORAGE_UNAVAILABLE: "storageUnavailable",
  INVALID_MULTIPART: "invalidMultipart",
}
export function errorMessage(code?: string) {
  if (code && Object.hasOwn(errors, code)) return zh[errors[code]]
}
