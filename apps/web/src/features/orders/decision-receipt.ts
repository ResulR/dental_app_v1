import type { OrderDecisionResultSchema } from "@dental-lab/contracts";

type Result = ReturnType<typeof OrderDecisionResultSchema.parse>;
type Action = "accept" | "reject" | "start_manufacturing";

export function confirmsOrderDecision(
  result: Result,
  action: Action,
  expected: { id: string; version_id: string; revision: number },
) {
  const status = {
    accept: "accepted",
    reject: "rejected",
    start_manufacturing: "manufacturing",
  }[action];
  return (
    result.kind === "updated" &&
    result.order_id === expected.id &&
    result.version_id === expected.version_id &&
    result.revision === expected.revision + 1 &&
    result.status === status
  );
}
