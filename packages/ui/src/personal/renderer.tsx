import React from 'react';
import { createRoot } from 'react-dom/client';
import { MainLayout } from '@/components/layout/MainLayout';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Bridge } from './types';
import { useMcpWorkspace } from './useMcpWorkspace';
import '../index.css';
import './renderer.css';

declare global { interface Window { personal: Bridge } }

export function DesktopWindow() {
  const workspace = useMcpWorkspace(window.personal);
  if ('loading' in workspace) return <p role="status">{workspace.loading}</p>;
  return <MainLayout {...workspace}/>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(
  <TooltipProvider delay={400} closeDelay={0} timeout={300}>
    <ErrorBoundary><DesktopWindow/></ErrorBoundary>
  </TooltipProvider>
);
