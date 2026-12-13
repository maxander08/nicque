import * as React from "react"
import { createPortal } from "react-dom"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { cn } from "cn"
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react"

import { useDrawerPage, type DrawerPageHandle } from "@/hooks/use-drawer-page"
import { useIsMobile } from "@/hooks/use-mobile"
import { useSubmenuFocus } from "@/hooks/use-submenu-focus"
import {
  LiquidGlassConfig,
  useLiquidGlassTranslation,
  type LiquidGlassLocale,
  LiquidGlassComponentConfig,
  type LiquidGlassTextProps,
  useLiquidReducedMotion,
  useLiquidGlassPortalProps,
} from "@/components/ui/liquid-glass-provider"

export interface DropdownMenuMessages {
  back: string
  title: string
}

const DROPDOWN_MENU_MESSAGES: Record<LiquidGlassLocale, DropdownMenuMessages> = {
  en: { back: "Back", title: "Menu" },
  "zh-CN": { back: "返回", title: "菜单" },
  "zh-TW": { back: "返回", title: "選單" },
  ja: { back: "戻る", title: "メニュー" },
  ko: { back: "뒤로", title: "메뉴" },
  es: { back: "Atrás", title: "Menú" },
  fr: { back: "Retour", title: "Menu" },
  de: { back: "Zurück", title: "Menü" },
  pt: { back: "Voltar", title: "Menu" },
  ru: { back: "Назад", title: "Меню" },
  it: { back: "Indietro", title: "Menu" },
  ar: { back: "رجوع", title: "القائمة" },
}
import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
} from "@/components/ui/liquid-surface"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerPage,
  DrawerPageTrigger,
  DrawerPush,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"

interface SubmenuEntry {
  id: string
  title: React.ReactNode
}

interface DropdownMenuContextValue {
  isMobile: boolean
  /** Set when the menu is a page of the bottom drawer it sits in. */
  page: DrawerPageHandle | null
  open: boolean
  setOpen: (next: boolean) => void
  subStack: SubmenuEntry[]
  pushSub: (id: string, title: React.ReactNode) => void
  popSub: () => void
  subSlotEl: HTMLDivElement | null
  setSubSlotEl: React.Dispatch<React.SetStateAction<HTMLDivElement | null>>
}

const DropdownMenuContext =
  React.createContext<DropdownMenuContextValue | null>(null)

function useDropdownMenuContext() {
  const ctx = React.useContext(DropdownMenuContext)
  if (!ctx) {
    throw new Error(
      "DropdownMenu components must be used within <DropdownMenu>."
    )
  }
  return ctx
}

const MobileSubContext = React.createContext<{ subId: string } | null>(null)

interface MobileRadioGroupContextValue {
  value: unknown
  onValueChange: (next: unknown) => void
  disabled?: boolean
}

const MobileRadioGroupContext =
  React.createContext<MobileRadioGroupContextValue | null>(null)

const MOBILE_GROUP_NAMES = new Set(["DropdownMenuGroup", "MenubarGroup"])
const MOBILE_LABEL_NAMES = new Set(["DropdownMenuLabel", "MenubarLabel"])
const MOBILE_SEPARATOR_NAMES = new Set([
  "DropdownMenuSeparator",
  "MenubarSeparator",
])

function extractPlainTitle(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractPlainTitle).join("").trim()
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractPlainTitle(node.props.children)
  }
  return ""
}

function flattenChildren(nodes: React.ReactNode): React.ReactNode[] {
  const out: React.ReactNode[] = []
  React.Children.forEach(nodes, (child) => {
    if (child === null || child === undefined || typeof child === "boolean") {
      return
    }
    if (
      React.isValidElement<{ children?: React.ReactNode }>(child) &&
      child.type === React.Fragment
    ) {
      out.push(...flattenChildren(child.props.children))
    } else {
      out.push(child)
    }
  })
  return out
}

function renderMobileGroupedNodes(children: React.ReactNode): React.ReactNode[] {
  const flat = flattenChildren(children)
  const result: React.ReactNode[] = []
  let buffer: React.ReactNode[] = []
  let cardIndex = 0

  const flush = () => {
    if (buffer.length === 0) return
    result.push(
      <div
        key={`menu-card-${cardIndex++}`}
        className="overflow-hidden rounded-2xl bg-black/[0.04] divide-y divide-black/[0.06] dark:bg-white/[0.07] dark:divide-white/[0.08]"
      >
        {buffer}
      </div>
    )
    buffer = []
  }

  for (const child of flat) {
    const displayName = React.isValidElement(child)
      ? ((child.type as { displayName?: string } | null)?.displayName ?? "")
      : ""

    if (MOBILE_GROUP_NAMES.has(displayName)) {
      flush()
      result.push(child)
    } else if (MOBILE_LABEL_NAMES.has(displayName)) {
      flush()
      result.push(child)
    } else if (MOBILE_SEPARATOR_NAMES.has(displayName)) {
      flush()
    } else {
      buffer.push(child)
    }
  }

  flush()
  return result
}

function DropdownMenu({
  locale,
  messages,
  ...props
}: React.ComponentProps<typeof DropdownMenuRoot> & LiquidGlassTextProps<DropdownMenuMessages>) {
  return (
    <LiquidGlassComponentConfig
      component="dropdownMenu"
      locale={locale}
      messages={messages}
    >
      <DropdownMenuRoot {...props} />
    </LiquidGlassComponentConfig>
  )
}

function DropdownMenuRoot({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: MenuPrimitive.Root.Props) {
  const isMobile = useIsMobile()
  const isControlled = controlledOpen !== undefined
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const currentOpen = isControlled ? Boolean(controlledOpen) : uncontrolledOpen

  const [subStack, setSubStack] = React.useState<SubmenuEntry[]>([])
  const [subSlotEl, setSubSlotEl] = React.useState<HTMLDivElement | null>(null)

  const handleOpenChange = React.useCallback(
    (next: boolean, eventDetails?: unknown) => {
      if (next) {
        setSubStack([])
      }
      if (!isControlled) {
        setUncontrolledOpen(next)
      }
      ;(
        onOpenChange as
          | ((open: boolean, eventDetails?: unknown) => void)
          | undefined
      )?.(next, eventDetails)
    },
    [isControlled, onOpenChange]
  )

  const setOpen = React.useCallback(
    (next: boolean) => {
      handleOpenChange(next, undefined)
    },
    [handleOpenChange]
  )

  const pushSub = React.useCallback((id: string, title: React.ReactNode) => {
    setSubStack((prev) => [...prev, { id, title }])
  }, [])

  const popSub = React.useCallback(() => {
    setSubStack((prev) => prev.slice(0, -1))
  }, [])

  const page = useDrawerPage({
    enabled: isMobile,
    open: currentOpen,
    onOpenChange: setOpen,
    onBack: () => {
      if (subStack.length === 0) return false
      popSub()
      return true
    },
  })

  const ctxValue = React.useMemo<DropdownMenuContextValue>(
    () => ({
      isMobile,
      page,
      open: currentOpen,
      setOpen,
      subStack,
      pushSub,
      popSub,
      subSlotEl,
      setSubSlotEl,
    }),
    [
      currentOpen,
      isMobile,
      page,
      popSub,
      pushSub,
      setOpen,
      subSlotEl,
      subStack,
    ]
  )

  if (page) {
    return (
      <DropdownMenuContext.Provider value={ctxValue}>
        {children as React.ReactNode}
      </DropdownMenuContext.Provider>
    )
  }

  if (isMobile) {
    return (
      <DropdownMenuContext.Provider value={ctxValue}>
        <Drawer
          open={currentOpen}
          onOpenChange={handleOpenChange}
          swipeDirection="down"
          showSwipeHandle
        >
          {children}
        </Drawer>
      </DropdownMenuContext.Provider>
    )
  }

  return (
    <DropdownMenuContext.Provider value={ctxValue}>
      <MenuPrimitive.Root
        data-slot="dropdown-menu"
        open={currentOpen}
        onOpenChange={handleOpenChange}
        {...props}
      >
        {children}
      </MenuPrimitive.Root>
    </DropdownMenuContext.Provider>
  )
}

function DropdownMenuPortal({
  children,
  ...props
}: MenuPrimitive.Portal.Props) {
  const portalProps = useLiquidGlassPortalProps()
  const { isMobile } = useDropdownMenuContext()
  if (isMobile) {
    return <>{children}</>
  }
  return (
    <MenuPrimitive.Portal {...portalProps} data-slot="dropdown-menu-portal" {...props}>
      {children}
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuTrigger({ ...props }: MenuPrimitive.Trigger.Props) {
  const { isMobile, page } = useDropdownMenuContext()
  if (page) {
    const { handle, payload, openOnHover, delay, closeDelay, ...triggerProps } = props
    return (
      <DrawerPageTrigger
        data-slot="dropdown-menu-trigger"
        page={page}
        {...(triggerProps as Omit<React.ComponentProps<typeof DrawerPageTrigger>, "page">)}
      />
    )
  }
  if (isMobile) {
    return (
      <DrawerTrigger
        data-slot="dropdown-menu-trigger"
        {...(props as React.ComponentProps<typeof DrawerTrigger>)}
      />
    )
  }
  return <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
}

export interface DropdownMenuContentProps
  extends Omit<MenuPrimitive.Popup.Props, "title">,
    Pick<
      MenuPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset"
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

function DropdownMenuContent(props: React.ComponentProps<typeof DropdownMenuContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <DropdownMenuContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function DropdownMenuContentImpl({
  align = "start",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 6,
  title,
  className,
  children,
  glass: glassProp,
  ...props
}: DropdownMenuContentProps) {
  const reduceMotion = useLiquidReducedMotion()
  const portalProps = useLiquidGlassPortalProps()
  const glass = useInheritedGlass(glassProp)
  const { isMobile, page, subStack, popSub, setSubSlotEl } =
    useDropdownMenuContext()
  const activeSub = subStack[subStack.length - 1] ?? null
  const menuRef = React.useRef<HTMLDivElement>(null)
  useSubmenuFocus(menuRef, subStack)
  const t = useLiquidGlassTranslation("dropdownMenu", DROPDOWN_MENU_MESSAGES)

  // Everything below the title bar, in the menu's own drawer or as a page of another
  const mobileMenu = isMobile ? (
    <div
      ref={menuRef}
      role="menu"
      className={cn(
        "flex flex-col gap-3 overflow-x-hidden overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]",
        page || activeSub || title ? "pt-1" : "pt-3"
      )}
    >
      <div className={activeSub ? "hidden" : "flex flex-col gap-3"}>
        {renderMobileGroupedNodes(children)}
      </div>
      <div
        ref={setSubSlotEl}
        className={activeSub ? "flex flex-col gap-3" : "hidden"}
      />
      <DrawerPush depth={subStack.length} within={menuRef} />
    </div>
  ) : null

  if (page) {
    return (
      <DrawerPage
        data-slot="dropdown-menu-content"
        page={page}
        title={activeSub ? activeSub.title : title}
      >
        {mobileMenu}
      </DrawerPage>
    )
  }

  if (isMobile) {
    return (
      <DrawerContent
        data-slot="dropdown-menu-content"
        glass={glass}
        backdrop={<LiquidSurfaceBackdrop size="medium" radius={32} bezel={24} openBottom />}
        className={cn(
          // Apple iOS 27 Edge-to-Edge Liquid Glass Bottom Sheet (r-top=32px, true optical bezel refraction)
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
        {activeSub ? (
          <DrawerHeader
            className="px-4 pt-2.5 pb-2"
            leading={
              <button
                type="button"
                data-slot="drawer-back"
                onClick={popSub}
                className="inline-flex h-8 w-fit shrink-0 cursor-pointer items-center gap-0.5 rounded-full pe-2 ps-0.5 text-[15px] leading-none font-medium text-(--liquid-blue) transition-opacity outline-none focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40 active:opacity-60"
              >
                <ChevronLeftIcon className="-ms-0.5 size-[18px] shrink-0 stroke-[2.25] rtl:rotate-180" />
                <span>{t.back}</span>
              </button>
            }
          >
            <DrawerTitle className="truncate text-[17px] leading-[1.25] font-semibold tracking-[-0.015em] text-foreground">
              {activeSub.title}
            </DrawerTitle>
          </DrawerHeader>
        ) : title ? (
          <DrawerHeader className="items-center px-5 pt-3 pb-2 text-center">
            <DrawerTitle className="text-[18px] leading-snug font-semibold tracking-[-0.015em] text-foreground">
              {title}
            </DrawerTitle>
          </DrawerHeader>
        ) : (
          <DrawerTitle className="sr-only">{t.title}</DrawerTitle>
        )}

        {mobileMenu}
      </DrawerContent>
    )
  }

  return (
    <MenuPrimitive.Portal {...portalProps}>
      <MenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            // Apple macOS 27 Floating Liquid Glass Menu (r=14px, true optical bezel refraction)
            "relative isolate z-50 flex min-w-[11.5rem] max-w-[calc(100vw-2rem)] origin-(--transform-origin) flex-col overflow-hidden rounded-[14px] text-neutral-900 outline-none",
            "shadow-[0_18px_44px_-10px_rgba(0,0,0,0.18),0_4px_12px_-2px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92)]",
            "dark:text-white dark:shadow-[0_20px_48px_-10px_rgba(0,0,0,0.58),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.2)]",
            "duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-ending-style:opacity-0",
            reduceMotion
              ? "transition-opacity"
              : "transition-[transform,opacity] data-starting-style:scale-[0.95] data-ending-style:scale-[0.97]",
            "bg-transparent",
            className
          )}
          data-glass={glass ? "true" : "false"}
          {...liquidOpaqueSurfaceProps(!glass)}
          {...props}
        >
          <LiquidOpaqueSurface enabled={!glass}>
          <LiquidSurfaceBackdrop radius={14} bezel={14} size="menu" />
          <div className="flex min-h-0 max-h-(--available-height) flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto p-1.5">
            <OverGlass opaque={!glass}>{children}</OverGlass>
          </div>
          </LiquidOpaqueSurface>
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuGroup({
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & MenuPrimitive.Group.Props) {
  const { isMobile } = useDropdownMenuContext()

  if (isMobile) {
    const labelNodes: React.ReactNode[] = []
    const itemNodes: React.ReactNode[] = []

    for (const child of flattenChildren(children)) {
      const displayName = React.isValidElement(child)
        ? ((child.type as { displayName?: string } | null)?.displayName ?? "")
        : ""
      if (MOBILE_LABEL_NAMES.has(displayName)) {
        labelNodes.push(child)
      } else {
        itemNodes.push(child)
      }
    }

    return (
      <div
        data-slot="dropdown-menu-group"
        role="group"
        className={cn("flex flex-col gap-1.5", className)}
        {...(props as React.ComponentProps<"div">)}
      >
        {labelNodes}
        {itemNodes.length > 0 ? (
          <div className="overflow-hidden rounded-2xl bg-black/[0.04] divide-y divide-black/[0.06] dark:bg-white/[0.07] dark:divide-white/[0.08]">
            {itemNodes}
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <MenuPrimitive.Group
      data-slot="dropdown-menu-group"
      className={className}
      {...props}
    >
      {children}
    </MenuPrimitive.Group>
  )
}
DropdownMenuGroup.displayName = "DropdownMenuGroup"

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<"div"> &
  MenuPrimitive.GroupLabel.Props & {
    inset?: boolean
  }) {
  const { isMobile } = useDropdownMenuContext()

  if (isMobile) {
    return (
      <div
        data-slot="dropdown-menu-label"
        data-inset={inset}
        className={cn(
          "px-2 pt-1 text-[13px] font-semibold tracking-[-0.01em] text-foreground/85 data-inset:ps-10",
          className
        )}
        {...(props as React.ComponentProps<"div">)}
      />
    )
  }

  return (
    <MenuPrimitive.GroupLabel
      data-slot="dropdown-menu-label"
      data-inset={inset}
      className={cn(
        "px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-foreground/50 data-inset:ps-8",
        className
      )}
      {...props}
    />
  )
}
DropdownMenuLabel.displayName = "DropdownMenuLabel"

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  closeOnClick = true,
  disabled,
  onClick,
  children,
  ...props
}: MenuPrimitive.Item.Props & {
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  const { isMobile, setOpen } = useDropdownMenuContext()

  if (isMobile) {
    return (
      <button
        type="button"
        role="menuitem"
        data-slot="dropdown-menu-item"
        data-inset={inset}
        data-variant={variant}
        data-disabled={disabled ? "" : undefined}
        disabled={disabled}
        onClick={(e) => {
          ;(onClick as React.MouseEventHandler<HTMLButtonElement> | undefined)?.(
            e
          )
          if (!e.defaultPrevented && closeOnClick !== false) {
            setOpen(false)
          }
        }}
        className={cn(
          "flex min-h-[50px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-start text-[16px] font-normal text-foreground transition-colors outline-none select-none",
          "active:bg-black/[0.06] dark:active:bg-white/[0.1]",
          "data-inset:ps-11",
          "data-[variant=destructive]:text-(--liquid-red) data-[variant=destructive]:active:bg-(--liquid-red)/12 data-[variant=destructive]:[&_svg]:text-(--liquid-red)",
          "disabled:pointer-events-none disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
          className
        )}
      >
        {children}
      </button>
    )
  }

  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      closeOnClick={closeOnClick}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group/dropdown-menu-item relative flex min-h-[28px] w-full cursor-default items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium text-foreground/90 outline-hidden select-none",
        "transition-colors duration-75",
        "data-inset:ps-8",
        "not-data-[variant=destructive]:data-highlighted:bg-(--liquid-blue) not-data-[variant=destructive]:data-highlighted:text-white dark:not-data-[variant=destructive]:data-highlighted:bg-(--liquid-blue) dark:not-data-[variant=destructive]:data-highlighted:text-white",
        "data-[variant=destructive]:text-(--liquid-red) data-[variant=destructive]:[&_svg]:text-(--liquid-red)",
        "data-[variant=destructive]:data-highlighted:bg-(--liquid-red) data-[variant=destructive]:data-highlighted:text-white data-[variant=destructive]:data-highlighted:[&_svg]:text-white dark:data-[variant=destructive]:data-highlighted:bg-(--liquid-red)",
        "data-disabled:pointer-events-none data-disabled:opacity-40",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      {children}
    </MenuPrimitive.Item>
  )
}

function DropdownMenuSub({
  children,
  ...props
}: MenuPrimitive.SubmenuRoot.Props) {
  const { isMobile } = useDropdownMenuContext()
  const subId = React.useId()

  if (isMobile) {
    return (
      <MobileSubContext.Provider value={{ subId }}>
        {children}
      </MobileSubContext.Provider>
    )
  }

  return (
    <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props}>
      {children}
    </MenuPrimitive.SubmenuRoot>
  )
}

function DropdownMenuSubTrigger({
  className,
  inset,
  disabled,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
}) {
  const { isMobile, pushSub } = useDropdownMenuContext()
  const subCtx = React.useContext(MobileSubContext)

  if (isMobile) {
    const title = extractPlainTitle(children) || children
    return (
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        data-slot="dropdown-menu-sub-trigger"
        data-submenu={subCtx?.subId}
        data-inset={inset}
        data-disabled={disabled ? "" : undefined}
        disabled={disabled}
        onClick={() => {
          if (subCtx) {
            pushSub(subCtx.subId, title)
          }
        }}
        className={cn(
          "flex min-h-[50px] w-full cursor-pointer items-center gap-3 px-4 py-3 text-start text-[16px] font-normal text-foreground transition-colors outline-none select-none",
          "active:bg-black/[0.06] dark:active:bg-white/[0.1]",
          "data-inset:ps-11",
          "disabled:pointer-events-none disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
          className
        )}
      >
        {children}
        <ChevronRightIcon className="ms-auto size-[18px] text-foreground/40 rtl:rotate-180" />
      </button>
    )
  }

  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot="dropdown-menu-sub-trigger"
      data-inset={inset}
      disabled={disabled}
      className={cn(
        "group/dropdown-menu-sub-trigger relative flex min-h-[28px] w-full cursor-default items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] font-medium text-foreground/90 outline-hidden select-none",
        "transition-colors duration-75",
        "data-inset:ps-8",
        "data-popup-open:bg-(--liquid-blue) data-popup-open:text-white dark:data-popup-open:bg-(--liquid-blue) dark:data-popup-open:text-white",
        "data-highlighted:bg-(--liquid-blue) data-highlighted:text-white dark:data-highlighted:bg-(--liquid-blue) dark:data-highlighted:text-white",
        "data-disabled:pointer-events-none data-disabled:opacity-40",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ms-auto size-3.5 rtl:rotate-180 text-foreground/45 group-data-highlighted/dropdown-menu-sub-trigger:text-white/90 group-data-popup-open/dropdown-menu-sub-trigger:text-white/90" />
    </MenuPrimitive.SubmenuTrigger>
  )
}

function DropdownMenuSubContent({
  align = "start",
  alignOffset = -6,
  side = "inline-end",
  sideOffset = 4,
  className,
  children,
  ...props
}: DropdownMenuContentProps) {
  const { isMobile, subStack, subSlotEl } =
    useDropdownMenuContext()
  const subCtx = React.useContext(MobileSubContext)

  if (isMobile) {
    const subId = subCtx?.subId
    if (!subId) return null

    const activeSub = subStack[subStack.length - 1]
    const isActive = activeSub?.id === subId
    const isAncestor = !isActive && subStack.some((entry) => entry.id === subId)

    if (isActive && subSlotEl) {
      return createPortal(
        <div className="flex flex-col gap-3">
          {renderMobileGroupedNodes(children)}
        </div>,
        subSlotEl
      )
    }

    if (isAncestor) {
      return (
        <div hidden aria-hidden="true" className="hidden">
          {children}
        </div>
      )
    }

    return null
  }

  return (
    <DropdownMenuContent
      data-slot="dropdown-menu-sub-content"
      className={cn("min-w-[10rem]", className)}
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      {...props}
    >
      {children}
    </DropdownMenuContent>
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  defaultChecked = false,
  onCheckedChange,
  closeOnClick = false,
  disabled,
  inset,
  ...props
}: MenuPrimitive.CheckboxItem.Props & {
  inset?: boolean
}) {
  const { isMobile, setOpen } = useDropdownMenuContext()
  const [uncontrolledChecked, setUncontrolledChecked] =
    React.useState(Boolean(defaultChecked))
  const isControlled = checked !== undefined
  const isChecked = isControlled ? Boolean(checked) : uncontrolledChecked

  if (isMobile) {
    return (
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={isChecked}
        data-slot="dropdown-menu-checkbox-item"
        data-checked={isChecked ? "" : undefined}
        data-inset={inset}
        data-disabled={disabled ? "" : undefined}
        disabled={disabled}
        onClick={() => {
          const next = !isChecked
          if (!isControlled) {
            setUncontrolledChecked(next)
          }
          ;(
            onCheckedChange as
              | ((checked: boolean, eventDetails?: unknown) => void)
              | undefined
          )?.(next, undefined)
          if (closeOnClick === true) {
            setOpen(false)
          }
        }}
        className={cn(
          "flex min-h-[50px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-start text-[16px] font-normal text-foreground transition-colors outline-none select-none",
          "active:bg-black/[0.06] dark:active:bg-white/[0.1]",
          "data-inset:ps-11",
          "disabled:pointer-events-none disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
          className
        )}
      >
        <span className="flex flex-1 items-center gap-3 truncate">
          {children}
        </span>
        {isChecked ? (
          <CheckIcon className="size-[18px] shrink-0 stroke-[2.25] text-(--liquid-blue)" />
        ) : null}
      </button>
    )
  }

  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      className={cn(
        "group/dropdown-menu-item relative flex min-h-[28px] w-full cursor-default items-center gap-2 rounded-[8px] py-1.5 pe-8 ps-2.5 text-[13px] font-medium text-foreground/90 outline-hidden select-none",
        "transition-colors duration-75",
        "data-inset:ps-8",
        "data-highlighted:bg-(--liquid-blue) data-highlighted:text-white dark:data-highlighted:bg-(--liquid-blue) dark:data-highlighted:text-white",
        "data-disabled:pointer-events-none data-disabled:opacity-40",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={onCheckedChange}
      closeOnClick={closeOnClick}
      disabled={disabled}
      {...props}
    >
      {children}
      <span
        className="pointer-events-none absolute end-2.5 flex items-center justify-center"
        data-slot="dropdown-menu-checkbox-item-indicator"
      >
        <MenuPrimitive.CheckboxItemIndicator>
          <CheckIcon className="size-3.5 stroke-[2.25]" />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuRadioGroup({
  value: controlledValue,
  defaultValue,
  onValueChange,
  disabled,
  className,
  children,
  ...props
}: MenuPrimitive.RadioGroup.Props) {
  const { isMobile } = useDropdownMenuContext()
  const isControlled = controlledValue !== undefined
  const [uncontrolledValue, setUncontrolledValue] =
    React.useState<unknown>(defaultValue)
  const currentValue = isControlled ? controlledValue : uncontrolledValue

  const handleValueChange = React.useCallback(
    (next: unknown) => {
      if (disabled) return
      if (!isControlled) {
        setUncontrolledValue(next)
      }
      ;(
        onValueChange as
          | ((value: unknown, eventDetails?: unknown) => void)
          | undefined
      )?.(next, undefined)
    },
    [disabled, isControlled, onValueChange]
  )

  if (isMobile) {
    return (
      <MobileRadioGroupContext.Provider
        value={{ value: currentValue, onValueChange: handleValueChange, disabled }}
      >
        <div
          role="radiogroup"
          data-slot="dropdown-menu-radio-group"
          className={cn(
            "divide-y divide-black/[0.06] dark:divide-white/[0.08]",
            className
          )}
        >
          {children}
        </div>
      </MobileRadioGroupContext.Provider>
    )
  }

  return (
    <MenuPrimitive.RadioGroup
      data-slot="dropdown-menu-radio-group"
      value={controlledValue}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
      disabled={disabled}
      className={className}
      {...props}
    >
      {children}
    </MenuPrimitive.RadioGroup>
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  value,
  closeOnClick = false,
  disabled,
  onClick,
  inset,
  ...props
}: MenuPrimitive.RadioItem.Props & {
  inset?: boolean
}) {
  const { isMobile, setOpen } = useDropdownMenuContext()
  const radioCtx = React.useContext(MobileRadioGroupContext)

  if (isMobile) {
    const isDisabled = Boolean(disabled || radioCtx?.disabled)
    const isChecked = radioCtx ? radioCtx.value === value : false

    return (
      <button
        type="button"
        role="menuitemradio"
        aria-checked={isChecked}
        data-slot="dropdown-menu-radio-item"
        data-checked={isChecked ? "" : undefined}
        data-inset={inset}
        data-disabled={isDisabled ? "" : undefined}
        disabled={isDisabled}
        onClick={(e) => {
          ;(onClick as React.MouseEventHandler<HTMLButtonElement> | undefined)?.(
            e
          )
          if (!e.defaultPrevented) {
            radioCtx?.onValueChange(value)
            if (closeOnClick === true) {
              setOpen(false)
            }
          }
        }}
        className={cn(
          "flex min-h-[50px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-start text-[16px] font-normal text-foreground transition-colors outline-none select-none",
          "active:bg-black/[0.06] dark:active:bg-white/[0.1]",
          isChecked && "font-medium text-(--liquid-blue)",
          "data-inset:ps-11",
          "disabled:pointer-events-none disabled:opacity-40",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
          className
        )}
      >
        <span className="flex flex-1 items-center gap-3 truncate">
          {children}
        </span>
        {isChecked ? (
          <CheckIcon className="size-[18px] shrink-0 stroke-[2.25] text-(--liquid-blue)" />
        ) : null}
      </button>
    )
  }

  return (
    <MenuPrimitive.RadioItem
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      value={value}
      closeOnClick={closeOnClick}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group/dropdown-menu-item relative flex min-h-[28px] w-full cursor-default items-center gap-2 rounded-[8px] py-1.5 pe-8 ps-2.5 text-[13px] font-medium text-foreground/90 outline-hidden select-none",
        "transition-colors duration-75",
        "data-inset:ps-8",
        "data-highlighted:bg-(--liquid-blue) data-highlighted:text-white dark:data-highlighted:bg-(--liquid-blue) dark:data-highlighted:text-white",
        "data-disabled:pointer-events-none data-disabled:opacity-40",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    >
      {children}
      <span
        className="pointer-events-none absolute end-2.5 flex items-center justify-center"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <MenuPrimitive.RadioItemIndicator>
          <CheckIcon className="size-3.5 stroke-[2.25]" />
        </MenuPrimitive.RadioItemIndicator>
      </span>
    </MenuPrimitive.RadioItem>
  )
}

function DropdownMenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props) {
  const { isMobile } = useDropdownMenuContext()

  if (isMobile) {
    return (
      <div
        data-slot="dropdown-menu-separator"
        role="separator"
        className={cn("h-px bg-black/[0.06] dark:bg-white/[0.08]", className)}
      />
    )
  }

  return (
    <MenuPrimitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn(
        "mx-2 my-1 h-px bg-black/[0.08] dark:bg-white/[0.11]",
        className
      )}
      {...props}
    />
  )
}
DropdownMenuSeparator.displayName = "DropdownMenuSeparator"

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        // `plaintext`: key symbols stay in front of their letter in RTL menus
        "ms-auto hidden ps-4 text-[12px] [unicode-bidi:plaintext] tracking-[0.04em] text-foreground/45 md:inline-block md:group-data-highlighted/dropdown-menu-item:text-white/85",
        className
      )}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuPortal,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
