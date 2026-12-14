// Canonical dialog and tab surfaces, the second half of the component system (the first is ./kit.tsx). Same rules: behaviour from
// `@base-ui/react`, appearance from ./kit.css, no raw form controls. The dialog is an opaque graphite surface; its geometry is
// concentric: panel radius − panel padding − 1 px border = the radius of every field and button row inside (see kit.css `.k-dialog`).
import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { IconButton } from './kit';
import { tr } from '../../i18n';

// ---- Dialog ------------------------------------------------------------------------------------------------------------------------------------

export function Dialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>{children}</DialogPrimitive.Root>;
}

export function DialogContent({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop data-slot="dialog-backdrop" className="k-backdrop" />
      <DialogPrimitive.Popup data-slot="dialog-content" className={cn('k-dialog', className)}>{children}</DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  );
}

/** Title row: the title on the left, the close button on the right, both centred on one 32 px line. */
export function DialogHeader({ children }: { children: ReactNode }) {
  return (
    <div className="k-dialog-head" data-slot="dialog-header">
      {children}
      <DialogPrimitive.Close render={<IconButton icon="close" label={tr('Close')} noTip size="icon-sm" />} />
    </div>
  );
}

export function DialogTitle({ children }: { children: ReactNode }) {
  return <DialogPrimitive.Title className="k-dialog-title">{children}</DialogPrimitive.Title>;
}

export function DialogBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('k-dialog-body', className)} data-slot="dialog-body">{children}</div>;
}

export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="k-dialog-foot" data-slot="dialog-footer">{children}</div>;
}

// ---- Tabs --------------------------------------------------------------------------------------------------------------------------------------

export function Tabs({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: ReactNode }) {
  return <TabsPrimitive.Root value={value} onValueChange={(v) => onValueChange(String(v))}>{children}</TabsPrimitive.Root>;
}

export function TabsList({ className, ...p }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn('k-tabs', className)} {...p} />;
}

export function TabsTrigger({ className, ...p }: ComponentProps<typeof TabsPrimitive.Tab>) {
  return <TabsPrimitive.Tab data-slot="tabs-trigger" className={cn('k-tab', className)} {...p} />;
}
