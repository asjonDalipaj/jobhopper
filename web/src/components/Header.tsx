import React from 'react';
import { ThemeToggle } from './ThemeToggle';
import { uiHref } from '../utils/uiChoice';
import { stickerUrl } from '../utils/stickerUrl';

export const Header: React.FC = () => (
  <header className="flex items-center gap-4 border-b-2 border-line py-4 sm:py-5">
    <a href="./" className="flex items-center gap-2.5 font-display text-xl font-extrabold sm:text-2xl tracking-[-0.04em] text-ink">
      <img src={stickerUrl(1)} alt="" aria-hidden="true" className="h-auto w-11" />
      <span className="max-[339px]:sr-only">jobhopper</span>
    </a>
    <div className="ml-auto flex items-center gap-3">
      <a
        href={uiHref('v1', '')}
        // The address bar follows the filters in an effect, so read it when the link is used, not when it rendered.
        onClick={(event) => { event.currentTarget.href = uiHref('v1', window.location.search, 'score'); }}
        className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full border-2 border-line px-3 text-sm font-bold sm:px-4 text-ink-soft hover:text-ink"
      >
        <span className="sm:hidden">Classic</span><span className="hidden sm:inline">Classic view</span>
      </a>
      <ThemeToggle />
    </div>
  </header>
);
