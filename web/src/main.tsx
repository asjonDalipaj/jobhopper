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
void entry.then(({ mount }) => mount(document.getElementById('root')!));
