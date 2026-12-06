import {
  OrderModificationProposalSchema,
  OrderModificationDecisionSchema,
  OrderModificationContextSchema,
  OrderModificationContextQuerySchema,
  OrderModificationHistoryQuerySchema,
  OrderModificationHistorySchema,
  OrderEditResultSchema,
} from "@dental-lab/contracts";
export function createOrderModificationClient(transport: typeof fetch = fetch) {
  async function post(action: string, body: unknown, signal: AbortSignal) {
    const r = await transport("/api/v1/orders/modification-" + action, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (r.status !== 200) throw new Error("MODIFICATION_UNVERIFIED");
    const value = await r.json();
    if (signal.aborted) throw new Error("ABORTED");
    return value;
  }
  return {
    async propose(raw: unknown, signal: AbortSignal) {
      const command = OrderModificationProposalSchema.parse(raw);
      const reply = OrderEditResultSchema.parse(
        await post("propose", command, signal),
      );
      if (
        reply.kind === "updated" &&
        (reply.order_id !== command.order_id ||
          reply.status !== "accepted" ||
          reply.revision !== command.expected_revision + 1 ||
          reply.version_id !== command.expected_version_id)
      )
        throw new Error("MODIFICATION_REPLY_CONTRADICTORY");
      return reply;
    },
    async decide(raw: unknown, signal: AbortSignal) {
      const command = OrderModificationDecisionSchema.parse(raw);
      const reply = OrderEditResultSchema.parse(
        await post("decide", command, signal),
      );
      if (
        reply.kind === "updated" &&
        (reply.order_id !== command.order_id ||
          reply.status !== "accepted" ||
          reply.revision !== command.expected_revision + 1 ||
          (command.action === "reject_modification"
            ? reply.version_id !== command.expected_version_id
            : reply.version_id === command.expected_version_id))
      )
        throw new Error("MODIFICATION_REPLY_CONTRADICTORY");
      return reply;
    },
    async history(
      order_id: string,
      signal: AbortSignal,
      before_request_id?: string,
    ) {
      const history = OrderModificationHistorySchema.parse(
        await post(
          "history",
          OrderModificationHistoryQuerySchema.parse({
            order_id,
            before_request_id,
          }),
          signal,
        ),
      );
      if (history.order_id !== order_id)
        throw new Error("MODIFICATION_HISTORY_SCOPE_CHANGED");
      return history;
    },
    async context(order_id: string, signal: AbortSignal, request_id?: string) {
      const context = OrderModificationContextSchema.parse(
        await post(
          "context",
          OrderModificationContextQuerySchema.parse({ order_id, request_id }),
          signal,
        ),
      );
      if (
        context.base.order_id !== order_id ||
        context.proposal.order_id !== order_id ||
        context.base.version_id === context.proposal.version_id ||
        (request_id && context.request_id !== request_id)
      )
        throw new Error("MODIFICATION_CONTEXT_SCOPE_CHANGED");
      return context;
    },
  };
}
