import React from 'react';
import { cn } from '@/lib/utils';
import { ThemeBackdrop } from './ThemeBackdrop';

interface MainLayoutProps {
    titlebar: React.ReactNode;
    sidebar: React.ReactNode;
    header: React.ReactNode;
    children: React.ReactNode;
    right: React.ReactNode;
    rail: React.ReactNode;
    settings: React.ReactNode;
    left?: React.ReactNode;
    bottom?: React.ReactNode;
    overlays?: React.ReactNode;
    pages?: React.ReactNode;
    guests?: React.ReactNode;
    railAtBottom?: boolean;
    covered?: boolean;
    mainRef?: React.Ref<HTMLElement>;
    pinChatWidth?: React.Ref<HTMLDivElement>;
}

export function MainLayout({
    titlebar, sidebar, header, children, right, rail, settings, left, bottom, overlays,
    pages, guests, railAtBottom, covered, mainRef, pinChatWidth,
}: MainLayoutProps) {
    return (
        <div
            data-page-scroll-lock="true"
            className="main-content-safe-area relative flex h-[100dvh] bg-background"
        >
            {overlays}

            {titlebar}
            <div className="flex flex-1 overflow-hidden" data-page-scroll-lock="true">
                {sidebar}
                <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden" data-page-scroll-lock="true">
                    <ThemeBackdrop />
                    {header}
                    <div className={cn('relative flex flex-1 min-h-0 overflow-hidden', railAtBottom && 'flex-col')} data-page-scroll-lock="true">
                        <div className="relative flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden" data-page-scroll-lock="true">
                            <div className="relative flex flex-1 min-h-0 overflow-hidden" data-page-scroll-lock="true" data-workspace-row="true">
                                {left}
                                <div className="relative flex flex-1 min-h-0 min-w-0 overflow-hidden" data-page-scroll-lock="true" data-chat-area="true">
                                    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-workspace-chat="true">
                                        <main ref={mainRef} className="min-h-0 flex-1 overflow-hidden relative" data-page-scroll-lock="true">
                                            <div ref={pinChatWidth} className={cn('absolute inset-0', covered && 'invisible')}>
                                                {children}
                                            </div>
                                            {pages}
                                        </main>
                                        {bottom}
                                    </div>
                                    {right}
                                </div>
                            </div>
                        </div>
                        <div data-page-scroll-lock="true">
                            {rail}
                        </div>
                        {guests}
                    </div>
                </div>
            </div>

            {settings}
        </div>
    );
}
