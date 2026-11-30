// Genera public/data/questions.sample.json con preguntas FICTICIAS para desarrollo.
// Uso: npx tsx apps/game/scripts/make-sample-data.ts [--also-questions]
//   --also-questions  copia también el resultado en public/data/questions.json
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { toGameExport, type Database, type Question, type QuestionType } from "@quiz/shared";

const now = new Date().toISOString();

const samples: { song: [string, string]; type: QuestionType; text: string; options: string[] }[] = [
  {
    song: ["Parranda de Ejemplo", "Orquesta Demo"],
    type: "lugar",
    text: "¿A qué pueblo se va la parranda en Nochebuena?",
    options: ["Sabanalarga", "Ciénaga", "Mompox", "Lorica"],
  },
  {
    song: ["Parranda de Ejemplo", "Orquesta Demo"],
    type: "objeto",
    text: "¿Qué instrumento lleva el compadre a la fiesta?",
    options: ["Acordeón", "Guacharaca", "Maracas", "Tambora"],
  },
  {
    song: ["Diciembre de Prueba", "Conjunto Muestra"],
    type: "persona",
    text: "¿A quién extraña el cantante en diciembre?",
    options: ["Rosita", "Carmencita", "Juanita", "Lupita"],
  },
  {
    song: ["Diciembre de Prueba", "Conjunto Muestra"],
    type: "completar",
    text: "Completa la letra: «Llegó diciembre con su ___»",
    options: ["alegría", "brisa", "parranda", "luz"],
  },
  {
    song: ["Buñuelo Ficticio", "Los del Ejemplo"],
    type: "objeto",
    text: "¿Qué comida no puede faltar en la mesa según la canción?",
    options: ["Natilla", "Tamales", "Hallacas", "Pernil"],
  },
  {
    song: ["Buñuelo Ficticio", "Los del Ejemplo"],
    type: "lugar",
    text: "¿Dónde se reúne la familia a cantar?",
    options: ["En el patio", "En la terraza", "En la cocina", "En la sala"],
  },
  {
    song: ["Año Nuevo Simulado", "Trío Prueba"],
    type: "objeto",
    text: "¿Qué se come a las doce para pedir deseos?",
    options: ["Uvas", "Lentejas", "Dátiles", "Ciruelas"],
  },
  {
    song: ["Año Nuevo Simulado", "Trío Prueba"],
    type: "persona",
    text: "¿Con quién baila el protagonista al llegar el año nuevo?",
    options: ["Su abuela", "Su madrina", "Su tía", "Su vecina"],
  },
  {
    song: ["Aguinaldo de Muestra", "Coro Demo"],
    type: "completar",
    text: "Completa la letra: «Vamos todos con el ___»",
    options: ["aguinaldo", "pesebre", "farol", "villano"],
  },
  {
    song: ["Aguinaldo de Muestra", "Coro Demo"],
    type: "lugar",
    text: "¿De qué isla viene el aguinaldo?",
    options: ["Borinquen", "Cuba", "Margarita", "Aruba"],
  },
];

const songs = new Map<string, Database["songs"][number]>();
const questions: Question[] = samples.map((s) => {
  const key = s.song.join("|");
  if (!songs.has(key)) {
    songs.set(key, {
      id: randomUUID(),
      title: s.song[0],
      artist: s.song[1],
      lyricsSource: null,
      lyricsStatus: "pending",
      inPlaylist: false,
      createdAt: now,
      updatedAt: now,
    });
  }
  const song = songs.get(key)!;
  const options = s.options.map((text, i) => ({ id: `o${i}`, text }));
  return {
    id: randomUUID(),
    songId: song.id,
    songTitle: song.title,
    songArtist: song.artist,
    type: s.type,
    text: s.text,
    options,
    correctOptionId: "o0", // la primera opción es la correcta en estos ejemplos
    excerpt: "(ejemplo)",
    published: true,
    origin: "manual",
    createdAt: now,
    updatedAt: now,
  };
});

const db: Database = {
  schemaVersion: 1,
  playlist: { url: "https://example.com" },
  songs: [...songs.values()],
  questions,
};

const exp = await toGameExport(db);
const dir = path.join(import.meta.dirname, "..", "public", "data");
const json = JSON.stringify(exp, null, 2) + "\n";
fs.writeFileSync(path.join(dir, "questions.sample.json"), json);
console.log(
  `✓ questions.sample.json: ${exp.questions.length} preguntas de ejemplo (la correcta es la que empieza la lista en este script).`,
);
if (process.argv.includes("--also-questions")) {
  fs.writeFileSync(path.join(dir, "questions.json"), json);
  console.log("✓ copiado también a questions.json");
}
