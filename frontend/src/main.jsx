import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { registerChunkErrorListeners } from '@core/utils/lazyWithRetry';

registerChunkErrorListeners();

const initialPath = window.location.pathname.toLowerCase();
const isInitialAdminRoute = initialPath === '/admin' || initialPath.startsWith('/admin/');
document.documentElement.classList.toggle('no-mobile-zoom', !isInitialAdminRoute);

const shouldBlockMobileZoom = () =>
  document.documentElement.classList.contains('no-mobile-zoom');

const isInsideMap = (target) =>
  target instanceof Element && Boolean(target.closest('.gm-style'));

// Prevent multi-finger pinch-zoom on mobile (iOS Safari ignores user-scalable=no)
for (const touchEvent of ['touchstart', 'touchmove']) {
  document.addEventListener(
    touchEvent,
    (event) => {
      if (shouldBlockMobileZoom() && event.touches.length > 1 && !isInsideMap(event.target)) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
}

for (const gestureEvent of ['gesturestart', 'gesturechange']) {
  document.addEventListener(
    gestureEvent,
    (event) => {
      if (shouldBlockMobileZoom()) {
        event.preventDefault();
      }
    },
    { passive: false },
  );
}

// Prevent mouse-wheel from changing values in focused number inputs
document.addEventListener(
  'wheel',
  (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.type === 'number' &&
      document.activeElement === target
    ) {
      event.preventDefault();
    }
  },
  { passive: false },
);

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
