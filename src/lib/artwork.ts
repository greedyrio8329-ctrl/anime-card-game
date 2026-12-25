import manifest from "../../public/cards/manifest.json";

const availableArtwork = new Set<string>(manifest.available);

/**
 * Canon imagePath values stay unchanged. Only registered local files are
 * requested; all other cards deliberately use the print-style fallback.
 * Add a newly supplied PNG to public/cards/manifest.json to enable it.
 */
export function hasLocalArtwork(path: string): boolean {
  return availableArtwork.has(path);
}
