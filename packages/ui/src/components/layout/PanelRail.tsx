import React from 'react';
import { ScrollShadow, ScrollShadowBands } from '@/components/ui/ScrollShadow';
import { cn } from '@/lib/utils';

const RAIL_SCROLL_FADE_PX = 24;

interface PanelRailProps {
  ref?: React.Ref<HTMLElement>;
  label: string;
  horizontal?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function PanelRail({ ref, label, horizontal, footer, children }: PanelRailProps) {
  return (
    <nav
      ref={ref}
      aria-label={label}
      data-theme-part="icon-rail"
      data-rail-dock={horizontal ? 'bottom' : 'right'}
      className={cn(
        'flex flex-shrink-0 items-center gap-2',
        horizontal ? 'h-11 w-full flex-row pe-2' : 'h-full w-11 flex-col pb-2',
      )}
    >
      <div className={cn('relative flex flex-1', horizontal ? 'h-full min-w-0 flex-row' : 'min-h-0 w-full flex-col')}>
      <ScrollShadow
        surface="var(--background)"
        size={RAIL_SCROLL_FADE_PX}
        orientation={horizontal ? 'horizontal' : 'vertical'}
        className={cn(
          'scrollbar-none flex flex-1 items-center gap-2',
          horizontal
            ? 'h-full min-w-0 flex-row overflow-x-auto overflow-y-hidden ps-2'
            : 'min-h-0 w-full flex-col overflow-y-auto overflow-x-hidden pt-2',
        )}
      >
        {children}
      </ScrollShadow>
      <ScrollShadowBands surface="var(--background)" size={RAIL_SCROLL_FADE_PX} orientation={horizontal ? 'horizontal' : 'vertical'} />
      </div>
      {footer}
    </nav>
  );
}
