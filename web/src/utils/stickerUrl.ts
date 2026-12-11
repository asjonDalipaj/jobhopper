const files = import.meta.glob<string>('../assets/stickers/*.webp', { eager: true, query: '?url', import: 'default' });

/** Hashed asset URL for a pose number (1 to 32). */
export function stickerUrl(pose: number): string {
  const url = files[`../assets/stickers/${String(pose).padStart(2, '0')}.webp`];
  if (!url) throw new RangeError(`no sticker ${pose}`);
  return url;
}
