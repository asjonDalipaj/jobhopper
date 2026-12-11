/**
 * Hopper stickers on cards: about one card in five, chosen by the job itself so a card keeps its
 * sticker when the list is sorted, filtered or paged. Poses are numbered 1 to 32 after the owner's
 * two sticker sheets (design/mocks/shared/crabs). Angry and crying poses are never used.
 */
export type Mood = 'strong' | 'fair' | 'weak' | 'applied';

export const MOODS: Record<Mood, readonly number[]> = {
  strong: [1, 6, 10, 15, 16, 17, 18, 19, 20, 24],
  fair: [4, 7, 8, 13, 26, 27, 29, 31],
  weak: [5, 11, 25, 30, 29, 23],
  applied: [18, 20, 24, 6, 10],
};

/** Crying (2, 21) and angry (12, 32): a card never glares or weeps at you. */
export const FORBIDDEN_POSES: readonly number[] = [2, 12, 21, 32];

export const STICKER_CHANCE = 0.2;
/** At least this many cards between two stickers, so they stay a surprise. */
export const MIN_GAP = 3;

/** FNV-1a: a small stable string hash. */
export function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function stickerPose(key: string, mood: Mood): number | null {
  const hash = hashString(key);
  if ((hash % 1000) / 1000 >= STICKER_CHANCE) return null;
  const pool = MOODS[mood];
  return pool[(hash >>> 10) % pool.length];
}

/** Drops stickers that sit closer than MIN_GAP cards to the previous kept one. */
export function thinStickers(poses: readonly (number | null)[]): (number | null)[] {
  let last = -Infinity;
  return poses.map((pose, index) => {
    if (pose === null || index - last < MIN_GAP) return null;
    last = index;
    return pose;
  });
}

/** The mood pool a card draws its sticker from. */
export function moodFor(verdict: string | null | undefined, applied: boolean): Mood {
  if (applied) return 'applied';
  return verdict === 'strong' || verdict === 'fair' || verdict === 'weak' ? verdict : 'weak';
}
