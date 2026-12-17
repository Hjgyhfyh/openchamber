import React from 'react';
import { cn } from '@/lib/utils';

type ColumnProps = React.ComponentPropsWithRef<'div'> & {
    pinned?: boolean;
    sessionId?: string | null;
    working?: boolean;
};

export function ChatColumn({ pinned, sessionId, working, ...props }: ColumnProps) {
    return (
        <div
            {...props}
            data-chat-column={pinned ? 'pinned' : 'main'}
            data-chat-session-id={pinned ? sessionId ?? undefined : undefined}
            data-chat-working={pinned && working ? 'true' : undefined}
            className="flex h-full min-h-0"
        />
    );
}

export function ChatBody(props: React.ComponentPropsWithRef<'div'>) {
    return <div {...props} data-composer-bound data-theme-part="chat" className="relative flex min-w-0 flex-1 flex-col h-full" />;
}

interface PlacementProps {
    ref?: React.Ref<HTMLDivElement>;
    floating?: boolean;
    notice?: boolean;
    expanded?: boolean;
    centered?: boolean;
    children: React.ReactNode;
}

export function ComposerPlacement({ ref, floating, notice, expanded, centered, children }: PlacementProps) {
    return (
        <div
            ref={ref}
            data-composer-slot={floating ? 'floating' : 'flow'}
            className={cn(
                'z-10 flex min-h-0',
                notice && 'flex-col',
                floating
                    ? 'absolute inset-x-0 bottom-0'
                    : 'relative',
                expanded
                    ? 'flex-1 min-h-0'
                    : centered && 'flex-1 items-center justify-center pb-[6vh]'
            )}
        >
            {children}
        </div>
    );
}
