import * as React from "react"
import { createPortal } from "react-dom"
import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { cn } from "cn"

import { useDrawerPage, type DrawerPageHandle } from "@/hooks/use-drawer-page"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  LiquidOpaqueSurface,
  liquidOpaqueSurfaceProps,
  LiquidSurfaceBackdrop,
  OverGlass,
  useInheritedGlass,
} from "@/components/ui/liquid-surface"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerPage,
  DrawerPageHeader,
  DrawerPageTrigger,
  DrawerTitle,
  DrawerTrigger,
  useDrawerPageContext,
} from "@/components/ui/drawer"
import {
  LiquidGlassConfig,
  useLiquidGlassPortalProps,
  useLiquidReducedMotion,
} from "@/components/ui/liquid-glass-provider"

interface PopoverContextValue {
  isMobile: boolean
  /** Set when the popover is a page of the bottom drawer it sits in. */
  page: DrawerPageHandle | null
}

const PopoverContext = React.createContext<PopoverContextValue>({
  isMobile: false,
  page: null,
})

function usePopoverContext() {
  return React.useContext(PopoverContext)
}

/**
 * Whether the enclosing `<Popover>` renders as the mobile bottom Drawer (or as a
 * page of the drawer it sits in).
 * Read this instead of a separate `useIsMobile()` when building custom popover
 * content, so the content never disagrees with the root it is rendered in.
 */
function usePopoverIsMobile() {
  return usePopoverContext().isMobile
}

function Popover({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: PopoverPrimitive.Root.Props) {
  const isMobile = useIsMobile()
  const isControlled = controlledOpen !== undefined
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen)
  const currentOpen = isControlled ? Boolean(controlledOpen) : uncontrolledOpen

  const handleOpenChange = React.useCallback(
    (next: boolean, eventDetails?: unknown) => {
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

  const page = useDrawerPage({
    enabled: isMobile,
    open: currentOpen,
    onOpenChange: handleOpenChange,
  })
  const ctxValue = React.useMemo(() => ({ isMobile, page }), [isMobile, page])

  if (page) {
    return (
      <PopoverContext.Provider value={ctxValue}>
        {children as React.ReactNode}
      </PopoverContext.Provider>
    )
  }

  if (isMobile) {
    return (
      <PopoverContext.Provider value={ctxValue}>
        <Drawer
          open={currentOpen}
          onOpenChange={handleOpenChange}
          swipeDirection="down"
          showSwipeHandle
        >
          {children}
        </Drawer>
      </PopoverContext.Provider>
    )
  }

  return (
    <PopoverContext.Provider value={ctxValue}>
      <PopoverPrimitive.Root
        data-slot="popover"
        open={currentOpen}
        onOpenChange={handleOpenChange}
        {...props}
      >
        {children}
      </PopoverPrimitive.Root>
    </PopoverContext.Provider>
  )
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  const { isMobile, page } = usePopoverContext()
  if (page) {
    const { handle, payload, openOnHover, delay, closeDelay, ...triggerProps } = props
    return (
      <DrawerPageTrigger
        data-slot="popover-trigger"
        page={page}
        {...(triggerProps as Omit<React.ComponentProps<typeof DrawerPageTrigger>, "page">)}
      />
    )
  }
  if (isMobile) {
    return (
      <DrawerTrigger
        data-slot="popover-trigger"
        {...(props as React.ComponentProps<typeof DrawerTrigger>)}
      />
    )
  }
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverClose({ ...props }: PopoverPrimitive.Close.Props) {
  const { isMobile, page } = usePopoverContext()
  if (page) {
    const { onClick, ...closeProps } = props as ButtonPrimitive.Props
    return (
      <ButtonPrimitive
        data-slot="popover-close"
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) page.close()
        }}
        {...closeProps}
      />
    )
  }
  if (isMobile) {
    return (
      <DrawerClose
        data-slot="popover-close"
        {...(props as React.ComponentProps<typeof DrawerClose>)}
      />
    )
  }
  return <PopoverPrimitive.Close data-slot="popover-close" {...props} />
}

export interface PopoverContentProps
  extends Omit<PopoverPrimitive.Popup.Props, "title">,
    Pick<
      PopoverPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset"
    > {
  /**
   * Optional accessible sheet title for mobile drawer viewports when no `<PopoverTitle>` is rendered.
   */
  mobileTitle?: React.ReactNode
  /**
   * Apple 27 Liquid Glass surface. `false` renders the same surface opaque
   * (Tinted-end colors at 100% opacity, no refraction).
   * @default true
   */
  glass?: boolean
}

function PopoverContent(props: React.ComponentProps<typeof PopoverContentImpl>) {
  // The component's own settings reach everything it renders (parts, children, overlays)
  return (
    <LiquidGlassConfig
      glass={props.glass}
    >
      <PopoverContentImpl {...props} />
    </LiquidGlassConfig>
  )
}

function PopoverContentImpl({
  className,
  align = "center",
  alignOffset = 0,
  side = "bottom",
  sideOffset = 8,
  mobileTitle,
  children,
  glass: glassProp,
  ...props
}: PopoverContentProps) {
  const reduceMotion = useLiquidReducedMotion()
  const portalProps = useLiquidGlassPortalProps()
  const glass = useInheritedGlass(glassProp)
  const { isMobile, page } = usePopoverContext()

  if (page) {
    // The page has no surface of its own: `className` styles the floating one
    const { render, style, initialFocus, finalFocus, ...pageProps } = props
    return (
      <DrawerPage
        data-slot="popover-content"
        page={page}
        title={mobileTitle}
        {...(pageProps as React.ComponentProps<"div">)}
      >
        <div className="relative flex min-h-0 flex-1 flex-col gap-3.5 overflow-x-hidden overflow-y-auto px-5 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </DrawerPage>
    )
  }

  if (isMobile) {
    return (
      <DrawerContent
        data-slot="popover-content"
        glass={glass}
        backdrop={<LiquidSurfaceBackdrop size="medium" radius={32} bezel={24} openBottom />}
        className={cn(
          // Apple iOS 27 Edge-to-Edge Liquid Glass Bottom Sheet (Popovers adapt to Sheet on compact iPhone viewports)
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
        {...(props as React.ComponentProps<typeof DrawerContent>)}
      >
        {mobileTitle ? (
          <DrawerHeader className="items-center px-5 pt-3 pb-1 text-center">
            <DrawerTitle className="font-heading text-[18px] leading-snug font-semibold tracking-[-0.015em] text-foreground">
              {mobileTitle}
            </DrawerTitle>
          </DrawerHeader>
        ) : null}
        <div className="relative flex flex-col gap-3.5 overflow-x-hidden overflow-y-auto px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </DrawerContent>
    )
  }

  return (
    <PopoverPrimitive.Portal {...portalProps}>
      <PopoverPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50 outline-none"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            // Apple macOS 27 Floating Liquid Glass Popover (r=20px, true optical bezel refraction)
            "relative isolate z-50 flex w-80 max-w-[calc(100vw-2rem)] origin-(--transform-origin) flex-col gap-3 rounded-[20px] p-4 text-[13px] text-neutral-900 outline-none",
            "shadow-[0_18px_46px_-8px_rgba(0,0,0,0.22),0_4px_14px_-2px_rgba(0,0,0,0.08),0_0_0_0.5px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.92),inset_0_-0.5px_0_rgba(255,255,255,0.35)]",
            "dark:text-white dark:shadow-[0_20px_52px_-8px_rgba(0,0,0,0.62),0_0_0_0.5px_rgba(255,255,255,0.16),inset_0_1px_0_rgba(255,255,255,0.22),inset_0_-0.5px_0_rgba(255,255,255,0.06)]",
            "duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] data-starting-style:opacity-0 data-ending-style:opacity-0",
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
          <LiquidSurfaceBackdrop radius={20} bezel={18} size="menu" />
          <OverGlass opaque={!glass}>{children}</OverGlass>
          </LiquidOpaqueSurface>
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  )
}

function isPopoverTitleNode(node: React.ReactNode): boolean {
  if (!React.isValidElement(node)) return false
  const type = node.type as { displayName?: string; name?: string } | string
  if (type === PopoverTitle) return true
  if (typeof type === "function" || typeof type === "object") {
    const name = type?.displayName ?? type?.name
    if (name && /Title$/.test(name)) return true
  }
  return false
}

function PopoverHeader({
  className,
  leading,
  trailing,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  leading?: React.ReactNode
  trailing?: React.ReactNode
}) {
  const { isMobile, page } = usePopoverContext()
  const drawerPage = useDrawerPageContext()

  if (page) {
    // Takes the place of the page's navigation bar, above the scrolling content
    return drawerPage?.barSlot
      ? createPortal(
          <DrawerPageHeader
            data-slot="popover-header"
            leading={leading}
            trailing={trailing}
            className={className}
            {...props}
          >
            {children}
          </DrawerPageHeader>,
          drawerPage.barSlot
        )
      : null
  }

  if (isMobile) {
    return (
      <DrawerHeader
        data-slot="popover-header"
        leading={leading}
        trailing={trailing}
        className={cn("w-full items-center gap-1 p-0 text-center", className)}
        {...props}
      >
        {children}
      </DrawerHeader>
    )
  }

  if (leading !== undefined || trailing !== undefined) {
    const childArray = React.Children.toArray(children)
    const explicitTitles = childArray.filter(isPopoverTitleNode)
    const titleNodes =
      explicitTitles.length > 0 ? explicitTitles : childArray.slice(0, 1)
    const restNodes =
      explicitTitles.length > 0
        ? childArray.filter((child) => !isPopoverTitleNode(child))
        : childArray.slice(1)

    return (
      <div
        data-slot="popover-header"
        className={cn("flex w-full flex-col gap-1 text-start", className)}
        {...props}
      >
        <div className="flex min-h-6 w-full items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {leading}
            {titleNodes}
          </div>
          {trailing != null ? (
            <div className="flex shrink-0 items-center">{trailing}</div>
          ) : null}
        </div>
        {restNodes}
      </div>
    )
  }

  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 text-start", className)}
      {...props}
    >
      {children}
    </div>
  )
}

function PopoverTitle({ className, ...props }: PopoverPrimitive.Title.Props) {
  const { isMobile } = usePopoverContext()

  if (isMobile) {
    return (
      <DrawerTitle
        data-slot="popover-title"
        className={cn(
          "m-0 font-heading text-[18px] leading-[1.25] font-semibold tracking-[-0.015em] text-foreground",
          className
        )}
        {...(props as React.ComponentProps<typeof DrawerTitle>)}
      />
    )
  }

  return (
    <PopoverPrimitive.Title
      data-slot="popover-title"
      className={cn(
        "m-0 font-heading text-[14px] leading-snug font-semibold tracking-[-0.01em] text-foreground",
        className
      )}
      {...props}
    />
  )
}
PopoverTitle.displayName = "PopoverTitle"

function PopoverDescription({
  className,
  ...props
}: PopoverPrimitive.Description.Props) {
  const { isMobile } = usePopoverContext()

  if (isMobile) {
    return (
      <DrawerDescription
        data-slot="popover-description"
        className={cn(
          "text-[15px] leading-relaxed text-muted-foreground",
          className
        )}
        {...(props as React.ComponentProps<typeof DrawerDescription>)}
      />
    )
  }

  return (
    <PopoverPrimitive.Description
      data-slot="popover-description"
      className={cn(
        "text-[12.5px] leading-relaxed text-muted-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  usePopoverIsMobile,
}
