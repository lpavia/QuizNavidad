/** Mensaje del resultado según los aciertos (escala a partidas de menos de 5). */
export function resultMessage(score: number, total: number): string {
  if (total > 0 && score === total) return "¡Eres el alma de la fiesta! 🌟";
  const ratio = total > 0 ? score / total : 0;
  if (ratio >= 0.6) return "¡Muy bien, casi un experto navideño!";
  if (score > 0) return "¡Ponle más música a tu Navidad! 🎶";
  return "¡El Grinch estaría orgulloso! 😅";
}

export function scoreHeadline(score: number, total: number): string {
  return score === 0 ? `Acertaste 0 de ${total}` : `¡Acertaste ${score} de ${total}!`;
}

export function shareText(score: number, total: number): string {
  return `🎄 Acerté ${score} de ${total} en la Trivia Navideña. ¿Cuánto sabes tú de las letras de las canciones navideñas?`;
}

const BEST_KEY = "quiz-navidad:best";

export function readBest(): { score: number; total: number } | null {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { score?: unknown; total?: unknown };
    return typeof v.score === "number" && typeof v.total === "number"
      ? { score: v.score, total: v.total }
      : null;
  } catch {
    return null;
  }
}

/** Guarda la mejor puntuación (proporción). Devuelve true si es un nuevo récord. */
export function saveBest(score: number, total: number): boolean {
  try {
    const best = readBest();
    if (best && best.total > 0 && best.score / best.total >= score / total) return false;
    localStorage.setItem(BEST_KEY, JSON.stringify({ score, total }));
    return best !== null;
  } catch {
    return false;
  }
}
