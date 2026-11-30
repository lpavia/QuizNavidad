/**
 * Hash de respuestas para el archivo del juego. Funciona en Node (≥ 20) y en
 * navegadores mediante Web Crypto.
 *
 * Es disuasorio, no seguridad criptográfica: con 3–4 opciones cualquiera puede
 * calcular el hash de cada una. Basta para que la respuesta no esté en claro.
 */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function hashAnswer(salt: string, questionId: string, optionId: string): Promise<string> {
  return sha256Hex(`${salt}:${questionId}:${optionId}`);
}

export async function isCorrectAnswer(
  salt: string,
  questionId: string,
  optionId: string,
  answerHash: string,
): Promise<boolean> {
  return (await hashAnswer(salt, questionId, optionId)) === answerHash;
}
