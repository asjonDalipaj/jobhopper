import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { ThemeProvider } from '../theme.tsx';

/** v1: the classic board, frozen as it was before the redesign (bug fixes only). */
export function mount(root: HTMLElement): void {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </StrictMode>,
  );
}
