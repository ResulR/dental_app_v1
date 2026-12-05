import type { Express } from "express";
import {
  OrderCancellationRequestSchema,
  OrderLifecycleContextQuerySchema,
  CancellationHistoryQuerySchema,
} from "@dental-lab/contracts";
import { readSessionCookie, mutationOriginAllowed } from "../identity/index.js";
import type { createSessionService } from "../identity/index.js";
import type { createCancellationRequestService } from "./cancellation-request.service.js";
import { sendProblem } from "../../shared/problems.js";
export function registerCancellationRequestRoutes(
  app: Express,
  services: {
    service: ReturnType<typeof createCancellationRequestService>;
    sessions: Pick<ReturnType<typeof createSessionService>, "authenticate">;
    origin: string;
  },
) {
  if (!mutationOriginAllowed(services.origin, services.origin))
    throw new Error("INVALID_REQUEST_ORIGIN");
  for (const action of ["decide", "context", "history"] as const)
    app.post(
      "/api/v1/orders/" +
        (action === "decide"
          ? "cancellation-request"
          : action === "history"
            ? "request-history"
            : "request-context"),
      async (req, res) => {
        if (!mutationOriginAllowed(req.headers.origin, services.origin)) {
          sendProblem(res, "FORBIDDEN", 403);
          return;
        }
        const input = (
          action === "decide"
            ? OrderCancellationRequestSchema
            : action === "history"
              ? CancellationHistoryQuerySchema
              : OrderLifecycleContextQuerySchema
        ).safeParse(req.body);
        if (
          !req.is("application/json") ||
          Object.keys(req.query).length ||
          !input.success
        ) {
          sendProblem(res, "VALIDATION_FAILED", 400);
          return;
        }
        const token = readSessionCookie(req.headers.cookie),
          actor = token ? await services.sessions.authenticate(token) : null;
        if (!actor) {
          sendProblem(res, "AUTHENTICATION_REQUIRED", 401);
          return;
        }
        const checked = await services.service[action](actor, input.data);
        if (checked.kind !== "result") {
          sendProblem(
            res,
            checked.kind === "denied" ? "FORBIDDEN" : "VALIDATION_FAILED",
            checked.kind === "denied" ? 403 : 400,
          );
          return;
        }
        res.json(checked.result);
      },
    );
}
