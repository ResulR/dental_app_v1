import type {
  OrderLifecycle,
  OrderLifecycleResult,
} from "@dental-lab/contracts";

export function confirmsLifecycleUpdate(
  command: OrderLifecycle,
  receipt: OrderLifecycleResult,
): boolean {
  if (receipt.kind !== "updated") return false;
  const expectedStatus = {
    complete: "completed",
    deliver: "delivered",
    correct_delivery: "completed",
    request_correction: "correction_requested",
    cancel: "cancelled",
  }[command.action];
  return (
    receipt.order_id === command.order_id &&
    receipt.status === expectedStatus &&
    receipt.revision === command.expected_revision + 1 &&
    receipt.version_id === command.expected_version_id
  );
}
