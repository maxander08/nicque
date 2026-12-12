// Nicque's thin composition layer over the Liquid Glass UI components (src/components/ui/*).
// One place that fixes the product's button vocabulary so every surface uses the same sizes, variants and tooltip behaviour:
//   primary    → <GButton variant="default">     light capsule, dark label (the one main action on a surface)
//   secondary  → <GButton variant="secondary">   glass capsule
//   ghost icon → <GIconButton>                    toolbar / header icon buttons, always with a tooltip + aria-label
//   destructive→ <GButton variant="destructive"> red label, never the default focus
import type { ReactElement, ReactNode } from 'react';
import { cn } from 'cn';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '../icons';

export function Tip({ label, side = 'bottom', children }: { label: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} sideOffset={8}>{label}</TooltipContent>
    </Tooltip>
  );
}

// Material rule: secondary / destructive = clear glass; primary (solid light capsule) and ghost (flat) are NOT glass — the library's
// prominent glass adds an accent-coloured drop shadow, which has no place in a neutral black/grey interface.
export function GButton({ variant = 'secondary', className, glass, ...p }: ButtonProps) {
  return <Button variant={variant} glass={glass ?? (variant === 'default' || variant === 'ghost' || variant === 'link' ? false : true)} className={cn('shrink-0', variant === 'default' && 'text-black!', className)} {...p} />;
}

export interface GIconButtonProps extends Omit<ButtonProps, 'children'> {
  icon: string;
  /** Accessible name AND tooltip text. */
  label: string;
  tip?: ReactNode;
  on?: boolean;
  iconSize?: number;
}

/** Icon-only glass button: 32 px on desktop, 44 px on touch (library `icon` size), tooltip + accessible name always present. */
export function GIconButton({ icon, label, tip, on, iconSize = 16, className, variant = 'ghost', ...p }: GIconButtonProps) {
  const btn = (
    <GButton variant={variant} size="icon" aria-label={label} aria-pressed={on === undefined ? undefined : on} data-on={on ? 'true' : undefined}
      className={cn('gl-tb', className)} {...p}>
      <Icon name={icon} size={iconSize} />
    </GButton>
  );
  return <Tip label={tip ?? label}>{btn}</Tip>;
}
