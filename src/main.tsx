import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent accidental pinch / double-tap / trackpad zoom anywhere outside bill & receipt viewers.
if (typeof document !== 'undefined') {
  const isZoomAllowed = (target: EventTarget | null) =>
    target instanceof Element && Boolean(target.closest('.allow-zoom'));

  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1 && !isZoomAllowed(e.target)) {
        e.preventDefault();
      }
    },
    { passive: false },
  );

  document.addEventListener(
    'gesturestart',
    (e) => {
      if (!isZoomAllowed(e.target)) e.preventDefault();
    },
    { passive: false },
  );

  document.addEventListener(
    'wheel',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && !isZoomAllowed(e.target)) {
        e.preventDefault();
      }
    },
    { passive: false },
  );
}

createRoot(document.getElementById('root')!).render(<App />);
