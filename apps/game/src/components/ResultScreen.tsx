import { useEffect, useRef, useState } from "react";
import { resultMessage, scoreHeadline, shareText } from "../game/messages";

function useCountUp(target: number, enabled: boolean, durationMs = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(Math.round(target * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, enabled, durationMs]);
  return enabled ? value : target;
}

export function ResultScreen({
  score,
  total,
  newRecord,
  reducedMotion,
  onRestart,
}: {
  score: number;
  total: number;
  newRecord: boolean;
  reducedMotion: boolean;
  onRestart: () => void;
}) {
  const shown = useCountUp(score, !reducedMotion);
  const [shareState, setShareState] = useState<"idle" | "copied" | "error">("idle");
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  // Confeti para 4 o más aciertos (o todas, en partidas cortas).
  useEffect(() => {
    if (reducedMotion || score < Math.min(4, total)) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const { default: confetti } = await import("canvas-confetti");
      if (cancelled) return;
      const colors = ["#D7263D", "#1B7F4B", "#F4C152", "#F8F9FB"];
      confetti({
        particleCount: 110,
        spread: 75,
        origin: { y: 0.6 },
        colors,
        disableForReducedMotion: true,
      });
      setTimeout(() => {
        if (!cancelled)
          confetti({
            particleCount: 60,
            spread: 110,
            origin: { y: 0.5 },
            colors,
            disableForReducedMotion: true,
          });
      }, 350);
    }, 700);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [score, total, reducedMotion]);

  const share = async () => {
    const text = shareText(score, total);
    const url = location.href.split("#")[0]!;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Trivia Navideña", text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      setShareState("copied");
    } catch (err) {
      if ((err as DOMException)?.name !== "AbortError") setShareState("error");
    }
  };

  return (
    <section className="screen result" aria-labelledby="result-title">
      <div className="gift" aria-hidden="true">
        🎁
      </div>
      <h1 id="result-title" ref={headingRef} tabIndex={-1} className="result-title">
        {scoreHeadline(score, total)}
      </h1>
      <p className="score" aria-hidden="true">
        <span className="score-value">{shown}</span>
        <span className="score-total">/{total}</span>
      </p>
      <p className="result-message" aria-live="polite">
        {resultMessage(score, total)}
      </p>
      {newRecord && <p className="record">⭐ ¡Nuevo récord personal!</p>}

      <div className="result-actions">
        <button type="button" className="btn primary big" onClick={onRestart}>
          Jugar otra vez
        </button>
        <button type="button" className="btn" onClick={share}>
          Compartir
        </button>
      </div>
      {shareState === "copied" && <p className="share-note">¡Copiado! Pégalo donde quieras.</p>}
      {shareState === "error" && (
        <p className="share-note">No se pudo compartir en este navegador.</p>
      )}
    </section>
  );
}
