import React from 'react';
import { cn } from '@/lib/utils';

interface PanelProps {
  zone: 'left' | 'right' | 'bottom';
  isVertical?: boolean;
  center?: boolean;
  isOpen: boolean;
}

export function DockedPanel({ ref, size, style, zone, isVertical, center, isOpen, children }: React.PropsWithChildren<PanelProps & {
  ref?: React.Ref<HTMLElement>;
  size: number;
  style: React.CSSProperties;
}>) {
  return (
    <aside
      ref={ref}
      data-context-panel="true" data-theme-part="context-panel"
      data-context-zone={zone}
      data-right-slot={zone === 'right' ? '' : undefined}
      data-context-panel-open={isOpen ? 'true' : 'false'}
      data-zone-size={size}
      data-zone-axis={center ? undefined : isVertical ? 'height' : 'width'}
      tabIndex={-1}
      className={cn(
        // external: https://developer.mozilla.org/en-US/docs/Web/CSS/overflow A hidden axis also makes clip on the other axis compute to hidden.
        'flex min-h-0 flex-col overflow-clip', center && 'bg-background',
        'isolate',
        center ? 'relative min-h-0 w-full flex-1' : isVertical ? 'relative w-full flex-shrink-0' : 'relative h-full flex-shrink-0',
        center ? null : isVertical ? 'transition-[height]' : 'transition-[width]',
        'motion-reduce:transition-none',
      )}
      style={style}
    >
      {children}
    </aside>
  );
}

export function PanelCard({
  zone, center, isVertical, gutter, leftZoneShown, rightSlotFilled, isOpen, contentHidden, ...props
}: PanelProps & React.ComponentPropsWithRef<'div'> & {
  gutter?: string;
  leftZoneShown?: boolean;
  rightSlotFilled?: boolean;
  contentHidden?: boolean;
}) {
  return (
    <div
      {...props}
      data-zone-card=""
      className={cn(
        'relative z-10 flex min-h-0 shrink-0 flex-col motion-reduce:transition-none',
        center ? 'mb-2' : gutter,
        zone === 'bottom' && (leftZoneShown ? 'ms-0' : 'ms-2'),
        zone === 'bottom' && (rightSlotFilled ? 'me-0' : 'me-1.5'),
        isVertical ? null : 'h-[calc(100%-0.5rem)]',
        'oc-panel-edge overflow-hidden rounded-[calc(10px*var(--oc-corners,1))] bg-background',
        isVertical ? 'transition-[height,opacity]' : 'transition-[width,opacity,margin-inline-start]',
        !isOpen && 'opacity-0',
        contentHidden && 'pointer-events-none select-none'
      )}
    />
  );
}
