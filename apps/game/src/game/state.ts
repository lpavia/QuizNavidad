import { pickDiverse, shuffle, type GameQuestion, type Rng } from "@quiz/shared";

export const QUESTIONS_PER_GAME = 5;

export type Phase = "start" | "playing" | "result";

export interface GameState {
  phase: Phase;
  questions: GameQuestion[];
  current: number;
  /** Dirección de la última navegación (para la animación de entrada). */
  direction: 1 | -1;
  answers: Record<string, string>;
  /** Pregunta en la que se usó la única pista de la partida. */
  hintQuestionId: string | null;
  score: number | null;
}

export type GameAction =
  | { type: "start"; questions: GameQuestion[] }
  | { type: "select"; questionId: string; optionId: string }
  | { type: "goto"; index: number }
  | { type: "next" }
  | { type: "prev" }
  | { type: "useHint"; questionId: string }
  | { type: "finish"; score: number }
  | { type: "home" };

export const initialState: GameState = {
  phase: "start",
  questions: [],
  current: 0,
  direction: 1,
  answers: {},
  hintQuestionId: null,
  score: null,
};

/**
 * Prepara una partida: hasta 5 preguntas al azar priorizando canciones
 * distintas, con las opciones barajadas de nuevo.
 */
export function prepareGame(
  pool: GameQuestion[],
  rng?: Rng,
  n = QUESTIONS_PER_GAME,
): GameQuestion[] {
  return pickDiverse(pool, n, (q) => `${q.song.title}|${q.song.artist}`, rng).map((q) => ({
    ...q,
    options: shuffle(q.options, rng),
  }));
}

export function allAnswered(state: GameState): boolean {
  return state.questions.length > 0 && state.questions.every((q) => state.answers[q.id]);
}

export function firstUnanswered(state: GameState): number {
  return state.questions.findIndex((q) => !state.answers[q.id]);
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "start":
      return { ...initialState, phase: "playing", questions: action.questions };

    case "select":
      if (state.phase !== "playing") return state;
      if (!state.questions.some((q) => q.id === action.questionId)) return state;
      return { ...state, answers: { ...state.answers, [action.questionId]: action.optionId } };

    case "goto": {
      if (state.phase !== "playing") return state;
      const index = Math.max(0, Math.min(action.index, state.questions.length - 1));
      if (index === state.current) return state;
      return { ...state, current: index, direction: index > state.current ? 1 : -1 };
    }

    case "next":
      return gameReducer(state, { type: "goto", index: state.current + 1 });

    case "prev":
      return gameReducer(state, { type: "goto", index: state.current - 1 });

    case "useHint":
      // Solo una pista por partida.
      if (state.phase !== "playing" || state.hintQuestionId) return state;
      return { ...state, hintQuestionId: action.questionId };

    case "finish":
      if (state.phase !== "playing" || !allAnswered(state)) return state;
      return { ...state, phase: "result", score: action.score };

    case "home":
      return initialState;
  }
}
