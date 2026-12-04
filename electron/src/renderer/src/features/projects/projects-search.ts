/**
 * The Projects page's `?kind=` link: every feature's saved work lives on that one page, so a
 * feature links to `/projects?kind=…` instead of keeping its own Projects tab.
 */
export const LIBRARY_KINDS = [
  'dub',
  'stories',
  'audiobooks',
  'editor',
  'profiles',
  'transcripts',
  'history',
  'exports',
] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export interface ProjectsSearch {
  kind?: LibraryKind;
}

/** Keeps a known kind; anything else opens the whole library. */
export function parseProjectsSearch(search: Record<string, unknown>): ProjectsSearch {
  const kind = search.kind;
  return typeof kind === 'string' && (LIBRARY_KINDS as readonly string[]).includes(kind)
    ? { kind: kind as LibraryKind }
    : {};
}
