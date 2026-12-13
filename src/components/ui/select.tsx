"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  ChevronUpIcon,
} from "lucide-react"
import { motion } from "motion/react"

import { useDrawerPage, type DrawerPageHandle } from "@/hooks/use-drawer-page"
import { useIsMobile } from "@/hooks/use-mobile"
import { LIQUID_PRESS_SCALE, LIQUID_SPRINGS } from "@/lib/liquid-motion"
import {
  LiquidGlassConfig,
  useLiquidGlassTranslation,
  type LiquidGlassLocale,
  LiquidGlassComponentConfig,
  type LiquidGlassTextProps,
  useLiquidReducedMotion,
  useLiquidGlassPortalProps,
} from "@/components/ui/liquid-glass-provider"

export interface SelectMessages {
  title: string
}

const SELECT_MESSAGES: Record<LiquidGlassLocale, SelectMessages> = {
  en: { title: "Select" },
  "zh-CN": { title: "请选择" },
  "zh-TW": { title: "請選擇" },
  ja: { title: "選択してください" },
  ko: { title: "선택하세요" },
  es: { title: "Seleccionar" },
  fr: { title: "Sélectionner" },
  de: { title: "Auswählen" },
  pt: { title: "Selecionar" },
  ru: { title: "Выбрать" },
  it: { title: "Seleziona" },
  ar: { title: "اختر" },
}
import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
  useOverGlass,
} from "@/components/ui/liquid-surface"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerPage,
  DrawerPageChevron,
  DrawerPageTrigger,
  DrawerTitle,
  DrawerTrigger,
  scrollToSelected,
} from "@/components/ui/drawer"
import { FormValue } from "@/components/ui/form-value"

const MotionSelectTriggerPrimitive = motion.create(SelectPrimitive.Trigger)
const MotionDrawerTrigger = motion.create(DrawerTrigger)
const MotionDrawerPageTrigger = motion.create(DrawerPageTrigger)

interface SelectContextValue {
  isMobile: boolean
  /** Set when the list is a page of the bottom drawer the field sits in. */
  page: DrawerPageHandle | null
  value: string | null
  selectValue: (next: string) => void
  open: boolean
  setOpen: (next: boolean) => void
  disabled: boolean
  labels: Map<string, React.ReactNode>
}

const SelectContext = React.createContext<SelectContextValue | null>(null)

function useSelectContext() {
  const ctx = React.useContext(SelectContext)
  if (!ctx) {
    throw new Error("Select components must be used within <Select>.")
  }
  return ctx
}

/**
 * Synchronously collects `<SelectItem value="...">{children}</SelectItem>` labels
 * from the JSX tree so both Desktop `SelectPrimitive.Root` (`items`) and Mobile
 * `Drawer` display the human-readable label immediately before opening.
 */
function collectSelectLabels(
  node: React.ReactNode,
  map: Map<string, React.ReactNode>
) {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return
    const props = child.props as {
      value?: unknown
      children?: React.ReactNode
    }
    const displayName =
      (child.type as { displayName?: string } | null)?.displayName ?? ""
    if (
      displayName === "SelectItem" &&
      props.value !== undefined &&
      props.value !== null
    ) {
      map.set(String(props.value), props.children)
      return
    }
    if (props.children) {
      collectSelectLabels(props.children, map)
    }
  })
}

export interface SelectProps {
  children?: React.ReactNode
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
  name?: string
  required?: boolean
  readOnly?: boolean
  items?: Record<string, React.ReactNode>
}

function Select({
  locale,
  messages,
  ...props
}: React.ComponentProps<typeof SelectRoot> & LiquidGlassTextProps<SelectMessages>) {
  return (
    <LiquidGlassComponentConfig
      component="select"
      locale={locale}
      messages={messages}
    >
      <SelectRoot {...props} />
    </LiquidGlassComponentConfig>
  )
}

function SelectRoot({
  children,
  value: controlledValue,
  defaultValue = null,
  onValueChange,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  name,
  required,
  readOnly,
  items,
}: SelectProps) {
  const isMobile = useIsMobile()

  const isValueControlled = controlledValue !== undefined
  const [uncontrolledValue, setUncontrolledValue] = React.useState<
    string | null
  >(defaultValue)
  const currentValue = isValueControlled
    ? (controlledValue ?? null)
    : uncontrolledValue

  const isOpenControlled = controlledOpen !== undefined
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const currentOpen = isOpenControlled ? Boolean(controlledOpen) : uncontrolledOpen

  const labels = React.useMemo(() => {
    const map = new Map<string, React.ReactNode>()
    if (items) {
      for (const [k, v] of Object.entries(items)) {
        map.set(k, v)
      }
    }
    collectSelectLabels(children, map)
    return map
  }, [children, items])

  const itemsRecord = React.useMemo(() => {
    const record: Record<string, React.ReactNode> = {}
    labels.forEach((label, key) => {
      record[key] = label
    })
    return record
  }, [labels])

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (disabled && next) return
      if (!isOpenControlled) {
        setUncontrolledOpen(next)
      }
      onOpenChange?.(next)
    },
    [disabled, isOpenControlled, onOpenChange]
  )

  const handleDesktopValueChange = React.useCallback(
    (next: string | null) => {
      if (readOnly) return
      if (!isValueControlled) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
    },
    [isValueControlled, onValueChange, readOnly]
  )

  const selectValue = React.useCallback(
    (next: string) => {
      if (disabled || readOnly) return
      if (!isValueControlled) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
      setOpen(false)
    },
    [disabled, isValueControlled, onValueChange, readOnly, setOpen]
  )

  const page = useDrawerPage({
    enabled: isMobile,
    open: currentOpen,
    onOpenChange: setOpen,
  })

  const ctxValue = React.useMemo<SelectContextValue>(
    () => ({
      isMobile,
      page,
      value: currentValue,
      selectValue,
      open: currentOpen,
      setOpen,
      disabled,
      labels,
    }),
    [currentOpen, currentValue, disabled, isMobile, labels, page, selectValue, setOpen]
  )

  if (isMobile) {
    const field = (
      <>
        <FormValue
          name={name}
          value={currentValue ?? ""}
          required={required}
          disabled={disabled}
        />
        {children}
      </>
    )
    return (
      <SelectContext.Provider value={ctxValue}>
        {page ? (
          field
        ) : (
          <Drawer
            open={currentOpen}
            onOpenChange={setOpen}
            swipeDirection="down"
            showSwipeHandle
          >
            {field}
          </Drawer>
        )}
      </SelectContext.Provider>
    )
  }

  return (
    <SelectContext.Provider value={ctxValue}>
      <SelectPrimitive.Root
        value={currentValue}
        onValueChange={handleDesktopValueChange}
        open={currentOpen}
        onOpenChange={setOpen}
        disabled={disabled}
        name={name}
        required={required}
        readOnly={readOnly}
        items={itemsRecord}
      >
        {children}
      </SelectPrimitive.Root>
    </SelectContext.Provider>
  )
}

/** iOS inset grouped list: rows share one rounded card. */
const MOBILE_CARD =
  "overflow-hidden rounded-2xl bg-black/[0.04] divide-y divide-black/[0.06] dark:bg-white/[0.07] dark:divide-white/[0.08]"

/** Unwraps fragments and gives every child a key that is unique in the list. */
function flattenChildren(nodes: React.ReactNode) {
  return React.Children.toArray(
    React.Children.toArray(nodes).map((child): React.ReactNode =>
      React.isValidElement<{ children?: React.ReactNode }>(child) &&
      child.type === React.Fragment
        ? flattenChildren(child.props.children)
        : child
    )
  )
}

/** Puts rows outside of a `SelectGroup` into cards; separators split them. */
function groupLooseRows(children: React.ReactNode): React.ReactNode[] {
  const result: React.ReactNode[] = []
  let rows: React.ReactNode[] = []

  const flush = () => {
    if (rows.length === 0) return
    result.push(
      <div
        key={`card-${result.length}`}
        // A custom component may render a group of its own: no card around it
        className={cn(MOBILE_CARD, "has-data-[slot=select-group]:contents")}
      >
        {rows}
      </div>
    )
    rows = []
  }

  for (const child of flattenChildren(children)) {
    const type = React.isValidElement(child) ? child.type : null
    if (type === SelectGroup || type === SelectLabel) {
      flush()
      result.push(child)
    } else if (type === SelectSeparator) {
      flush()
    } else {
      rows.push(child)
    }
  }
  flush()
  return result
}

function SelectGroup({
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & SelectPrimitive.Group.Props) {
  const { isMobile } = useSelectContext()

  if (isMobile) {
    const labelNodes: React.ReactNode[] = []
    const itemNodes: React.ReactNode[] = []

    React.Children.forEach(children, (child) => {
      if (
        React.isValidElement(child) &&
        (child.type as { displayName?: string } | null)?.displayName ===
          "SelectLabel"
      ) {
        labelNodes.push(child)
      } else {
        itemNodes.push(child)
      }
    })

    return (
      <div
        data-slot="select-group"
        role="group"
        className={cn("flex flex-col gap-1.5", className)}
        {...(props as React.ComponentProps<"div">)}
      >
        {labelNodes}
        {itemNodes.length > 0 ? (
          <div className={MOBILE_CARD}>{itemNodes}</div>
        ) : null}
      </div>
    )
  }

  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("scroll-my-1", className)}
      {...props}
    >
      {children}
    </SelectPrimitive.Group>
  )
}

function SelectValue({
  className,
  placeholder,
  children,
  ...props
}: SelectPrimitive.Value.Props) {
  const { isMobile, value, labels } = useSelectContext()

  if (isMobile) {
    const resolved =
      typeof children === "function"
        ? children(value)
        : children !== undefined
          ? children
          : value !== null && value !== ""
            ? (labels.get(value) ?? value)
            : null

    const isPlaceholder = resolved === null || resolved === undefined

    return (
      <span
        data-slot="select-value"
        data-placeholder={isPlaceholder ? "" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 truncate text-start",
          isPlaceholder && "text-muted-foreground",
          className
        )}
      >
        {isPlaceholder ? placeholder : resolved}
      </span>
    )
  }

  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      placeholder={placeholder}
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2 truncate text-start",
        className
      )}
      {...props}
    >
      {children}
    </SelectPrimitive.Value>
  )
}

const selectTriggerVariants = cva(
  [
    "group/select-trigger relative inline-flex w-fit cursor-pointer items-center justify-between gap-2 rounded-full font-medium whitespace-nowrap outline-none select-none",
    "transition-[background-color,color,border-color,box-shadow,filter,opacity] duration-200 ease-out",
    "focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40 focus-visible:ring-offset-1 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-45",
    "aria-invalid:border-(--liquid-red) aria-invalid:ring-3 aria-invalid:ring-(--liquid-red)/25",
    "data-placeholder:text-muted-foreground",
    "*:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 md:[&_svg:not([class*='size-'])]:size-3.5",
  ].join(" "),
  {
    variants: {
      variant: {
        // Apple 27 opaque Bordered pill fill (`glass={false}`)
        default: [
          "bg-(--liquid-fill-bordered-ios) text-foreground",
          "shadow-[inset_0_0.5px_0_rgba(255,255,255,0.5)]",
          "active:bg-(--liquid-fill-bordered-ios-pressed)",
          "md:bg-(--liquid-fill-bordered-mac) md:hover:bg-(--liquid-fill-bordered-mac-hover) md:active:bg-(--liquid-fill-bordered-mac-pressed)",
          "dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.12)]",
        ].join(" "),

        // Apple Liquid Glass `Regular - Small` control (shared material, same as glass Button);
        // the glass itself is a `<LiquidSurfaceBackdrop size="small">` child layer
        glass: [
          "isolate bg-transparent text-(--lq-text) dark:text-white",
          // Hover / press wash between the glass layer and the label
          "after:pointer-events-none after:absolute after:inset-0 after:-z-5 after:rounded-[inherit] after:transition-colors after:duration-200",
          "hover:after:bg-white/10 active:after:bg-black/6 dark:hover:after:bg-white/6 dark:active:after:bg-white/16",
          // Opacity on the host would blank the glass (Backdrop Root): dim children instead
          "disabled:opacity-100 disabled:*:opacity-45",
        ].join(" "),

        // Apple 27 UI Kit `Over-Glass / Bordered`: flat fill on a Liquid Glass surface
        "over-glass": [
          "bg-(--liquid-fill-over-glass) text-foreground active:bg-(--liquid-fill-over-glass-pressed)",
        ].join(" "),
      },
      size: {
        // Mobile iOS 27 (46px pill, 16px) -> Desktop macOS 27 (32px pill, 13.5px)
        default:
          "h-[46px] pe-3.5 ps-4 text-[16px] md:h-8 md:pe-2.5 md:ps-3 md:text-[13.5px]",
        // Mobile iOS 27 (38px pill, 15px) -> Desktop macOS 27 (28px pill, 12.5px)
        sm: "h-[38px] pe-3 ps-3.5 text-[15px] md:h-7 md:pe-2 md:ps-2.5 md:text-[12.5px]",
      },
    },
    defaultVariants: {
      variant: "glass",
      size: "default",
    },
  }
)

type SelectTriggerBaseProps = Omit<
  SelectPrimitive.Trigger.Props,
  "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd" | "style"
> & {
  style?: React.CSSProperties
}

export interface SelectTriggerProps
  extends SelectTriggerBaseProps,
    Pick<VariantProps<typeof selectTriggerVariants>, "size"> {
  /**
   * `true`: the shared Liquid Glass control material (same as a glass
   * `Button`); `false`: the solid macOS Pop-up Button / iOS pill fill.
   * On a Liquid Glass surface the trigger always renders the kit's flat
   * Over-Glass fill instead (Apple never stacks glass on glass).
   * @default true
   */
  glass?: boolean
  /**
   * Placement context; detected automatically inside Liquid Glass surfaces
   * (Dialog, Popover, Sheet, Drawer, glass Card, ...). Pass to override.
   */
  surface?: "default" | "over-glass"
  disableMotion?: boolean
}

function SelectTrigger(props: React.ComponentProps<typeof SelectTriggerImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
      disableMotion={props.disableMotion}
    >
      <SelectTriggerImpl {...props} />
    </LiquidGlassConfig>
  )
}

function SelectTriggerImpl({
  className,
  glass: glassProp,
  size = "default",
  surface: surfaceProp,
  disableMotion: disableMotionProp,
  disabled: triggerDisabled,
  children,
  ...props
}: SelectTriggerProps) {
  const glass = useInheritedGlass(glassProp)
  const { isMobile, page, disabled: rootDisabled, value } = useSelectContext()
  const onGlass = useOverGlass()
  const surface = surfaceProp ?? (onGlass ? "over-glass" : "default")
  const variant =
    surface === "over-glass" ? "over-glass" : glass ? "glass" : "default"
  const glassLayer =
    variant === "glass" ? (
      <LiquidSurfaceBackdrop size="small" />
    ) : null
  const reduceMotion = useLiquidReducedMotion(disableMotionProp)
  const disabled = Boolean(triggerDisabled || rootDisabled)
  const shouldAnimate = !reduceMotion && !disabled

  const pressTransition = isMobile
    ? LIQUID_SPRINGS.iosPress
    : LIQUID_SPRINGS.macosPress
  const tapScale = isMobile
    ? LIQUID_PRESS_SCALE.ios
    : LIQUID_PRESS_SCALE.macos

  const chevron = (
    <DrawerPageChevron>
      <ChevronsUpDownIcon className="pointer-events-none size-4 text-muted-foreground/80 md:size-3.5" />
    </DrawerPageChevron>
  )

  if (isMobile) {
    const triggerProps = {
      "data-slot": "select-trigger",
      "data-variant": variant ?? "default",
      "data-size": size ?? "default",
      "data-surface": surface,
      "data-placeholder": value === null || value === "" ? "" : undefined,
      disabled,
      whileTap: shouldAnimate ? { scale: tapScale } : undefined,
      transition: pressTransition,
      className: cn(selectTriggerVariants({ variant, size }), className),
      ...(props as Record<string, unknown>),
      children: (
        <>
          {glassLayer}
          <OverGlass enabled={variant === "glass"}>{children}</OverGlass>
          {chevron}
        </>
      ),
    }
    return page ? (
      <MotionDrawerPageTrigger page={page} {...triggerProps} />
    ) : (
      <MotionDrawerTrigger {...triggerProps} />
    )
  }

  return (
    <MotionSelectTriggerPrimitive
      data-slot="select-trigger"
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      data-surface={surface}
      disabled={disabled}
      whileTap={shouldAnimate ? { scale: tapScale } : undefined}
      transition={pressTransition}
      className={cn(selectTriggerVariants({ variant, size }), className)}
      {...props}
    >
      {glassLayer}
      <OverGlass enabled={variant === "glass"}>{children}</OverGlass>
      <SelectPrimitive.Icon render={chevron} />
    </MotionSelectTriggerPrimitive>
  )
}

export interface SelectContentProps
  extends Omit<SelectPrimitive.Popup.Props, "title">,
    Pick<
      SelectPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
    > {
  /**
   * Optional sheet header title displayed inside the iOS 27 bottom drawer on mobile viewports.
   */
  title?: React.ReactNode
  /**
   * Apple 27 Liquid Glass surface. `false` renders the same surface opaque
   * (Tinted-end colors at 100% opacity, no refraction).
   * @default true
   */
  glass?: boolean
}

function SelectContent(props: React.ComponentProps<typeof SelectContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <SelectContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function SelectContentImpl({
  className,
  children,
  title,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  alignOffset = 0,
  alignItemWithTrigger = false,
  glass: glassProp,
  ...props
}: SelectContentProps) {
  const reduceMotion = useLiquidReducedMotion()
  const portalProps = useLiquidGlassPortalProps()
  const glass = useInheritedGlass(glassProp)
  const { isMobile, page } = useSelectContext()
  const t = useLiquidGlassTranslation("select", SELECT_MESSAGES)

  const mobileList = isMobile ? (
    <div
      ref={scrollToSelected}
      role="listbox"
      // The cards clip their content, so they would shrink instead of letting the list scroll
      className="flex flex-col gap-3 overflow-y-auto *:shrink-0 px-4 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
    >
      {groupLooseRows(children)}
    </div>
  ) : null

  if (page) {
    return (
      <DrawerPage data-slot="select-content" page={page} title={title ?? t.title}>
        {mobileList}
      </DrawerPage>
    )
  }

  if (isMobile) {
    return (
      <DrawerContent
        data-slot="select-content"
        glass={glass}
        backdrop={<LiquidSurfaceBackdrop size="medium" radius={32} bezel={24} openBottom />}
        className={cn(
          // Apple iOS 27 Edge-to-Edge Liquid Glass Bottom Sheet (r-top=32px, flush left/right/bottom, true optical bezel refraction)
          "[--drawer-inset:0px] [--drawer-bleed-background:transparent]",
          "rounded-t-[32px]! rounded-b-none! border-0! bg-transparent! text-neutral-900",
          "shadow-[0_-16px_48px_-12px_rgba(0,0,0,0.22),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92)]",
          "dark:text-white dark:shadow-[0_-20px_56px_-12px_rgba(0,0,0,0.68),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22)]",
          "[&_[data-slot=drawer-swipe-handle]]:h-4 [&_[data-slot=drawer-swipe-handle]]:after:h-[5px] [&_[data-slot=drawer-swipe-handle]]:after:w-9 [&_[data-slot=drawer-swipe-handle]]:after:bg-black/20 dark:[&_[data-slot=drawer-swipe-handle]]:after:bg-white/25",
          "after:hidden",
          className,
          // Sizes of the floating desktop menu do not apply to the sheet
          "w-auto! max-w-none! max-h-(--drawer-content-max-height)"
        )}
      >
        <DrawerHeader className="items-center px-5 pt-3 pb-2 text-center">
          <DrawerTitle className="text-[18px] leading-snug font-semibold tracking-[-0.015em] text-foreground">
            {title ?? t.title}
          </DrawerTitle>
        </DrawerHeader>

        {mobileList}
      </DrawerContent>
    )
  }

  return (
    <SelectPrimitive.Portal {...portalProps}>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        className="isolate z-50"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          data-align-trigger={alignItemWithTrigger}
          className={cn(
            // Apple macOS 27 Spotless Liquid Glass Floating Menu (r=14px, true optical bezel refraction)
            "relative isolate z-50 flex max-h-(--available-height) min-w-[max(var(--anchor-width),11rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-[14px] text-neutral-900",
            "shadow-[0_18px_44px_-10px_rgba(0,0,0,0.18),0_4px_12px_-2px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92)]",
            "dark:text-white dark:shadow-[0_20px_48px_-10px_rgba(0,0,0,0.58),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]",
            "duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-ending-style:opacity-0",
            reduceMotion
              ? "transition-opacity"
              : "transition-[transform,opacity] data-starting-style:scale-[0.96] data-ending-style:scale-[0.97]",
            "bg-transparent",
            className
          )}
          data-glass={glass ? "true" : "false"}
          {...liquidOpaqueSurfaceProps(!glass)}
          {...props}
        >
          <LiquidOpaqueSurface enabled={!glass}>
          <LiquidSurfaceBackdrop radius={14} bezel={14} size="menu" />
          <SelectScrollUpButton />
          <SelectPrimitive.List className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto p-1.5">
            <OverGlass opaque={!glass}>{children}</OverGlass>
          </SelectPrimitive.List>
          <SelectScrollDownButton />
          </LiquidOpaqueSurface>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<"div"> & SelectPrimitive.GroupLabel.Props) {
  const { isMobile } = useSelectContext()

  if (isMobile) {
    return (
      <div
        data-slot="select-label"
        className={cn(
          "px-2 pt-1 text-[13px] font-semibold tracking-[-0.01em] text-foreground/85",
          className
        )}
        {...(props as React.ComponentProps<"div">)}
      />
    )
  }

  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn(
        "px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}
SelectLabel.displayName = "SelectLabel"

function SelectItem({
  className,
  children,
  value,
  disabled,
  ...props
}: SelectPrimitive.Item.Props) {
  const { isMobile, value: selectedValue, selectValue } = useSelectContext()
  const itemValue = String(value ?? "")
  const isSelected = selectedValue === itemValue

  if (isMobile) {
    return (
      <button
        type="button"
        role="option"
        aria-selected={isSelected}
        data-slot="select-item"
        data-selected={isSelected ? "" : undefined}
        data-disabled={disabled ? "" : undefined}
        disabled={disabled}
        onClick={() => selectValue(itemValue)}
        className={cn(
          // Apple iOS 27 List Row (52px touch target, 16px SF Pro, trailing Apple Blue checkmark)
          "flex min-h-[50px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-start text-[16px] font-normal text-foreground transition-colors outline-none select-none",
          "active:bg-black/[0.06] dark:active:bg-white/[0.1]",
          isSelected && "font-medium text-(--liquid-blue)",
          "disabled:pointer-events-none disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          className
        )}
      >
        <span className="flex flex-1 items-center gap-2.5 truncate">
          {children}
        </span>
        {isSelected ? (
          <CheckIcon className="size-[18px] shrink-0 text-(--liquid-blue)" />
        ) : null}
      </button>
    )
  }

  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      value={value}
      disabled={disabled}
      className={cn(
        // Apple macOS 27 Menu Item (r=8px, 13px Medium, #0069F9 active/hover highlight, trailing checkmark)
        "relative flex w-full cursor-default items-center gap-2 rounded-[8px] py-1.5 pe-8 ps-2.5 text-[13px] font-medium text-foreground/90 outline-hidden select-none",
        "transition-colors duration-75",
        "data-highlighted:bg-(--liquid-blue) data-highlighted:text-white dark:data-highlighted:bg-(--liquid-blue) dark:data-highlighted:text-white",
        "data-disabled:pointer-events-none data-disabled:opacity-40",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      <SelectPrimitive.ItemText className="flex flex-1 shrink-0 items-center gap-2 whitespace-nowrap">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={
          <span className="pointer-events-none absolute end-2.5 flex size-3.5 items-center justify-center" />
        }
      >
        <CheckIcon className="pointer-events-none size-3.5 stroke-[2.25]" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}
SelectItem.displayName = "SelectItem"

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<"div"> & SelectPrimitive.Separator.Props) {
  const { isMobile } = useSelectContext()

  if (isMobile) {
    return (
      <div
        data-slot="select-separator"
        role="separator"
        className={cn("h-px bg-black/[0.06] dark:bg-white/[0.08]", className)}
        {...(props as React.ComponentProps<"div">)}
      />
    )
  }

  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn(
        "pointer-events-none mx-2 my-1 h-px bg-black/[0.08] dark:bg-white/[0.12]",
        className
      )}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "top-0 z-10 flex w-full cursor-default items-center justify-center py-1 text-muted-foreground [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      <ChevronUpIcon />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "bottom-0 z-10 flex w-full cursor-default items-center justify-center py-1 text-muted-foreground [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      <ChevronDownIcon />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  selectTriggerVariants,
}
