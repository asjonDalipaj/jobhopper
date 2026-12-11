import { resolveUi, UI_KEY } from './utils/uiChoice.ts';

/** Picks the UI before loading any of its code, so the other one never ships to the browser. */
function chosenUi() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(UI_KEY);
  } catch {
    /* storage blocked: fall back to the default */
  }
  const { ui, save } = resolveUi(window.location.search, saved);
  if (save) {
    try {
      localStorage.setItem(UI_KEY, ui);
    } catch {
      /* ignore */
    }
  }
  return ui;
}

const entry = chosenUi() === 'v1' ? import('./v1/entry.tsx') : import('./entry.tsx');
const root = document.getElementById('root');
if (root) {
  entry.then(({ mount }) => mount(root)).catch(() => {
    // A stale tab after a deploy or a dropped connection: say so instead of a blank page.
    root.innerHTML = '<p style="font:16px system-ui;padding:2rem">JobHopper could not load. <a href="">Reload</a></p>';
  });
}
