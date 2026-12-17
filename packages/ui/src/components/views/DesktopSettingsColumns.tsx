import React from 'react';
import { cn } from '@/lib/utils';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';

export function DesktopSettingsColumns({ sidebar, children, useCanvas }: React.PropsWithChildren<{
  sidebar: React.ReactNode;
  useCanvas?: boolean;
}>) {
  return (
    <>
      <div
        className={cn(
          'relative flex h-full min-h-0 w-36 min-w-36 flex-col overflow-hidden border-e sm:w-64 sm:min-w-64',
          useCanvas ? 'bg-background' : 'bg-sidebar',
        )}
        style={{ borderColor: 'var(--interactive-border)' }}
      >
        <ErrorBoundary>{sidebar}</ErrorBoundary>
      </div>
      <div className="flex-1 overflow-hidden bg-background">
        {children}
      </div>
    </>
  );
}
