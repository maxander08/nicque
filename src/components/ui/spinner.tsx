import * as React from "react"
import { cn } from "cn"

import {
  useLiquidGlassTranslation,
  type LiquidGlassLocale,
  type LiquidGlassTextProps,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

export interface SpinnerMessages {
  loading: string
}

const SPINNER_MESSAGES: Record<LiquidGlassLocale, SpinnerMessages> = {
  en: { loading: "Loading" },
  "zh-CN": { loading: "加载中" },
  "zh-TW": { loading: "載入中" },
  ja: { loading: "読み込み中" },
  ko: { loading: "로딩 중" },
  es: { loading: "Cargando" },
  fr: { loading: "Chargement" },
  de: { loading: "Wird geladen" },
  pt: { loading: "Carregando" },
  ru: { loading: "Загрузка" },
  it: { loading: "Caricamento" },
  ar: { loading: "جارٍ التحميل" },
}

const SPOKES = 8

/** Stepped rotation, hoisted and de-duplicated by React 19. */
const SPINNER_KEYFRAMES = `@keyframes liquid-spinner-step{to{rotate:360deg}}`

/**
 * Apple 27 indeterminate activity indicator (`Progress Indicators /
 * Indeterminate Spinner`): eight rounded spokes fading around the circle,
 * advancing one spoke per tick like the system spinner. iOS 27 `Regular` 20px
 * on mobile -> macOS 27 16px on desktop; size it with `size-*` utilities.
 * Inherits `currentColor`.
 */
function Spinner({
  className,
  "aria-label": ariaLabel,
  locale,
  messages,
  ...props
}: React.ComponentProps<"svg"> & LiquidGlassTextProps<SpinnerMessages>) {
  const reduceMotion = useLiquidReducedMotion()
  const t = useLiquidGlassTranslation("spinner", SPINNER_MESSAGES, {
    locale,
    messages,
  })
  return (
    <>
      <style href="liquid-glass-spinner" precedence="default">
        {SPINNER_KEYFRAMES}
      </style>
      <svg
        data-slot="spinner"
        role="status"
        aria-label={ariaLabel ?? t.loading}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.6}
        strokeLinecap="round"
        className={cn(
          "size-5 shrink-0 text-foreground/70 md:size-4",
          "animate-[liquid-spinner-step_0.8s_steps(8)_infinite] motion-reduce:animate-[liquid-spinner-step_1.6s_steps(8)_infinite]",
          reduceMotion && "animate-[liquid-spinner-step_1.6s_steps(8)_infinite]",
          className
        )}
        {...props}
      >
        {Array.from({ length: SPOKES }, (_, i) => (
          <line
            key={i}
            x1="12"
            y1="3.2"
            x2="12"
            y2="7.4"
            // Leading spoke is opaque; trailing spokes fade out
            opacity={1 - (i * 0.85) / SPOKES}
            transform={`rotate(${-i * (360 / SPOKES)} 12 12)`}
          />
        ))}
      </svg>
    </>
  )
}

export { Spinner }
