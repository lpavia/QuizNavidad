import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { SYSTEM_PROMPT, buildUserPrompt } from "./prompt";
import {
  GeneratedQuestionsSchema,
  GenerationError,
  type GeneratedQuestion,
  type QuestionModel,
  type QuestionModelInput,
} from "./types";

/**
 * Generador basado en la API de Claude con salida estructurada.
 *
 * - `fallbacks: "default"` (beta) reintenta del lado del servidor con otro
 *   modelo si el solicitado rechaza la petición por política.
 * - Los reintentos ante 429/5xx/errores de red los hace el SDK (`maxRetries`).
 */
export class ClaudeQuestionModel implements QuestionModel {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 3 });
  }

  async generate(input: QuestionModelInput): Promise<GeneratedQuestion[]> {
    let message;
    try {
      message = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(input) }],
        output_config: {
          effort: "medium",
          format: betaZodOutputFormat(GeneratedQuestionsSchema),
        },
      });
    } catch (err) {
      throw new GenerationError(describeApiError(err), { cause: err });
    }

    if (message.stop_reason === "refusal") {
      throw new GenerationError("El modelo no quiso generar preguntas para esta canción.");
    }
    if (message.stop_reason === "max_tokens") {
      throw new GenerationError("La respuesta del modelo se cortó (max_tokens).");
    }
    if (!message.parsed_output) {
      throw new GenerationError("El modelo no devolvió preguntas con el formato esperado.");
    }
    return message.parsed_output.questions;
  }
}

function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "ANTHROPIC_API_KEY inválida o sin permisos.";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "Límite de uso de la API alcanzado; intenta de nuevo en unos minutos.";
  }
  if (err instanceof Anthropic.BadRequestError) {
    return `Petición rechazada por la API: ${err.message}`;
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return "No se pudo conectar con la API de Claude.";
  }
  if (err instanceof Anthropic.APIError) {
    return `Error de la API de Claude (${err.status ?? "?"}): ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
