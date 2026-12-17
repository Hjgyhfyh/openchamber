import React from 'react';
import { cn } from '@/lib/utils';

export function SessionSidebarContent({ mobileVariant, children }: React.PropsWithChildren<{ mobileVariant?: boolean }>) {
  return (
    <div
      className={cn(
        'relative flex h-full flex-col text-foreground overflow-x-hidden',
        mobileVariant ? '' : 'bg-transparent',
      )}
    >
      {children}
    </div>
  );
}
