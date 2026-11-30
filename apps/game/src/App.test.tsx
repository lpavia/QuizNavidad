import { describe, expect, it, beforeAll, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { hashAnswer, type GameExport } from "@quiz/shared";
import { App } from "./App";

const SALT = "sal";

async function data(n: number): Promise<GameExport> {
  const questions = await Promise.all(
    Array.from({ length: n }, async (_, i) => ({
      id: `q${i}`,
      type: "objeto" as const,
      text: `¿Pregunta número ${i}?`,
      options: [
        { id: `q${i}-ok`, text: `Buena ${i}` },
        { id: `q${i}-x`, text: `Mala ${i}` },
        { id: `q${i}-y`, text: `Otra ${i}` },
      ],
      answerHash: await hashAnswer(SALT, `q${i}`, `q${i}-ok`),
      song: { title: `Canción ${i}`, artist: `Artista ${i}` },
    })),
  );
  return {
    format: "quiz-navidad",
    kind: "game",
    version: 1,
    exportedAt: new Date().toISOString(),
    salt: SALT,
    questions,
  };
}

beforeAll(() => {
  // jsdom no implementa <dialog>.showModal ni matchMedia
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  window.matchMedia ??= vi.fn().mockReturnValue({
    matches: true, // movimiento reducido: sin nieve ni confeti en las pruebas
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

describe("App", () => {
  it("juega una partida completa sin revelar las respuestas", async () => {
    const user = userEvent.setup();
    const game = await data(6);
    render(<App load={() => Promise.resolve(game)} />);

    await user.click(await screen.findByRole("button", { name: "¡Jugar!" }));

    // Responde 5 preguntas: acierta las de índice par en pantalla
    for (let i = 0; i < 5; i++) {
      expect(screen.getByText(/Pregunta/, { selector: ".progress-label" })).toHaveTextContent(
        `Pregunta ${i + 1} de 5`,
      );
      const group = screen.getByRole("radiogroup");
      const radios = within(group).getAllByRole("radio");
      expect(radios).toHaveLength(3);
      const target = radios.find((r) =>
        (i % 2 === 0 ? /Buena/ : /Mala/).test(r.textContent ?? ""),
      )!;
      await user.click(target);
      expect(target).toHaveAttribute("aria-checked", "true");
      // Elegir una opción no indica si es correcta
      expect(document.body.textContent).not.toMatch(/correcta|incorrecta/i);
      if (i < 4) await user.click(screen.getByRole("button", { name: "Siguiente →" }));
    }

    await user.click(screen.getByRole("button", { name: "Ver resultado" }));
    await user.click(await screen.findByRole("button", { name: "Ver resultado 🎁" }));

    expect(await screen.findByRole("heading", { name: "¡Acertaste 3 de 5!" })).toBeInTheDocument();
    // El resultado no muestra preguntas ni opciones
    expect(document.body.textContent).not.toMatch(/Buena|Mala|Pregunta número/);
  });

  it("la pista se usa una sola vez y muestra la canción", async () => {
    const user = userEvent.setup();
    const game = await data(5);
    render(<App load={() => Promise.resolve(game)} />);
    await user.click(await screen.findByRole("button", { name: "¡Jugar!" }));

    await user.click(screen.getByRole("button", { name: /Pista/ }));
    await user.click(await screen.findByRole("button", { name: "Usar pista" }));

    const questionText = screen.getByRole("heading", { level: 2 }).textContent!;
    const n = /(\d+)/.exec(questionText)![1];
    expect(screen.getByRole("status")).toHaveTextContent(`Canción: Canción ${n} — Artista ${n}`);

    await user.click(screen.getByRole("button", { name: "Siguiente →" }));
    expect(screen.getByRole("button", { name: "Pista usada" })).toBeDisabled();

    // Al volver, la pista sigue visible en esa pregunta
    await user.click(screen.getByRole("button", { name: "← Anterior" }));
    expect(screen.getByRole("status")).toHaveTextContent(`Canción ${n}`);
  });

  it("no deja ver el resultado con preguntas sin responder", async () => {
    const user = userEvent.setup();
    render(<App load={() => data(5)} />);
    await user.click(await screen.findByRole("button", { name: "¡Jugar!" }));
    await user.click(screen.getByRole("button", { name: "Pregunta 5, sin responder" }));
    await user.click(screen.getByRole("button", { name: "Ver resultado" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Te faltan preguntas");
    expect(screen.getByText(/Pregunta/, { selector: ".progress-label" })).toHaveTextContent(
      "Pregunta 1 de 5",
    );
  });

  it("muestra un error amable si no hay datos", async () => {
    const { DataError } = await import("./game/data");
    render(
      <App load={() => Promise.reject(new DataError("Todavía no hay preguntas publicadas."))} />,
    );
    expect(
      await screen.findByRole("heading", { name: "No pudimos cargar las preguntas 🎄" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});
