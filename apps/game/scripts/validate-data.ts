// Valida apps/game/public/data/questions.json antes de publicar.
// Uso: npm run validate:game-data [-- ruta/al/archivo.json]
import fs from "node:fs";
import path from "node:path";
import { GameExportSchema, formatZodError } from "@quiz/shared";

const file = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "..", "public", "data", "questions.json"),
);

function fail(lines: string[]): never {
  console.error(`✗ ${path.relative(process.cwd(), file)}`);
  for (const l of lines) console.error(`  - ${l}`);
  process.exit(1);
}

let raw: unknown;
try {
  raw = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (err) {
  fail([`No se pudo leer el JSON: ${(err as Error).message}`]);
}

if ((raw as { kind?: string })?.kind === "full") {
  fail([
    "Este es una exportación completa (incluye respuestas y letras).",
    "Usa «Exportar para el juego» en Admin para generar questions.json.",
  ]);
}

const parsed = GameExportSchema.safeParse(raw);
if (!parsed.success) fail(formatZodError(parsed.error).slice(0, 20));

const data = parsed.data;
const problems: string[] = [];
const ids = new Set<string>();
for (const q of data.questions) {
  if (ids.has(q.id)) problems.push(`Pregunta repetida: ${q.id}`);
  ids.add(q.id);
  const optionIds = new Set(q.options.map((o) => o.id));
  if (optionIds.size !== q.options.length) problems.push(`Ids de opción repetidos en ${q.id}`);
}
if (data.questions.length === 0) problems.push("No hay preguntas: el juego mostrará un error.");
if (problems.length) fail(problems);

const songs = new Set(data.questions.map((q) => `${q.song.title}|${q.song.artist}`));
console.log(
  `✓ ${path.relative(process.cwd(), file)}: ${data.questions.length} preguntas de ${songs.size} canciones (exportado ${data.exportedAt}).`,
);
if (data.questions.length < 5) {
  console.warn(`⚠ Hay menos de 5 preguntas: cada partida tendrá ${data.questions.length}.`);
}
