import React from 'react';
import { cn } from '@/lib/utils';

type FormProps = React.ComponentPropsWithRef<'form'> & {
    isDesktopExpanded?: boolean;
    isMobileExpanded?: boolean;
    isMobile?: boolean;
};

export function ComposerForm({ isDesktopExpanded, isMobileExpanded, isMobile, ...props }: FormProps) {
    return (
        <form
            {...props}
            data-prompt-history-search-owner="true"
            className={cn(
                "relative w-full pt-0 pb-4",
                isDesktopExpanded && 'flex h-full min-h-0 flex-col pt-4',
                isMobileExpanded && 'flex h-full min-h-0 flex-col pt-2',
                isMobile && 'bottom-safe-area oc-mobile-composer'
            )}
        />
    );
}

export function DraftHeading({ className, children }: React.PropsWithChildren<{ className?: string }>) {
    return (
        <div className={cn('chat-input-column mb-7 text-center', className)}>
            <h1 className="text-balance text-2xl font-normal tracking-tight text-foreground md:text-3xl">{children}</h1>
        </div>
    );
}

export function ComposerColumn({ expanded, children }: React.PropsWithChildren<{ expanded?: boolean }>) {
    return <div className={cn('chat-input-column relative overflow-visible', expanded && 'flex flex-1 min-h-0 flex-col')}>{children}</div>;
}

type SurfaceProps = React.ComponentPropsWithRef<'div'> & { expanded?: boolean; dragging?: boolean };

export function ComposerSurface({ expanded, dragging, ...props }: SurfaceProps) {
    return (
        <div
            {...props}
            className={cn(
                "flex flex-col relative overflow-visible",
                expanded && 'flex-1 min-h-0',
                'oc-surface-floating oc-composer-surface',
                dragging ? "ring-2 ring-primary ring-offset-2" : 'oc-glass-floating oc-composer-sheen',
            )}
            data-theme-part="composer"
        />
    );
}
