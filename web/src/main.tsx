import { lazy, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { listenForInstall } from './app/install.ts';
import { Router, type Door } from './app/router.tsx';
import { ToastHost } from './app/ToastHost.tsx';
import './ui/ui.css';

const doors: Door[] = [
  { path: '/', screen: lazy(() => import('./till/TillApp.tsx')) },
  { path: '/owner', screen: lazy(() => import('./owner/OwnerApp.tsx')) },
  { path: '/admin', screen: lazy(() => import('./admin/AdminApp.tsx')) },
];
if (import.meta.env.DEV)
  doors.push({ path: '/gallery', screen: lazy(() => import('./gallery/Gallery.tsx')) });

listenForInstall();
const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <ToastHost>
        <Router doors={doors} />
      </ToastHost>
    </StrictMode>,
  );
