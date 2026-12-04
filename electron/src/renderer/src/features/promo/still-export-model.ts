/** Mirrors STILL_TEMPLATES in main/promo-still.ts (a main test checks). */
export const STILL_TEMPLATES = ['thumbnail', 'poster', 'square'] as const;
export type StillTemplate = (typeof STILL_TEMPLATES)[number];
/** Mirrors the limits parseStillInput enforces in main (a main test checks). */
export const STILL_LIMITS = { title: 80, subtitle: 140, badge: 24 } as const;
