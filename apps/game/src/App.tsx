import { useCallback, useEffect, useReducer, useState, useSyncExternalStore } from "react";
import type { GameExport } from "@quiz/shared";
import { QuestionScreen } from "./components/QuestionScreen";
import { ResultScreen } from "./components/ResultScreen";
import { Snow } from "./components/Snow";
import { StartScreen } from "./components/StartScreen";
import { DataError, computeScore, loadGameData } from "./game/data";
import { saveBest } from "./game/messages";
import { QUESTIONS_PER_GAME, gameReducer, initialState, prepareGame } from "./game/state";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.(REDUCED_MOTION);
      mq?.addEventListener("change", cb);
      return () => mq?.removeEventListener("change", cb);
    },
    () => window.matchMedia?.(REDUCED_MOTION).matches ?? false,
  );
}

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: GameExport };

export function App({ load = loadGameData }: { load?: () => Promise<GameExport> }) {
  const [loadState, setLoadState] = useState<Load>({ status: "loading" });
  const [state, dispatch] = useReducer(gameReducer, initialState);
  const [scoring, setScoring] = useState(false);
  const [newRecord, setNewRecord] = useState(false);
  const reducedMotion = useReducedMotion();

  const fetchData = useCallback(() => {
    load().then(
      (data) => setLoadState({ status: "ready", data }),
      (err) =>
        setLoadState({
          status: "error",
          message: err instanceof DataError ? err.message : "Ocurrió un error inesperado.",
        }),
    );
  }, [load]);

  useEffect(fetchData, [fetchData]);

  const retry = () => {
    setLoadState({ status: "loading" });
    fetchData();
  };

  const start = () => {
    if (loadState.status !== "ready") return;
    setNewRecord(false);
    dispatch({ type: "start", questions: prepareGame(loadState.data.questions) });
    window.scrollTo({ top: 0 });
  };

  const finish = async () => {
    if (loadState.status !== "ready") return;
    setScoring(true);
    try {
      const score = await computeScore(loadState.data.salt, state.questions, state.answers);
      setNewRecord(saveBest(score, state.questions.length));
      dispatch({ type: "finish", score });
      window.scrollTo({ top: 0 });
    } finally {
      setScoring(false);
    }
  };

  const total =
    loadState.status === "ready"
      ? Math.min(QUESTIONS_PER_GAME, loadState.data.questions.length)
      : QUESTIONS_PER_GAME;

  return (
    <div className={reducedMotion ? "app reduced-motion" : "app"}>
      {!reducedMotion && <Snow />}
      <main className="stage">
        {loadState.status === "loading" && (
          <section className="screen center" aria-busy="true">
            <div className="loader" aria-hidden="true">
              ❄️
            </div>
            <p>Preparando las preguntas…</p>
          </section>
        )}

        {loadState.status === "error" && (
          <section className="screen center" role="alert">
            <h1 className="title small">No pudimos cargar las preguntas 🎄</h1>
            <p className="subtitle">{loadState.message}</p>
            <button type="button" className="btn primary" onClick={retry}>
              Reintentar
            </button>
          </section>
        )}

        {loadState.status === "ready" && state.phase === "start" && (
          <StartScreen total={total} onStart={start} />
        )}

        {loadState.status === "ready" && state.phase === "playing" && (
          <QuestionScreen state={state} dispatch={dispatch} onFinish={finish} scoring={scoring} />
        )}

        {loadState.status === "ready" && state.phase === "result" && state.score !== null && (
          <ResultScreen
            score={state.score}
            total={state.questions.length}
            newRecord={newRecord}
            reducedMotion={reducedMotion}
            onRestart={start}
          />
        )}
      </main>
    </div>
  );
}
