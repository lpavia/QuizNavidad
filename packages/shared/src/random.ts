/** Generador de números aleatorios en [0, 1). */
export type Rng = () => number;

/** RNG basado en `crypto.getRandomValues` (Node y navegador). */
export const cryptoRng: Rng = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! / 2 ** 32;
};

/** RNG determinista (mulberry32) para pruebas. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Devuelve una copia barajada (Fisher–Yates). No modifica el arreglo original. */
export function shuffle<T>(items: readonly T[], rng: Rng = cryptoRng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Elige `n` elementos al azar priorizando grupos distintos (p. ej. canciones):
 * primero uno por grupo en orden aleatorio, luego un segundo por grupo, etc.
 */
export function pickDiverse<T>(
  items: readonly T[],
  n: number,
  groupOf: (item: T) => string,
  rng: Rng = cryptoRng,
): T[] {
  const groups = new Map<string, T[]>();
  for (const item of shuffle(items, rng)) {
    const key = groupOf(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  const buckets = [...groups.values()];
  const picked: T[] = [];
  for (let round = 0; picked.length < n; round++) {
    let tookAny = false;
    for (const bucket of buckets) {
      const item = bucket[round];
      if (item === undefined) continue;
      tookAny = true;
      picked.push(item);
      if (picked.length === n) break;
    }
    if (!tookAny) break;
  }
  return picked;
}

const ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Id corto aleatorio (alfanumérico). */
export function randomId(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
  return out;
}

/** `bytes` bytes aleatorios en hexadecimal. */
export function randomHex(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}
