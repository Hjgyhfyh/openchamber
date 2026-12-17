import React from 'react';
import { cn } from '@/lib/utils';
import { LAYOUT_ANIMATION_EASING } from '@/lib/layoutAnimation';
import { titlebarControlsWidthReaderRef } from './titlebarControlsWidth';

const headerStyle: React.CSSProperties & { '--padding-scale': string } = { '--padding-scale': '1' };

export function WorkspaceHeader({ ref, children }: React.ComponentPropsWithRef<'header'>) {
  return <header ref={ref} data-theme-part="header" className="header-safe-area relative z-10" style={headerStyle}>{children}</header>;
}

interface HeaderRowProps extends React.HTMLAttributes<HTMLDivElement> {
  inset: React.CSSProperties['width'];
  controlsWidth: React.CSSProperties['width'];
  duration: number;
  endControls?: boolean;
}

export function HeaderRow({ inset, controlsWidth, duration, endControls, className, children, ...props }: HeaderRowProps) {
  return (
    <div
      {...props}
      className={cn(
        'app-region-drag relative flex h-12 select-none items-center',
        endControls ? 'pe-0' : 'pe-2.5',
        className
      )}
    >
      <div
        aria-hidden
        className="shrink-0 self-stretch transition-[width] motion-reduce:transition-none"
        style={{ width: inset, transitionDuration: `${duration}ms`, transitionTimingFunction: LAYOUT_ANIMATION_EASING }}
      />
      <div
        ref={titlebarControlsWidthReaderRef}
        aria-hidden
        className="app-region-no-drag shrink-0 self-stretch transition-[width] motion-reduce:transition-none"
        style={{ width: controlsWidth, transitionDuration: `${duration}ms`, transitionTimingFunction: LAYOUT_ANIMATION_EASING }}
      />
      {children}
    </div>
  );
}
