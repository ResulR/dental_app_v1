import { test, expect } from "vitest";
import { parseLinkedWorkIntent } from "../../apps/web/src/features/drafts/linked-work-intent.ts";
const id = "91000000-0000-4000-8000-000000000001",
  other = "91000000-0000-4000-8000-000000000002";
const command = {
  source_order_id: id,
  expected_source_version_id: id,
  expected_source_revision: 2,
  kind: "replacement",
  reason: "Synthetic",
  idempotency_key: other,
  confirmed_warnings: true,
  input: {
    patient: { internal_reference: "Synthetic" },
    requested_delivery_date: null,
    material_id: id,
    shade_id: id,
    description: "Synthetic",
    teeth: [],
    file_ids: [],
  },
};
const intent = {
  state: "uncertain",
  accountId: id,
  sourceId: id,
  command,
  reply: null,
};
test("linked replacement vault binds exact account source and idempotency key", () => {
  expect(parseLinkedWorkIntent(intent, 1, id).command).toEqual(command);
  for (const bad of [
    { accountId: other },
    { sourceId: other },
    { command: { ...command, idempotency_key: "bad" } },
    { reply: { kind: "submitted" } },
  ])
    expect(() => parseLinkedWorkIntent({ ...intent, ...bad }, 1, id)).toThrow(
      "LINKED_INTENT_INVALID",
    );
});
test("only a submitted receipt can settle while retaining the exact command", () => {
  const reply = {
    kind: "submitted",
    persisted: true,
    order_id: other,
    number: "10",
    received_at: "2026-12-05T00:00:00Z",
    replayed: true,
  };
  expect(
    parseLinkedWorkIntent({ ...intent, state: "settled", reply }, 2, id)
      .command,
  ).toEqual(command);
  expect(() =>
    parseLinkedWorkIntent(
      {
        ...intent,
        state: "settled",
        reply: { kind: "conflict", persisted: false },
      },
      2,
      id,
    ),
  ).toThrow();
});
