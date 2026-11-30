import { describe, expect, it } from "vitest";
import { hashAnswer, seededRng, type GameExport, type GameQuestion } from "@quiz/shared";
import { computeScore, loadGameData, parseGameData, DataError } from "./data";
import { resultMessage } from "./messages";
import { allAnswered, gameReducer, initialState, prepareGame, type GameState } from "./state";

const SALT = "sal-de-prueba";

async function makeQuestion(i: number, song = `Canción ${i}`): Promise<GameQuestion> {
  const id = `q${i}`;
  return {
    id,
    type: "lugar",
    text: `Pregunta ${i}`,
    options: [
      { id: `${id}a`, text: "Correcta" },
      { id: `${id}b`, text: "Incorrecta 1" },
      { id: `${id}c`, text: "Incorrecta 2" },
    ],
    answerHash: await hashAnswer(SALT, id, `${id}a`),
    song: { title: song, artist: "Artista" },
  };
}

async function makeExport(n: number): Promise<GameExport> {
  return {
    format: "quiz-navidad",
    kind: "game",
    version: 1,
    exportedAt: new Date().toISOString(),
    salt: SALT,
    questions: await Promise.all(Array.from({ length: n }, (_, i) => makeQuestion(i))),
  };
}

function playing(questions: GameQuestion[]): GameState {
  return gameReducer(initialState, { type: "start", questions });
}

describe("prepareGame", () => {
  it("elige 5 preguntas de canciones distintas cuando es posible", async () => {
    const pool = [
      ...(await Promise.all([0, 1, 2].map((i) => makeQuestion(i, "Misma")))),
      ...(await Promise.all([3, 4, 5, 6, 7].map((i) => makeQuestion(i)))),
    ];
    for (let seed = 0; seed < 10; seed++) {
      const picked = prepareGame(pool, seededRng(seed));
      expect(picked).toHaveLength(5);
      expect(new Set(picked.map((q) => q.song.title)).size).toBe(5);
    }
  });

  it("usa todas si hay menos de 5", async () => {
    const pool = await Promise.all([0, 1, 2].map((i) => makeQuestion(i)));
    expect(prepareGame(pool, seededRng(1))).toHaveLength(3);
  });
});

describe("gameReducer", () => {
  it("navega dentro de los límites y recuerda la dirección", async () => {
    let s = playing((await makeExport(5)).questions);
    s = gameReducer(s, { type: "prev" });
    expect(s.current).toBe(0);
    s = gameReducer(s, { type: "next" });
    expect(s).toMatchObject({ current: 1, direction: 1 });
    s = gameReducer(s, { type: "goto", index: 99 });
    expect(s.current).toBe(4);
    s = gameReducer(s, { type: "prev" });
    expect(s).toMatchObject({ current: 3, direction: -1 });
  });

  it("permite cambiar respuestas y solo termina con todas respondidas", async () => {
    const qs = (await makeExport(2)).questions;
    let s = playing(qs);
    s = gameReducer(s, { type: "select", questionId: "q0", optionId: "q0b" });
    s = gameReducer(s, { type: "select", questionId: "q0", optionId: "q0a" });
    expect(s.answers.q0).toBe("q0a");
    expect(gameReducer(s, { type: "finish", score: 1 }).phase).toBe("playing");
    s = gameReducer(s, { type: "select", questionId: "q1", optionId: "q1c" });
    expect(allAnswered(s)).toBe(true);
    expect(gameReducer(s, { type: "finish", score: 1 })).toMatchObject({
      phase: "result",
      score: 1,
    });
  });

  it("solo hay una pista por partida", async () => {
    let s = playing((await makeExport(3)).questions);
    s = gameReducer(s, { type: "useHint", questionId: "q1" });
    s = gameReducer(s, { type: "useHint", questionId: "q2" });
    expect(s.hintQuestionId).toBe("q1");
    // Una partida nueva devuelve la pista
    s = gameReducer(s, { type: "start", questions: s.questions });
    expect(s.hintQuestionId).toBeNull();
  });
});

describe("puntuación y datos", () => {
  it("cuenta aciertos por hash", async () => {
    const qs = (await makeExport(3)).questions;
    expect(await computeScore(SALT, qs, { q0: "q0a", q1: "q1b", q2: "q2a" })).toBe(2);
    expect(await computeScore("otra-sal", qs, { q0: "q0a" })).toBe(0);
  });

  it("valida el archivo y rechaza la exportación completa o vacía", async () => {
    const one = await makeExport(1);
    const none = await makeExport(0);
    expect(parseGameData(one).questions).toHaveLength(1);
    expect(() => parseGameData({ ...one, kind: "full" })).toThrow(DataError);
    expect(() => parseGameData(none)).toThrow("Todavía no hay preguntas publicadas.");
  });

  it("informa errores de red y HTTP", async () => {
    const offline = (async () => {
      throw new TypeError("offline");
    }) as typeof fetch;
    await expect(loadGameData("/x", offline)).rejects.toThrow("conexión");
    const missing = (async () => new Response("", { status: 404 })) as typeof fetch;
    await expect(loadGameData("/x", missing)).rejects.toThrow("HTTP 404");
  });

  it("mensajes según el resultado", () => {
    expect(resultMessage(5, 5)).toContain("alma de la fiesta");
    expect(resultMessage(3, 5)).toContain("experto");
    expect(resultMessage(1, 5)).toContain("música");
    expect(resultMessage(0, 5)).toContain("Grinch");
  });
});
