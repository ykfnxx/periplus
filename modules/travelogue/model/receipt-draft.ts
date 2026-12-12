import { zh } from "@/lib/i18n/messages/zh-CN"
import type { ReceiptFields } from "@/modules/domain/contracts/receipts"
import { receiptCardTotal, receiptTotal } from "@/modules/domain/formatting"

export { receiptCardTotal, receiptTotal }

const RECEIPT_AMOUNT_RE = /^\d{1,12}(?:\.\d{1,4})?$/
const RECEIPT_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const RECEIPT_CURRENCY_RE = /^[A-Z]{3}$/

function isValidCalendarDate(value: string) {
  if (!RECEIPT_DATE_RE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  )
}

// Form amounts remain strings while typing; conversion happens on confirmation.
export type ReceiptFormValues = {
  merchant: string
  date: string
  currency: string
  total: string
  items: { name: string; quantity: string; amount: string }[]
}

export function receiptFormValues(fields: ReceiptFields): ReceiptFormValues {
  return {
    merchant: fields.merchant || "",
    date: fields.date || "",
    currency: fields.currency || "",
    total: fields.total || "",
    items: fields.items.map((item) => ({
      name: item.name,
      quantity: item.quantity || "",
      amount: item.amount || "",
    })),
  }
}

export function confirmedReceiptFields(
  value: ReceiptFormValues
): ReceiptFields {
  const merchant = value.merchant.trim() || null
  const date = value.date || null
  const total = value.total.trim() || null
  const currency = value.currency.trim().toUpperCase() || null
  const items = value.items.map((item) => ({
    name: item.name.trim(),
    quantity: item.quantity.trim() || null,
    amount: item.amount.trim() || null,
  }))

  if (merchant !== null && merchant.length > 300)
    throw new Error(zh.checkTheMerchantAndDate)
  if (date !== null && !isValidCalendarDate(date))
    throw new Error(zh.checkTheMerchantAndDate)
  if (total !== null && !RECEIPT_AMOUNT_RE.test(total))
    throw new Error(zh.checkAmounts)
  if (currency !== null && !RECEIPT_CURRENCY_RE.test(currency))
    throw new Error(zh.useAThreeLetterCurrencyCode)
  if (
    items.length > 200 ||
    items.some(
      (item) =>
        item.name.length < 1 ||
        item.name.length > 500 ||
        (item.quantity !== null && item.quantity.length > 100) ||
        (item.amount !== null && !RECEIPT_AMOUNT_RE.test(item.amount))
    )
  )
    throw new Error(zh.checkAmounts)

  return { merchant, date, total, currency, items }
}

export type ReceiptReview = { assetId: string; values: ReceiptFormValues }
export const emptyReceiptValues: ReceiptFormValues = {
  merchant: "",
  date: "",
  currency: "",
  total: "",
  items: [],
}
