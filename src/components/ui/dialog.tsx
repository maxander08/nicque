import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"
import { Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react"

import { DrawerPagesContext } from "@/hooks/use-drawer-page"
import { Button } from "@/components/ui/button"
import {
  LiquidGlassConfig,
  useLiquidGlassTranslation,
  type LiquidGlassLocale,
  LiquidGlassComponentConfig,
  type LiquidGlassTextProps,
  useLiquidGlassPortalProps,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

export interface DialogMessages {
  close: string
  maximize: string
  restore: string
}

const DIALOG_MESSAGES: Record<LiquidGlassLocale, DialogMessages> = {
  en: { close: "Close", maximize: "Maximize", restore: "Restore" },
  "zh-CN": { close: "关闭", maximize: "最大化", restore: "还原" },
  "zh-TW": { close: "關閉", maximize: "最大化", restore: "還原" },
  ja: { close: "閉じる", maximize: "最大化", restore: "元に戻す" },
  ko: { close: "닫기", maximize: "최대화", restore: "원래 크기로" },
  es: { close: "Cerrar", maximize: "Maximizar", restore: "Restaurar" },
  fr: { close: "Fermer", maximize: "Agrandir", restore: "Restaurer" },
  de: { close: "Schließen", maximize: "Maximieren", restore: "Wiederherstellen" },
  pt: { close: "Fechar", maximize: "Maximizar", restore: "Restaurar" },
  ru: { close: "Закрыть", maximize: "Развернуть", restore: "Восстановить" },
  it: { close: "Chiudi", maximize: "Ingrandisci", restore: "Ripristina" },
  ar: { close: "إغلاق", maximize: "تكبير", restore: "استعادة" },
}
import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
} from "@/components/ui/liquid-surface"

interface DialogContentContextValue {
  maximized: boolean
  controlCount: number
}

const DialogContentContext = React.createContext<DialogContentContextValue>({
  maximized: false,
  controlCount: 2,
})

function useDialogContentContext() {
  return React.useContext(DialogContentContext)
}

function Dialog({
  locale,
  messages,
  ...props
}: DialogPrimitive.Root.Props & LiquidGlassTextProps<DialogMessages>) {
  return (
    <LiquidGlassComponentConfig
      component="dialog"
      locale={locale}
      messages={messages}
    >
      <DialogPrimitive.Root data-slot="dialog" {...props} />
    </LiquidGlassComponentConfig>
  )
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  const portalProps = useLiquidGlassPortalProps()
  return (
    // Menus in here open on top, not in a drawer behind
    <DrawerPagesContext.Provider value={null}>
      <DialogPrimitive.Portal {...portalProps} data-slot="dialog-portal" {...props} />
    </DrawerPagesContext.Provider>
  )
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/[0.03] dark:bg-black/12",
        "transition-opacity duration-220 ease-out",
        "data-starting-style:opacity-0 data-ending-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

const dialogControlButtonClassName = cn(
  "inline-flex size-7 cursor-pointer items-center justify-center rounded-full outline-none",
  "bg-black/[0.06] text-foreground/70 transition-colors hover:bg-black/[0.11] hover:text-foreground active:bg-black/[0.16]",
  "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40",
  "dark:bg-white/[0.12] dark:text-white/75 dark:hover:bg-white/[0.18] dark:hover:text-white dark:active:bg-white/[0.24]"
)

export interface DialogContentProps extends DialogPrimitive.Popup.Props {
  /**
   * Whether to render the top-right circular Apple Liquid Glass close button.
   * @default true
   */
  showCloseButton?: boolean
  /**
   * Whether to render the maximize/restore button to the left of the close button.
   * @default true
   */
  showMaximizeButton?: boolean
  /**
   * Controlled maximized state (expands the dialog to fill the entire viewport).
   */
  maximized?: boolean
  /**
   * Initial maximized state when uncontrolled.
   * @default false
   */
  defaultMaximized?: boolean
  /**
   * Callback fired when the maximized state changes.
   */
  onMaximizedChange?: (maximized: boolean) => void
  /**
   * Apple 27 Liquid Glass surface. `false` renders the same surface opaque
   * (Tinted-end colors at 100% opacity, no refraction).
   * @default true
   */
  glass?: boolean
}

function isSlotElement(
  node: React.ReactNode,
  component: unknown
): node is React.ReactElement {
  return React.isValidElement(node) && node.type === component
}

function DialogContent(props: React.ComponentProps<typeof DialogContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <DialogContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function DialogContentImpl({
  className,
  children,
  showCloseButton = true,
  showMaximizeButton = true,
  maximized: controlledMaximized,
  defaultMaximized = false,
  onMaximizedChange,
  glass: glassProp,
  ...props
}: DialogContentProps) {
  const glass = useInheritedGlass(glassProp)
  const reduceMotion = useLiquidReducedMotion()
  const t = useLiquidGlassTranslation("dialog", DIALOG_MESSAGES)
  const closeLabel = t.close
  const maximizeLabel = t.maximize
  const restoreLabel = t.restore

  const isMaximizedControlled = controlledMaximized !== undefined
  const [uncontrolledMaximized, setUncontrolledMaximized] =
    React.useState(defaultMaximized)
  const isMaximized = isMaximizedControlled
    ? Boolean(controlledMaximized)
    : uncontrolledMaximized

  const toggleMaximized = React.useCallback(() => {
    const next = !isMaximized
    if (!isMaximizedControlled) {
      setUncontrolledMaximized(next)
    }
    onMaximizedChange?.(next)
  }, [isMaximized, isMaximizedControlled, onMaximizedChange])

  const controlCount =
    (showMaximizeButton ? 1 : 0) + (showCloseButton ? 1 : 0)

  const ctxValue = React.useMemo<DialogContentContextValue>(
    () => ({ maximized: isMaximized, controlCount }),
    [controlCount, isMaximized]
  )

  const headerNodes: React.ReactNode[] = []
  const bodyNodes: React.ReactNode[] = []
  const footerNodes: React.ReactNode[] = []

  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === "boolean") {
      return
    }
    if (isSlotElement(child, DialogHeader)) {
      headerNodes.push(child)
    } else if (isSlotElement(child, DialogFooter)) {
      footerNodes.push(child)
    } else {
      bodyNodes.push(child)
    }
  })

  const isSingleDialogBody =
    bodyNodes.length === 1 && isSlotElement(bodyNodes[0], DialogBody)

  const maximizeActionLabel = isMaximized ? restoreLabel : maximizeLabel

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        data-maximized={isMaximized ? "true" : "false"}
        className={cn(
          // Apple macOS 27 Centered Liquid Glass Dialog (r=26px, true optical bezel refraction)
          "fixed top-1/2 left-1/2 isolate z-50 flex w-full max-w-[calc(100%-2rem)] max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-hidden rounded-[26px] p-5 text-[13.5px] text-neutral-900 outline-none md:max-w-md",
          "shadow-[0_24px_60px_-12px_rgba(0,0,0,0.22),0_4px_16px_-4px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92),inset_0_-0.5px_0_rgba(255,255,255,0.35)]",
          "dark:text-white dark:shadow-[0_28px_68px_-12px_rgba(0,0,0,0.68),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-0.5px_0_rgba(255,255,255,0.06)]",
          "duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-ending-style:opacity-0",
          reduceMotion
            ? "transition-opacity"
            : "transition-[transform,opacity,width,height,max-width,max-height,border-radius] data-starting-style:scale-[0.94] data-ending-style:scale-[0.96]",
          "bg-transparent",
          className,
          isMaximized && [
            "top-1/2! left-1/2! -translate-x-1/2! -translate-y-1/2!",
            "h-dvh! max-h-dvh! w-full! max-w-none! rounded-none! shadow-none!",
            "pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]",
          ]
        )}
        data-glass={glass ? "true" : "false"}
        {...liquidOpaqueSurfaceProps(!glass)}
        {...props}
      >
        <DialogContentContext.Provider value={ctxValue}>
          <LiquidOpaqueSurface enabled={!glass}>
            <LiquidSurfaceBackdrop
              size="medium"
              radius={isMaximized ? 0 : 26}
              bezel={22}
            />
            <OverGlass opaque={!glass}>
              {headerNodes}
              {isSingleDialogBody ? (
                bodyNodes[0]
              ) : bodyNodes.length > 0 ? (
                <div
                  data-slot="dialog-body"
                  className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
                >
                  {bodyNodes}
                </div>
              ) : isMaximized ? (
                <div
                  data-slot="dialog-body"
                  aria-hidden="true"
                  className="min-h-0 flex-1"
                />
              ) : null}
              {footerNodes}
            </OverGlass>
            {controlCount > 0 && (
              <div
                data-slot="dialog-controls"
                className={cn(
                  "absolute top-4 end-4 z-10 flex items-center gap-1.5",
                  isMaximized &&
                    "top-[max(1rem,env(safe-area-inset-top))] end-[max(1rem,env(safe-area-inset-right))]"
                )}
              >
                {showMaximizeButton && (
                  <button
                    type="button"
                    data-slot="dialog-maximize"
                    aria-label={maximizeActionLabel}
                    aria-pressed={isMaximized}
                    title={maximizeActionLabel}
                    onClick={toggleMaximized}
                    className={dialogControlButtonClassName}
                  >
                    {isMaximized ? (
                      <Minimize2Icon className="size-3.5 stroke-[2.2]" />
                    ) : (
                      <Maximize2Icon className="size-3.5 stroke-[2.2]" />
                    )}
                    <span className="sr-only">{maximizeActionLabel}</span>
                  </button>
                )}
                {showCloseButton && (
                  <DialogPrimitive.Close
                    data-slot="dialog-close"
                    aria-label={closeLabel}
                    title={closeLabel}
                    className={dialogControlButtonClassName}
                  >
                    <XIcon className="size-3.5 stroke-[2.2]" />
                    <span className="sr-only">{closeLabel}</span>
                  </DialogPrimitive.Close>
                )}
              </div>
            )}
          </LiquidOpaqueSurface>
        </DialogContentContext.Provider>
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const { controlCount } = useDialogContentContext()
  const rightPaddingClass =
    controlCount >= 2 ? "pe-16" : controlCount === 1 ? "pe-8" : undefined

  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "flex shrink-0 flex-col gap-1.5 text-start",
        rightPaddingClass,
        className
      )}
      {...props}
    />
  )
}

function DialogBody({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        "min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
        className
      )}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  const t = useLiquidGlassTranslation("dialog", DIALOG_MESSAGES)
  const closeLabel = t.close

  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex shrink-0 flex-row flex-wrap items-center justify-end gap-2 pt-1",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="secondary" />}>
          {closeLabel}
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "m-0 font-heading text-[16px] leading-snug font-semibold tracking-[-0.01em] text-foreground",
        className
      )}
      {...props}
    />
  )
}
DialogTitle.displayName = "DialogTitle"

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-[13px] leading-relaxed text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
