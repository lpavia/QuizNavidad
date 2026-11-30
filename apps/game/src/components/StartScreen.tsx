import { readBest } from "../game/messages";

export function StartScreen({ total, onStart }: { total: number; onStart: () => void }) {
  const best = readBest();
  return (
    <section className="screen start" aria-labelledby="title">
      <div className="start-badge" aria-hidden="true">
        🎄
      </div>
      <h1 id="title" className="title">
        Trivia <span>Navideña</span>
      </h1>
      <p className="subtitle">¿Cuánto sabes de las letras de tus canciones navideñas favoritas?</p>

      <ul className="rules">
        <li>
          <strong>{total} preguntas</strong> sobre las letras, con opciones para elegir.
        </li>
        <li>
          Tienes <strong>1 pista</strong> por partida: te dice de qué canción es la pregunta.
        </li>
        <li>
          Puedes ir y volver entre preguntas; el <strong>resultado</strong> se ve al final.
        </li>
      </ul>

      <button type="button" className="btn primary big" onClick={onStart}>
        ¡Jugar!
      </button>

      {best && (
        <p className="best">
          Tu mejor partida: {best.score} de {best.total}
        </p>
      )}
    </section>
  );
}
