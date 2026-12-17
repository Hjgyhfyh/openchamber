import React from 'react';
import { SessionActions } from './SessionActions';
import { useI18n } from '@/lib/i18n';
import { useDesktopRemoteHostActive } from '@/hooks/useDesktopRemoteHostActive';
import { DesktopInstanceMenu } from '@/components/desktop/DesktopInstanceMenu';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';

type Props = {
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  showRuntimeButtons?: boolean;
  showUpdateButton?: boolean;
};

export function SidebarFooter({
  onOpenSettings,
  onOpenUpdate,
  showRuntimeButtons = true,
  showUpdateButton = true,
}: Props): React.ReactNode {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const isDesktopRemote = useDesktopRemoteHostActive();

  if (!showRuntimeButtons && !showUpdateButton) {
    return null;
  }

  const updateLabel = isDesktopRemote ? t('sessions.sidebar.footer.actions.updateApp') : t('sessions.sidebar.footer.actions.update');

  const settingsLabel = t('sessions.sidebar.footer.actions.settings');
  return (
    <SessionActions
      onOpenSettings={onOpenSettings}
      onOpenUpdate={onOpenUpdate}
      showRuntimeButtons={showRuntimeButtons}
      showUpdateButton={showUpdateButton}
      settingsLabel={settingsLabel}
      settingsHint={<TooltipLabelWithShortcut label={settingsLabel} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('open_settings', shortcutOverrides), '')} />}
      updateLabel={updateLabel}
    >
      <DesktopInstanceMenu className="ms-auto inline-flex h-6 min-w-0 max-w-[12rem] items-center gap-1.5 rounded-md px-2 text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </SessionActions>
  );
}
