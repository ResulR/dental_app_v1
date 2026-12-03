import type { Express } from "express";
import { z } from "zod";
import { readSessionCookie, mutationOriginAllowed } from "../identity/index.js";
import type { createSessionService } from "../identity/index.js";
import type { createDormantDeliveryRepository } from "./dormant-delivery.repository.js";
import { sendProblem } from "../../shared/problems.js";

const command = z.strictObject({ delivery_id: z.uuid(), request_id: z.uuid() });
export function registerEmailQueueRetryRoutes(
  app: Express,
  services: {
    retry: ReturnType<typeof createDormantDeliveryRepository>;
    sessions: Pick<ReturnType<typeof createSessionService>, "authenticate">;
    origin: string;
  },
) {
  for (const action of ["reserve", "receipt"] as const)
    app.post(
      `/api/v1/notifications/email-queue/${action}`,
      async (req, res) => {
        if (!mutationOriginAllowed(req.headers.origin, services.origin))
          return sendProblem(res, "FORBIDDEN", 403);
        const input =
          req.is("application/json") && !Object.keys(req.query).length
            ? command.safeParse(req.body)
            : null;
        if (!input?.success) return sendProblem(res, "VALIDATION_FAILED", 400);
        const token = readSessionCookie(req.headers.cookie);
        const actor = token
          ? await services.sessions.authenticate(token)
          : null;
        if (!actor) return sendProblem(res, "AUTHENTICATION_REQUIRED", 401);
        const result =
          action === "reserve"
            ? {
                kind: await services.retry.reserveManualRetry(
                  actor,
                  input.data.delivery_id,
                  input.data.request_id,
                ),
              }
            : await services.retry.manualRetryReceipt(
                actor,
                input.data.delivery_id,
                input.data.request_id,
              );
        if (result.kind === "denied") return sendProblem(res, "FORBIDDEN", 403);
        res.json(result);
      },
    );
}
