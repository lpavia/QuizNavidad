import { useEffect, useRef, useState, type Dispatch } from "react";
import { QUESTION_TYPE_LABELS } from "@quiz/shared";
import { allAnswered, firstUnanswered, type GameAction, type GameState } from "../game/state";
import { ConfirmDialog } from "./ConfirmDialog";

const LETTERS = ["A", "B", "C", "D"];
const SWIPE_MIN_PX = 60;

export function QuestionScreen({
  state,
  dispatch,
  onFinish,
  scoring,
}: {
  state: GameState;
  dispatch: Dispatch<GameAction>;
  onFinish: () => void;
  scoring: boolean;
}) {
  const { questions, current, answers, hintQuestionId, direction } = state;
  const question = questions[current]!;
  const total = questions.length;
  const isLast = current === total - 1;
  const answered = allAnswered(state);
  const chosen = answers[question.id];
  const hintHere = hintQuestionId === question.id;
  const hintUsed = hintQuestionId !== null;

  const [dialog, setDialog] = useState<"hint" | "finish" | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Llevar el foco al enunciado al cambiar de pregunta (lectores de pantalla y teclado).
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [current]);

  const requestFinish = () => {
    if (!answered) {
      setShowMissing(true);
      const missing = firstUnanswered(state);
      if (missing >= 0) dispatch({ type: "goto", index: missing });
      return;
    }
    setDialog("finish");
  };

  const goNext = () => (isLast ? requestFinish() : dispatch({ type: "next" }));

  // Teclado: 1–4 / A–D eligen, flechas navegan, Enter avanza.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (dialog || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      const key = e.key.toUpperCase();
      const index = "1234".includes(key) ? Number(key) - 1 : LETTERS.indexOf(key);
      if (index >= 0 && index < question.options.length && key.length === 1) {
        e.preventDefault();
        dispatch({
          type: "select",
          questionId: question.id,
          optionId: question.options[index]!.id,
        });
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        dispatch({ type: "next" });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        dispatch({ type: "prev" });
      } else if (e.key === "Enter" && chosen && !target?.closest("button")) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStart.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    const t = e.changedTouches[0];
    touchStart.current = null;
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    dispatch({ type: dx < 0 ? "next" : "prev" });
  };

  return (
    <section className="screen playing" aria-label="Preguntas">
      <header className="progress">
        <p className="progress-label">
          Pregunta <strong>{current + 1}</strong> de {total}
        </p>
        <ol className="dots" aria-label="Ir a una pregunta">
          {questions.map((q, i) => {
            const isAnswered = !!answers[q.id];
            const label = `Pregunta ${i + 1}${isAnswered ? ", respondida" : ", sin responder"}`;
            return (
              <li key={q.id}>
                <button
                  type="button"
                  className={[
                    "dot",
                    isAnswered ? "answered" : "",
                    i === current ? "current" : "",
                    showMissing && !isAnswered ? "missing" : "",
                  ].join(" ")}
                  aria-label={label}
                  aria-current={i === current ? "step" : undefined}
                  onClick={() => dispatch({ type: "goto", index: i })}
                >
                  <span aria-hidden="true">{isAnswered ? "★" : i + 1}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </header>

      <div className="live sr-only" aria-live="polite">
        Pregunta {current + 1} de {total}
      </div>

      <article
        key={question.id}
        className={`card ${direction === 1 ? "from-right" : "from-left"}`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <span className="chip">{QUESTION_TYPE_LABELS[question.type]}</span>
        <h2 className="question" ref={headingRef} tabIndex={-1} id={`q-${question.id}`}>
          {question.text}
        </h2>

        <div className="options" role="radiogroup" aria-labelledby={`q-${question.id}`}>
          {question.options.map((o, i) => {
            const selected = chosen === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={selected ? "option selected" : "option"}
                style={{ "--i": i } as React.CSSProperties}
                onClick={() =>
                  dispatch({ type: "select", questionId: question.id, optionId: o.id })
                }
              >
                <span className="letter" aria-hidden="true">
                  {LETTERS[i]}
                </span>
                <span className="option-text">{o.text}</span>
              </button>
            );
          })}
        </div>

        <div className="hint-area">
          {hintHere ? (
            <p className="hint-box" role="status">
              <span aria-hidden="true">🎵 </span>
              Canción: <em>{question.song.title}</em> — {question.song.artist}
            </p>
          ) : (
            <button
              type="button"
              className="btn hint"
              disabled={hintUsed}
              onClick={() => setDialog("hint")}
            >
              {hintUsed ? "Pista usada" : <>💡 Pista</>}
            </button>
          )}
        </div>
      </article>

      {showMissing && !answered && (
        <p className="missing-note" role="alert">
          Te faltan preguntas por responder: toca los círculos sin estrella.
        </p>
      )}

      <nav className="bottom-nav" aria-label="Navegación entre preguntas">
        <button
          type="button"
          className="btn ghost"
          onClick={() => dispatch({ type: "prev" })}
          disabled={current === 0}
        >
          ← Anterior
        </button>
        {isLast || answered ? (
          <button type="button" className="btn primary" onClick={requestFinish} disabled={scoring}>
            {scoring ? "Calculando…" : "Ver resultado"}
          </button>
        ) : null}
        {!isLast && (
          <button type="button" className="btn" onClick={() => dispatch({ type: "next" })}>
            Siguiente →
          </button>
        )}
      </nav>

      {dialog === "hint" && (
        <ConfirmDialog
          title="💡 ¿Usar tu pista aquí?"
          confirmLabel="Usar pista"
          cancelLabel="Mejor no"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            dispatch({ type: "useHint", questionId: question.id });
            setDialog(null);
          }}
        >
          Solo tienes una pista por partida. Te mostrará de qué canción es esta pregunta.
        </ConfirmDialog>
      )}

      {dialog === "finish" && (
        <ConfirmDialog
          title="¿Listo para ver tu resultado?"
          confirmLabel="Ver resultado 🎁"
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            setDialog(null);
            onFinish();
          }}
        >
          Después ya no podrás cambiar tus respuestas.
        </ConfirmDialog>
      )}
    </section>
  );
}
