import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { SaveWarning } from './ui/SaveCare';
import './styles.css';
import './iphone.css';
import './ui/plain.css';
import './ui/simple.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
      <SaveWarning />
    </ErrorBoundary>
  </StrictMode>,
);
