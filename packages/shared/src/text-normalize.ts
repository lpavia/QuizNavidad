/**
 * Normaliza texto para comparaciones tolerantes: sin tildes ni diacríticos,
 * minúsculas, sin puntuación y con espacios colapsados.
 *
 *   normalize("¡Feliz  Navidad, Tavín!") === "feliz navidad tavin"
 */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Indica si `needle` aparece dentro de `haystack` como secuencia de palabras
 * completas, tras normalizar ambos. "sol" no coincide con "soledad".
 */
export function containsNormalized(haystack: string, needle: string): boolean {
  const n = normalize(needle);
  if (!n) return false;
  return ` ${normalize(haystack)} `.includes(` ${n} `);
}

/** Clave de deduplicación de canciones: título + artista normalizados. */
export function songKey(title: string, artist: string): string {
  return `${normalize(title)}|${normalize(artist)}`;
}
