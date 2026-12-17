import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from "@/components/icon/Icon";
import { cn } from '@/lib/utils';
const footerButtonClassName = 'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

type SessionActionsProps = {
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  settingsLabel: string;
  settingsHint: React.ReactNode;
  updateLabel: string;
  showRuntimeButtons?: boolean;
  showUpdateButton: boolean;
  children?: React.ReactNode;
};

export function SessionActions({
  onOpenSettings, onOpenUpdate, settingsLabel, settingsHint, updateLabel, showRuntimeButtons = true, showUpdateButton, children,
}: SessionActionsProps) {
  return (
    <div className="flex shrink-0 items-center justify-start gap-1 px-2.5 py-2">
      {showRuntimeButtons ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" onClick={onOpenSettings} className={footerButtonClassName} aria-label={settingsLabel}>
              <Icon name="settings-3" className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>{settingsHint}</TooltipContent>
        </Tooltip>
      ) : null}
      {showUpdateButton ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onOpenUpdate}
              className={cn(footerButtonClassName, 'text-[var(--status-info)] hover:bg-[var(--status-info-background)] hover:text-[var(--status-info)]')}
              aria-label={updateLabel}
            >
              <Icon name="download" className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}><p>{updateLabel}</p></TooltipContent>
        </Tooltip>
      ) : null}
      {showRuntimeButtons ? (
        children
      ) : null}
    </div>
  );
}
