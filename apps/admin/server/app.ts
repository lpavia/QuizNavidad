import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import type { AdminConfig } from "./config";
import type { Repository } from "./db/repository";
import { HttpError } from "./errors";
import { exportRoutes } from "./routes/export";
import { generateRoutes } from "./routes/generate";
import { questionRoutes } from "./routes/questions";
import { songRoutes } from "./routes/songs";
import { ClaudeQuestionModel } from "./services/generator/claude";
import type { QuestionModel } from "./services/generator/types";
import { JobManager } from "./services/jobs";

export interface AppContext {
  config: AdminConfig;
  repo: Repository;
  jobs: JobManager;
  fetchImpl: typeof fetch;
  questionModel: QuestionModel | null;
}

export interface AppDeps {
  config: AdminConfig;
  repo: Repository;
  fetchImpl?: typeof fetch;
  /** `undefined`: usar Claude si hay API key · `null`: generación deshabilitada. */
  questionModel?: QuestionModel | null;
  logger?: boolean;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 25 * 1024 * 1024 });

  const ctx: AppContext = {
    config: deps.config,
    repo: deps.repo,
    jobs: new JobManager(),
    fetchImpl: deps.fetchImpl ?? fetch,
    questionModel:
      deps.questionModel !== undefined
        ? deps.questionModel
        : deps.config.anthropicApiKey
          ? new ClaudeQuestionModel(deps.config.anthropicApiKey, deps.config.claudeModel)
          : null,
  };

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply
        .code(err.statusCode)
        .send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply
        .code(status)
        .send({ error: { code: "bad_request", message: (err as Error).message } });
    }
    req.log.error(err);
    return reply
      .code(500)
      .send({ error: { code: "internal", message: (err as Error).message || "Error interno" } });
  });

  songRoutes(app, ctx);
  questionRoutes(app, ctx);
  generateRoutes(app, ctx);
  exportRoutes(app, ctx);

  // UI compilada (npm run build:admin). En desarrollo la sirve Vite.
  const webDir = deps.config.webDistDir;
  const hasWeb = fs.existsSync(path.join(webDir, "index.html"));
  if (hasWeb) await app.register(fastifyStatic, { root: webDir });

  app.setNotFoundHandler((req, reply) => {
    if (req.method === "GET" && !req.url.startsWith("/api/") && hasWeb) {
      return reply.sendFile("index.html");
    }
    return reply
      .code(404)
      .send({
        error: { code: "not_found", message: `Ruta no encontrada: ${req.method} ${req.url}` },
      });
  });

  return app;
}
