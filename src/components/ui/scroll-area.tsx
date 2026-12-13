"use client"

import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area"
import { cn } from "cn"

function ScrollArea({
  className,
  children,
  ...props
}: ScrollAreaPrimitive.Root.Props) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="scroll-area"
      className={cn("relative", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport
        data-slot="scroll-area-viewport"
        className="size-full rounded-[inherit] transition-[color,box-shadow] outline-none focus-visible:ring-3 focus-visible:ring-(--liquid-blue)/40"
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  )
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ScrollAreaPrimitive.Scrollbar.Props) {
  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        // macOS 27 / iOS 27 overlay scroller: hidden at rest, fades in while
        // scrolling or hovered, the thumb thickens on hover
        "group/scrollbar flex touch-none p-[2px] opacity-0 transition-opacity duration-500 select-none data-hovering:opacity-100 data-hovering:duration-150 data-scrolling:opacity-100 data-scrolling:duration-150 motion-reduce:transition-none",
        "data-horizontal:h-2.5 data-horizontal:flex-col data-vertical:h-full data-vertical:w-2.5 md:data-horizontal:h-3 md:data-vertical:w-3",
        className
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-black/40 transition-[transform,background-color] duration-150 dark:bg-white/45 group-data-vertical/scrollbar:origin-right rtl:group-data-vertical/scrollbar:origin-left group-data-vertical/scrollbar:scale-x-[0.6] group-data-horizontal/scrollbar:origin-bottom group-data-horizontal/scrollbar:scale-y-[0.6] group-hover/scrollbar:scale-100! group-hover/scrollbar:bg-black/55 dark:group-hover/scrollbar:bg-white/60"
      />
    </ScrollAreaPrimitive.Scrollbar>
  )
}

export { ScrollArea, ScrollBar }
