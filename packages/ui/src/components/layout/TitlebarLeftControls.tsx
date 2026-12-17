import React from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { isChatCoveredByPage, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getInlineStartSide, useI18n } from '@/lib/i18n';
import { WindowsWindowControls } from '@/components/desktop/WindowsWindowControls';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { invokeDesktop } from '@/lib/desktop';
import { useDesktopWindowControlsLayout } from '@/hooks/useDesktopWindowControlsLayout';
import { TitlebarActions } from './TitlebarActions';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';

const ICON_BUTTON_CLASS =
  'app-region-no-drag inline-flex h-6 w-6 items-center justify-center gap-2 rounded-md typography-ui-label font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors';

export const TitlebarLeftControls: React.FC = () => {
  const { t, locale, direction } = useI18n();
  const toggleSidebar = useUIStore((state) => state.toggleSidebar);
  const isSidebarOpen = useUIStore((state) => state.isSidebarOpen);
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);

  const toggleShortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_sidebar', shortcutOverrides));
  const handleNewSession = React.useCallback(() => {
    useUIStore.getState().closeMainSurfaces();
    useSessionUIStore.getState().openNewSessionDraft();
  }, []);
  const tabsShown = useUIStore((state) => state.sessionTabsEnabled && !isChatCoveredByPage(state));
  const { usesFramelessChrome, side: windowControlsSide } = useDesktopWindowControlsLayout();

  const handleOpenWindowsAppMenu = React.useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    void invokeDesktop('desktop_show_app_menu', {
      x: rect.left,
      y: rect.bottom,
      locale,
    }).catch((error) => {
      console.warn('[titlebar] failed to open app menu', error);
    });
  }, [locale]);

  const newLabel = t('sessions.sidebar.header.actions.newSession');
  return (
    <TitlebarActions
      isSidebarOpen={isSidebarOpen}
      toggleSidebar={toggleSidebar}
      handleNewSession={handleNewSession}
      sessionsLabel={t('header.actions.openSessionsAria')}
      toggleHint={t('header.actions.openSessionsWithShortcut', { shortcut: toggleShortcut })}
      newLabel={newLabel}
      newHint={<TooltipLabelWithShortcut label={newLabel} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('new_chat', shortcutOverrides), '')} />}
      tabsShown={tabsShown}
    >
      {usesFramelessChrome && windowControlsSide === getInlineStartSide(direction) ? (
        <WindowsWindowControls visible position={windowControlsSide} />
      ) : null}

      {usesFramelessChrome ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleOpenWindowsAppMenu}
              aria-label={t('header.actions.openAppMenuAria')}
              className={cn(ICON_BUTTON_CLASS, 'shrink-0')}
            >
              <Icon name="menu-2" className="h-4 w-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            <p>{t('header.actions.openAppMenu')}</p>
          </TooltipContent>
        </Tooltip>
      ) : null}
    </TitlebarActions>
  );
};
