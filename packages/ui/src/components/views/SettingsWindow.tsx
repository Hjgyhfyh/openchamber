import React from 'react';
import { SettingsDialog } from './SettingsDialog';
import { SettingsView } from './SettingsView';

interface SettingsWindowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const SettingsWindow: React.FC<SettingsWindowProps> = ({ open, onOpenChange }) => {
  return (
    <SettingsDialog open={open} onOpenChange={onOpenChange}>
      <SettingsView onClose={() => onOpenChange(false)} isWindowed />
    </SettingsDialog>
  );
};
