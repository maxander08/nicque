import * as React from "react"

const TRIGGER = "button:not([disabled]), [role=button]"

/** Hands the focus of a failed validation to the trigger after the input. */
function focusTrigger(event: React.FocusEvent<HTMLInputElement>) {
  let next = event.currentTarget.nextElementSibling
  while (next) {
    const trigger = next.matches(TRIGGER) ? next : next.querySelector(TRIGGER)
    if (trigger instanceof HTMLElement) {
      trigger.focus()
      return
    }
    next = next.nextElementSibling
  }
}

export interface FormValueProps {
  name?: string
  /** An array submits one entry per value. */
  value: string | readonly string[]
  required?: boolean
  disabled?: boolean
  /** Id of the owning form, when the field sits outside of it. */
  form?: string
}

/**
 * Submits the value of a custom picker with its form. Render it right before
 * the trigger. Browsers never validate `type="hidden"`, so an empty `required`
 * field adds an invisible text input that blocks the submit.
 */
export function FormValue({ name, value, required, disabled, form }: FormValueProps) {
  const values = typeof value === "string" ? [value] : value
  const empty = values.every((item) => item === "")

  return (
    <>
      {name
        ? values.map((item, index) => (
            <input
              key={`${index}-${item}`}
              type="hidden"
              name={name}
              value={item}
              disabled={disabled}
              form={form}
            />
          ))
        : null}
      {required && empty && !disabled ? (
        <input
          aria-hidden="true"
          tabIndex={-1}
          required
          value=""
          onChange={() => {}}
          onFocus={focusTrigger}
          form={form}
          className="pointer-events-none absolute size-px opacity-0"
        />
      ) : null}
    </>
  )
}
