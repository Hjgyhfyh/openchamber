import React from 'react';
import { create } from 'zustand';
import { t } from '@/lib/i18n/personal-ru';
export { isRightToLeft } from '@/lib/i18n/runtime';
import type { useUIStore as fullStore } from '@/stores/useUIStore';

type Preferences = Pick<ReturnType<typeof fullStore.getState>,
  'sidebarWidth' | 'setSidebarWidth' | 'layoutAnimations' | 'alwaysShowScrollbars'>;

export const useUIStore = create<Preferences>(set => ({
  sidebarWidth: Number(localStorage.getItem('roblox.sidebarWidth')) || 280,
  setSidebarWidth: sidebarWidth => {
    localStorage.setItem('roblox.sidebarWidth', String(sidebarWidth));
    set({ sidebarWidth });
  },
  layoutAnimations: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  alwaysShowScrollbars: false,
}));

export function useI18n() { return { t, direction: 'ltr' as const }; }

function watchWidth(notify: () => void) {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}

const getWidth = () => window.innerWidth;

export function useCompactPanels(rightWidth: number) {
  const width = React.useSyncExternalStore(watchWidth, getWidth);
  const leftWidth = useUIStore(state => state.sidebarWidth);
  return width - leftWidth - Math.min(rightWidth, width * .3) < 424;
}
