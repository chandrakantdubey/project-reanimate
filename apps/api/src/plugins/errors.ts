import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";

interface FastifyError {
  statusCode?: number;
  message?: string;
  name?: string;
}

function isFastifyError(err: unknown): err is FastifyError {
  return typeof err === "object" && err !== null;
}

export async function registerErrorHandler(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((error, request, reply) => {
    const requestId = request.id;

    if (error instanceof ZodError) {
      return reply.status(422).send({
        type: "https://reanimate.dev/errors/validation",
        title: "Validation Error",
        status: 422,
        detail: error.issues
          .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
          .join("; "),
        traceId: requestId,
      });
    }

    const fe = isFastifyError(error) ? (error as FastifyError) : {};
    const statusCode = fe.statusCode ?? 500;
    const message = fe.message ?? "Unknown error";

    if (statusCode === 413) {
      return reply.status(413).send({
        type: "https://reanimate.dev/errors/payload-too-large",
        title: "Payload Too Large",
        status: 413,
        detail: "Request body exceeds the 128 KB limit",
        traceId: requestId,
      });
    }

    if (statusCode === 409) {
      return reply.status(409).send({
        type: "https://reanimate.dev/errors/conflict",
        title: "Conflict",
        status: 409,
        detail: message,
        traceId: requestId,
      });
    }

    if (statusCode >= 400 && statusCode < 500) {
      return reply.status(statusCode).send({
        type: "https://reanimate.dev/errors/client-error",
        title: (fe as { name?: string }).name || "Client Error",
        status: statusCode,
        detail: message,
        traceId: requestId,
      });
    }

    request.log.error({ err: error, correlationId: requestId }, "Unhandled error");
    return reply.status(500).send({
      type: "https://reanimate.dev/errors/internal",
      title: "Internal Server Error",
      status: 500,
      detail: "An internal error occurred. Reference: " + requestId,
      traceId: requestId,
    });
  });
}
