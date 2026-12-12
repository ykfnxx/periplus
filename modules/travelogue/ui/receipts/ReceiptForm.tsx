"use client"
import { useI18n } from "@/lib/i18n/react"

import { ChevronDown, Plus, X } from "lucide-react"
import { Button } from "@/components/kumo/components/button/button"
import { Input } from "@/components/kumo/components/input/input"
import { Collapsible } from "@/components/kumo/components/collapsible/collapsible"

import type { ReceiptFormValues } from "../../model/receipt-draft"
export type { ReceiptFormValues } from "../../model/receipt-draft"

export default function ReceiptForm({
  value,
  onChange,
  disabled,
}: {
  value: ReceiptFormValues
  onChange: (value: ReceiptFormValues) => void
  disabled: boolean
}) {
  const { t } = useI18n()

  function updateItem(
    index: number,
    patch: Partial<ReceiptFormValues["items"][number]>
  ) {
    onChange({
      ...value,
      items: value.items.map((item, i) =>
        i === index ? { ...item, ...patch } : item
      ),
    })
  }
  return (
    <div className="space-y-5">
      <Input
        label={t("merchant")}
        value={value.merchant}
        maxLength={300}
        disabled={disabled}
        onChange={(event) =>
          onChange({ ...value, merchant: event.target.value })
        }
      />
      <Input
        label={t("date")}
        type="date"
        value={value.date}
        disabled={disabled}
        onChange={(event) => onChange({ ...value, date: event.target.value })}
      />
      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-3">
        <Input
          label={t("totalReceiptform")}
          inputMode="decimal"
          value={value.total}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...value, total: event.target.value })
          }
        />
        <Input
          label={t("currency")}
          value={value.currency}
          maxLength={3}
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...value, currency: event.target.value.toUpperCase() })
          }
        />
      </div>
      <Collapsible.Root>
        <Collapsible.Trigger
          render={
            <Button variant="ghost" className="w-full justify-between! px-0!" />
          }
        >
          {t("items")}{" "}
          <ChevronDown
            size={16}
            className="transition-transform [[data-panel-open]_&]:rotate-180"
          />
        </Collapsible.Trigger>
        <Collapsible.Panel className="space-y-4 pt-3">
          {value.items.map((item, index) => (
            <fieldset
              key={index}
              className="space-y-2 rounded-xl bg-journal-soft p-3"
            >
              <legend className="sr-only">
                {t("item")} {index + 1}
              </legend>
              <div className="flex items-center gap-2">
                <Input
                  aria-label={t("itemName", index + 1)}
                  className="min-w-0 flex-1"
                  placeholder={t("item")}
                  value={item.name}
                  maxLength={500}
                  disabled={disabled}
                  onChange={(event) =>
                    updateItem(index, { name: event.target.value })
                  }
                />
                <Button
                  variant="ghost"
                  shape="square"
                  aria-label={t("removeItem", index + 1)}
                  disabled={disabled}
                  onClick={() =>
                    onChange({
                      ...value,
                      items: value.items.filter((_, i) => i !== index),
                    })
                  }
                >
                  <X size={15} />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  aria-label={t("itemQuantity", index + 1)}
                  placeholder={t("qty")}
                  inputMode="decimal"
                  value={item.quantity}
                  disabled={disabled}
                  onChange={(event) =>
                    updateItem(index, { quantity: event.target.value })
                  }
                />
                <Input
                  aria-label={t("itemAmount", index + 1)}
                  placeholder={t("amount")}
                  inputMode="decimal"
                  value={item.amount}
                  disabled={disabled}
                  onChange={(event) =>
                    updateItem(index, { amount: event.target.value })
                  }
                />
              </div>
            </fieldset>
          ))}
          <Button
            variant="ghost"
            disabled={disabled}
            onClick={() =>
              onChange({
                ...value,
                items: [...value.items, { name: "", quantity: "", amount: "" }],
              })
            }
          >
            <Plus size={16} />
            {t("addItem")}
          </Button>
        </Collapsible.Panel>
      </Collapsible.Root>
    </div>
  )
}
