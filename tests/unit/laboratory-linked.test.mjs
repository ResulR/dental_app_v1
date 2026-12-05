import { test, expect, vi } from "vitest";
import {
  createLaboratoryLinkedWorkService,
  assertLaboratoryLinkedReady,
} from "../../apps/api/dist/modules/linked-works/index.js";
import { laboratoryLinkedEnabled } from "../../apps/api/dist/app/laboratory-linked-config.js";
import { createLaboratoryLinkedWorkClient } from "../../apps/web/src/features/orders/laboratory-linked-api.ts";
const id = "94000000-0000-4000-8000-000000000001",
  shade = "94000000-0000-4000-8000-000000000002",
  actor = { accountId: id, sessionId: id };
const grants = [
  "orders.read_logistics",
  "orders.read_details",
  "orders.create_for_clinic",
  "linked_works.manage",
  "orders.cancel",
];
const command = {
  source_order_id: id,
  expected_source_version_id: id,
  expected_source_revision: 1,
  kind: "replacement",
  reason: "Synthetic replacement reason",
  idempotency_key: id,
  confirmed_warnings: false,
  input: {
    patient: { internal_reference: "Synthetic new patient" },
    material_id: id,
    shade_id: shade,
    requested_delivery_date: null,
    description: "Synthetic new instructions",
    teeth: [{ fdi: 11, selection: "normal" }],
    file_ids: [],
  },
};
// Serial transaction double, NOT evidence of real PostgreSQL locking or constraint enforcement.
function fixture(patch = {}) {
  const state = {
      writes: [],
      receipts: {},
      sourceStatus: patch.status ?? "manufacturing",
      sourceRevision: 1,
    },
    calls = [];
  let queue = Promise.resolve();
  const transaction = vi.fn((fn) => {
    const task = queue.then(async () => {
      const draft = {
        ...state,
        writes: [...state.writes],
        receipts: { ...state.receipts },
      };
      let writes = 0,
        order;
      const query = async (sql, values = []) => {
        calls.push([sql, values]);
        if (sql.startsWith("SELECT a.profile"))
          return {
            rows: patch.denied
              ? []
              : [
                  {
                    profile: patch.profile ?? "employee",
                    lifecycle: patch.suspended ? "suspended" : "active",
                    sessionValid: true,
                    securityLocked: false,
                    resetRequired: false,
                    clinicId: id,
                    clinicSuspended: false,
                    grants: patch.grants ?? grants,
                  },
                ],
          };
        if (sql.startsWith("SELECT e.type,d.state"))
          return {
            rows: [{ type: "laboratory_order_created", state: "pending" }],
          };
        if (
          sql.startsWith("SELECT o.id FROM public.outbox_events") ||
          sql.startsWith("SELECT a.id FROM public.outbox_events")
        )
          return { rows: [{ id }] };
        if (sql.startsWith("SELECT id,account_id FROM public.clinics"))
          return {
            rows: patch.missing ? [] : [{ id: values[0], account_id: shade }],
          };
        if (sql.startsWith("SELECT c.id AS clinic_id"))
          return { rows: patch.missing ? [] : [{ clinic_id: values[0] }] };
        if (sql.startsWith("SELECT c.id,c.name"))
          return {
            rows: patch.missing ? [] : [{ id, name: "Synthetic clinic" }],
          };
        if (sql.startsWith("SELECT id,clinic_id FROM public.orders"))
          return {
            rows: patch.missing ? [] : [{ id: values[0], clinic_id: id }],
          };
        if (sql.startsWith("SELECT r.id AS receipt_id"))
          return {
            rows:
              draft.receipts[values[2]]?.account_id === values[0]
                ? [draft.receipts[values[2]]]
                : [],
          };
        if (
          sql.startsWith(
            "SELECT id FROM public.work_links WHERE idempotency_receipt_id",
          )
        )
          return { rows: patch.linkMissing ? [] : [{ id }] };
        if (sql.startsWith("SELECT id FROM public.catalog_references"))
          return { rows: values[0].map((id) => ({ id })) };
        if (sql.startsWith("SELECT id,kind,label"))
          return {
            rows: patch.catalogMissing
              ? []
              : [
                  {
                    id,
                    kind: "material",
                    label: "Synthetic material",
                    revision: "2",
                    state: patch.catalogState ?? "available",
                  },
                  {
                    id: shade,
                    kind: "shade",
                    label: "Synthetic shade",
                    revision: "3",
                    state: "available",
                  },
                ],
          };
        if (sql.startsWith("SELECT id,clinic_id,status"))
          return {
            rows: [
              {
                id: values[0],
                clinic_id: id,
                status: draft.sourceStatus,
                current_version_id: patch.version ?? id,
                revision: String(patch.stale ? 99 : draft.sourceRevision),
              },
            ],
          };
        if (sql.startsWith("INSERT") || sql.startsWith("UPDATE")) {
          writes++;
          if (writes === patch.failAt)
            throw new Error("SYNTHETIC_WRITE_FAILURE");
          draft.writes.push([sql, values]);
          if (sql.startsWith("INSERT INTO public.orders(")) {
            order = {
              order_id: values[0],
              number: "9007199254740993",
              received_at: new Date("2026-10-19T12:00:00Z"),
            };
            return { rows: [order] };
          }
          if (sql.startsWith("INSERT INTO public.internal_notifications"))
            return { rows: patch.noticeUnavailable ? [] : [{ id }] };
          if (sql.startsWith("INSERT INTO public.notification_deliveries"))
            return { rows: patch.mailUnavailable ? [] : [{ id }] };
          if (sql.startsWith("INSERT INTO public.submission_receipts"))
            draft.receipts[values[3]] = {
              ...order,
              receipt_id: values[0],
              account_id: values[1],
              payload_fingerprint: values[4],
            };
          if (sql.startsWith("UPDATE public.orders")) {
            if (patch.casFailure) return { rows: [] };
            draft.sourceStatus = "cancelled";
            draft.sourceRevision++;
            return { rows: [{ id }] };
          }
          if (sql.startsWith("UPDATE public.order_requests"))
            return { rows: patch.pending ? [{ id: shade }] : [] };
          return { rows: [] };
        }
        if (
          sql.startsWith("LOCK TABLE") ||
          /^SELECT id FROM public.(accounts|sessions)/.test(sql)
        )
          return { rows: [{ id }] };
        throw new Error("UNEXPECTED_SQL " + sql);
      };
      const result = await fn({ query });
      if (patch.commitFailure) throw new Error("COMMIT_UNCERTAIN");
      Object.assign(state, draft);
      return result;
    });
    queue = task.catch(() => {});
    return task;
  });
  return { transaction, state, calls };
}

test("R14 manufacturing replacement atomically creates accepted normal laboratory child, independent data and cancels source with reasons and both events", async () => {
  const db = fixture({ pending: true }),
    r = await createLaboratoryLinkedWorkService(db).submit(actor, command);
  expect(r.result).toMatchObject({
    kind: "submitted",
    persisted: true,
    replayed: false,
    number: "9007199254740993",
  });
  expect(r.result.order_id).not.toBe(id);
  expect(db.state.sourceStatus).toBe("cancelled");
  expect(db.state.sourceRevision).toBe(2);
  const w = db.state.writes,
    sql = w.map(([s]) => s).join("\n");
  expect(sql).toContain("'normal','laboratory'");
  expect(sql).toContain("$3,'accepted',1");
  expect(sql).toContain("'laboratory_order_created'");
  expect(sql).toContain("'order_cancelled'");
  expect(sql).toContain("'ORDER_REQUESTS_CLOSED'");
  for (const table of [
    "order_versions",
    "order_version_teeth",
    "order_logistics",
    "order_status_events",
    "conversations",
    "conversation_reads",
    "message_reminder_cycles",
    "outbox_dispatches",
    "audit_events",
    "submission_receipts",
    "work_links",
  ])
    expect(sql).toContain("INSERT INTO public." + table + "(");
  const link = w.find(([s]) =>
    s.startsWith("INSERT INTO public.work_links"),
  )[1];
  expect(link.slice(0, 6)).toEqual([
    id,
    r.result.order_id,
    id,
    "replacement",
    1,
    "manufacturing",
  ]);
  expect(link[7]).toBe(command.reason);
  const sourceEvent = w.find(([s]) =>
    s.includes("'manufacturing','cancelled'"),
  )[1];
  expect(sourceEvent).toEqual([id, id, id, command.reason, id, 2]);
  expect(
    w.find(([s]) => s.startsWith("INSERT INTO public.order_versions"))[1][6],
  ).toBe("Synthetic new patient");
  expect(
    w.filter(([s]) => s.startsWith("UPDATE")).map(([s]) => s),
  ).toHaveLength(2);
  const catalogIndex = db.calls.findIndex(([s]) =>
      s.startsWith("SELECT id,kind,label"),
    ),
    sourceIndex = db.calls.findIndex(([s]) =>
      s.startsWith("SELECT id,clinic_id,status"),
    );
  expect(catalogIndex).toBeLessThan(sourceIndex);
  expect(db.calls[sourceIndex][0]).toContain("FOR UPDATE");
});

test("R14 terminal replacements and all supplements preserve source status revision instructions delivery and conversation", async () => {
  for (const status of ["manufacturing", "completed", "delivered"])
    for (const kind of ["replacement", "supplement"]) {
      if (status === "manufacturing" && kind === "replacement") continue;
      const db = fixture({
          status,
          grants: grants.filter((g) => g !== "orders.cancel"),
        }),
        r = await createLaboratoryLinkedWorkService(db).submit(actor, {
          ...command,
          kind,
          ...(kind === "supplement" ? { reason: undefined } : {}),
        });
      expect(r.result.kind).toBe("submitted");
      expect(db.state.sourceStatus).toBe(status);
      expect(db.state.sourceRevision).toBe(1);
      expect(
        db.state.writes.some(
          ([s]) => s.startsWith("UPDATE") || s.startsWith("DELETE"),
        ),
      ).toBe(false);
    }
});

test("current authority, permission prerequisites, status and source CAS deny without writes", async () => {
  for (const patch of [
    { denied: true },
    { profile: "clinic" },
    { suspended: true },
    { grants: grants.filter((g) => g !== "orders.create_for_clinic") },
    { grants: grants.filter((g) => g !== "linked_works.manage") },
    { grants: grants.filter((g) => g !== "orders.read_details") },
    { grants: grants.filter((g) => g !== "orders.cancel") },
    { missing: true },
  ]) {
    const db = fixture(patch);
    expect(
      (await createLaboratoryLinkedWorkService(db).submit(actor, command)).kind,
    ).toBe("denied");
    expect(db.state.writes).toEqual([]);
  }
  for (const patch of [
    { status: "pending" },
    { status: "accepted" },
    { status: "correction_requested" },
    { status: "rejected" },
    { status: "cancelled" },
    { stale: true },
    { version: shade },
  ]) {
    const db = fixture(patch);
    expect(
      (await createLaboratoryLinkedWorkService(db).submit(actor, command))
        .result.kind,
    ).toBe("source_unavailable");
    expect(db.state.writes).toEqual([]);
  }
  for (const bad of [
    { ...command, reason: " " },
    { ...command, clinic_id: shade },
    { ...command, input: { ...command.input, origin: "clinic" } },
    {
      ...command,
      input: { ...command.input, patient: { first_name: "Only" } },
    },
  ]) {
    const db = fixture();
    expect(
      (await createLaboratoryLinkedWorkService(db).submit(actor, bad)).kind,
    ).toBe("invalid");
    expect(db.transaction).not.toHaveBeenCalled();
  }
});

test("replay reconciles after source cancellation; different payload conflicts; simultaneous distinct replacements cannot both cancel same revision", async () => {
  const db = fixture(),
    svc = createLaboratoryLinkedWorkService(db),
    [a, b] = await Promise.all([
      svc.submit(actor, command),
      svc.submit(actor, command),
    ]);
  expect(a.result.replayed).toBe(false);
  expect(b.result).toEqual({ ...a.result, replayed: true });
  const count = db.state.writes.length;
  expect(
    (
      await svc.submit(actor, {
        ...command,
        input: { ...command.input, description: "Changed" },
      })
    ).result.kind,
  ).toBe("conflict");
  expect(db.state.writes.length).toBe(count);
  const db2 = fixture(),
    svc2 = createLaboratoryLinkedWorkService(db2),
    rs = await Promise.all([
      svc2.submit(actor, command),
      svc2.submit(actor, { ...command, idempotency_key: shade }),
    ]);
  expect(rs.map((r) => r.result.kind)).toEqual([
    "submitted",
    "source_unavailable",
  ]);
});

test("read-only linked receipt lookup revalidates scope and never reserves another work", async () => {
  const db = fixture(),
    svc = createLaboratoryLinkedWorkService(db);
  expect((await svc.lookup(actor, command)).result).toEqual({
    kind: "missing",
  });
  expect(db.state.writes).toEqual([]);
  const first = (await svc.submit(actor, command)).result;
  const before = db.state.writes.length;
  expect((await svc.lookup(actor, command)).result).toEqual({
    ...first,
    replayed: true,
  });
  expect(db.state.writes.length).toBe(before);
  expect(
    (
      await svc.lookup(actor, {
        ...command,
        input: { ...command.input, description: "Different" },
      })
    ).result.kind,
  ).toBe("conflict");
  expect(
    (await svc.lookup(actor, { ...command, idempotency_key: shade })).result
      .kind,
  ).toBe("missing");
  expect(
    (await svc.lookup({ ...actor, accountId: shade }, command)).result.kind,
  ).toBe("missing");
  expect(db.state.writes.length).toBe(before);
  const unlinked = fixture({ linkMissing: true });
  await createLaboratoryLinkedWorkService(unlinked).submit(actor, command);
  expect(
    (await createLaboratoryLinkedWorkService(unlinked).lookup(actor, command))
      .kind,
  ).toBe("denied");
  const revoked = fixture({ denied: true });
  expect(
    (await createLaboratoryLinkedWorkService(revoked).lookup(actor, command))
      .kind,
  ).toBe("denied");
});

test("supplement can recover its exact receipt without changing the source", async () => {
  const db = fixture({
    grants: grants.filter((grant) => grant !== "orders.cancel"),
  });
  const svc = createLaboratoryLinkedWorkService(db);
  const supplemental = { ...command, kind: "supplement", reason: undefined };
  expect((await svc.lookup(actor, supplemental)).result.kind).toBe("missing");
  const submitted = (await svc.submit(actor, supplemental)).result;
  expect(submitted.kind).toBe("submitted");
  expect(db.state.sourceStatus).toBe("manufacturing");
  const writes = db.state.writes.length;
  expect((await svc.lookup(actor, supplemental)).result).toEqual({
    ...submitted,
    replayed: true,
  });
  expect(db.state.writes.length).toBe(writes);
  expect(db.state.sourceRevision).toBe(1);
});

test("catalogue forbiddance, missing references, unavailable exceptional acceptance and files fail closed", async () => {
  for (const patch of [
    { catalogState: "forbidden" },
    { catalogMissing: true },
  ]) {
    const db = fixture(patch);
    expect(
      (await createLaboratoryLinkedWorkService(db).submit(actor, command))
        .result.kind,
    ).toBe("blocked");
    expect(db.state.writes).toEqual([]);
  }
  const files = fixture();
  expect(
    (
      await createLaboratoryLinkedWorkService(files).submit(actor, {
        ...command,
        input: { ...command.input, file_ids: [id] },
      })
    ).result,
  ).toMatchObject({ kind: "blocked", reasons: ["files_not_ready"] });
  expect(files.state.writes).toEqual([]);
  for (const extra of [
    {},
    { confirmed_warnings: true },
    { exception_reason: "Justified" },
  ]) {
    const db = fixture({ catalogState: "unavailable" });
    expect(
      (
        await createLaboratoryLinkedWorkService(db).submit(actor, {
          ...command,
          ...extra,
        })
      ).result.kind,
    ).toBe("exception_required");
    expect(db.state.writes).toEqual([]);
  }
  const db = fixture({ catalogState: "unavailable" });
  expect(
    (
      await createLaboratoryLinkedWorkService(db).submit(actor, {
        ...command,
        confirmed_warnings: true,
        exception_reason: "Synthetic exception",
      })
    ).result.kind,
  ).toBe("submitted");
  expect(
    db.state.writes.find(([s]) => s.includes("NULL,'accepted'"))[1][4],
  ).toBe("Synthetic exception");
  const low = fixture();
  expect(
    (
      await createLaboratoryLinkedWorkService(low).submit(actor, {
        ...command,
        input: { ...command.input, teeth: [], description: "" },
      })
    ).result,
  ).toMatchObject({ kind: "confirmation_required", warnings: ["low_detail"] });
  expect(low.state.writes).toEqual([]);
});

test("failure at every child/link/source write, failed CAS and uncertain commit never report success and roll back double", async () => {
  const base = fixture({ pending: true });
  await createLaboratoryLinkedWorkService(base).submit(actor, command);
  for (let failAt = 1; failAt <= base.state.writes.length; failAt++) {
    const db = fixture({ failAt, pending: true });
    await expect(
      createLaboratoryLinkedWorkService(db).submit(actor, command),
    ).rejects.toThrow("SYNTHETIC_WRITE_FAILURE");
    expect(db.state.writes).toEqual([]);
    expect(db.state.sourceStatus).toBe("manufacturing");
    expect(db.state.receipts).toEqual({});
  }
  for (const patch of [{ casFailure: true }, { commitFailure: true }]) {
    const db = fixture(patch);
    await expect(
      createLaboratoryLinkedWorkService(db).submit(actor, command),
    ).rejects.toThrow();
    expect(db.state.writes).toEqual([]);
    expect(db.state.sourceStatus).toBe("manufacturing");
  }
});

test("configuration stays disabled; readiness failure is fatal; client verifies actual receipt and never retries transport", async () => {
  expect(laboratoryLinkedEnabled({})).toBe(false);
  expect(() =>
    laboratoryLinkedEnabled({ DENTAL_LAB_LABORATORY_LINKED_ENABLED: "true" }),
  ).toThrow();
  expect(
    laboratoryLinkedEnabled({
      DENTAL_LAB_LABORATORY_LINKED_ENABLED: "true",
      DENTAL_LAB_ORDER_SUBMISSION_ENABLED: "true",
      DENTAL_LAB_ORDER_REQUEST_ENABLED: "true",
    }),
  ).toBe(true);
  await expect(
    assertLaboratoryLinkedReady({
      query: async () => ({ rows: [{ ready: false }] }),
    }),
  ).rejects.toThrow("LABORATORY_LINKED_STORAGE_NOT_READY");
  await assertLaboratoryLinkedReady({
    query: async () => ({ rows: [{ ready: true }] }),
  });
  const transport = vi.fn(async () => ({ status: 503 })),
    client = createLaboratoryLinkedWorkClient(transport),
    signal = new globalThis.AbortController().signal;
  await expect(client.submit(command, signal)).rejects.toThrow();
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport.mock.calls[0][1]).toMatchObject({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal,
  });
  const fake = vi.fn(async () => ({
    status: 200,
    json: async () => ({ ok: true }),
  }));
  await expect(
    createLaboratoryLinkedWorkClient(fake).submit(command, signal),
  ).rejects.toThrow();
});

test("lookup client validates receipt shape and does not retry failed transport", async () => {
  const signal = new AbortController().signal;
  const failed = vi.fn(async () => ({ status: 503 }));
  await expect(
    createLaboratoryLinkedWorkClient(failed).lookup(command, signal),
  ).rejects.toThrow();
  expect(failed).toHaveBeenCalledTimes(1);
  expect(failed.mock.calls[0][0]).toBe(
    "/api/v1/orders/laboratory-linked-receipt",
  );
  expect(JSON.parse(failed.mock.calls[0][1].body)).toEqual(command);
  const foreign = vi.fn(async () => ({
    status: 200,
    json: async () => ({ kind: "submitted", order_id: shade }),
  }));
  await expect(
    createLaboratoryLinkedWorkClient(foreign).lookup(command, signal),
  ).rejects.toThrow();
});

test("9.9 laboratory creates accepted standalone clinic order with one clinic notice and a stable receipt", async () => {
  const db = fixture({
    grants: [
      "orders.read_logistics",
      "orders.read_details",
      "orders.create_for_clinic",
    ],
  });
  const direct = {
    clinic_id: id,
    input: command.input,
    idempotency_key: shade,
    confirmed_warnings: false,
  };
  const service = createLaboratoryLinkedWorkService(db, true);
  const [first, replay] = await Promise.all([
    service.submitStandalone(actor, direct),
    service.submitStandalone(actor, direct),
  ]);
  expect(first.result).toMatchObject({ kind: "submitted", replayed: false });
  expect(replay.result).toMatchObject({
    order_id: first.result.order_id,
    replayed: true,
  });
  const sql = db.state.writes.map(([text]) => text).join("\n");
  expect(sql).toContain("'normal','laboratory'");
  expect(sql).toContain("'accepted',1");
  expect(sql).toContain("'laboratory_order_created'");
  expect(sql).toContain("INSERT INTO public.internal_notifications");
  expect(sql).not.toContain("INSERT INTO public.work_links");
  expect(sql).not.toContain("UPDATE public.orders");
  expect(
    db.state.writes.filter(([text]) =>
      text.startsWith("INSERT INTO public.orders"),
    ),
  ).toHaveLength(1);
  const receipt = db.state.writes.find(([text]) =>
    text.startsWith("INSERT INTO public.submission_receipts"),
  );
  expect(receipt[1][2]).toBe("laboratory_clinic_order");
  expect(
    (await service.submitStandalone(actor, { ...direct, clinic_id: shade }))
      .result.kind,
  ).toBe("conflict");
  expect(
    (
      await service.submitStandalone(actor, {
        ...direct,
        input: { ...direct.input, description: "Another work" },
      })
    ).result.kind,
  ).toBe("conflict");
});

test("9.9 denies absent clinic and missing current right without writing", async () => {
  const direct = {
    clinic_id: id,
    input: command.input,
    idempotency_key: shade,
    confirmed_warnings: false,
  };
  for (const patch of [
    { missing: true },
    { grants: ["orders.read_details"] },
    { profile: "clinic" },
    { suspended: true },
  ]) {
    const db = fixture(patch);
    expect(
      (
        await createLaboratoryLinkedWorkService(db, true).submitStandalone(
          actor,
          direct,
        )
      ).kind,
    ).toBe("denied");
    expect(db.state.writes).toHaveLength(0);
  }
});

test("9.9 clinic selector exposes only minimal authorized rows and client never retries a failed submission", async () => {
  const db = fixture({
    grants: [
      "orders.read_logistics",
      "orders.read_details",
      "orders.create_for_clinic",
    ],
  });
  const listed = await createLaboratoryLinkedWorkService(db, true).clinics(
    actor,
  );
  expect(listed).toEqual({
    items: [{ id, name: "Synthetic clinic" }],
    next_after: null,
  });
  const sql = db.calls.find(([text]) =>
    text.startsWith("SELECT c.id,c.name"),
  )[0];
  expect(sql).toContain("c.review_state='approved' AND NOT c.suspended");
  expect(sql).toContain("a.lifecycle='active'");
  const forbidden = fixture({ grants: ["orders.read_details"] });
  expect(
    await createLaboratoryLinkedWorkService(forbidden).clinics(actor),
  ).toBeNull();
  expect(
    forbidden.calls.some(([text]) => text.startsWith("SELECT c.id,c.name")),
  ).toBe(false);
  const { createLaboratoryClinicClient } =
    await import("../../apps/web/src/features/orders/laboratory-clinic-api.ts");
  const fetcher = vi.fn(async () => ({ status: 503 }));
  await expect(
    createLaboratoryClinicClient(fetcher).submit(
      {
        clinic_id: id,
        input: command.input,
        idempotency_key: shade,
        confirmed_warnings: false,
      },
      new globalThis.AbortController().signal,
    ),
  ).rejects.toThrow("ORDER_SUBMISSION_UNCERTAIN");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/api/v1/orders/laboratory-clinic");
});

test("9.9 keeps the actual account and rolls the order back if either clinic notification cannot be prepared", async () => {
  const direct = {
    clinic_id: shade,
    input: command.input,
    idempotency_key: id,
    confirmed_warnings: false,
  };
  for (const patch of [
    { noticeUnavailable: true },
    { mailUnavailable: true },
  ]) {
    const db = fixture(patch);
    await expect(
      createLaboratoryLinkedWorkService(db, true).submitStandalone(
        actor,
        direct,
      ),
    ).rejects.toThrow();
    expect(db.state.writes).toEqual([]);
    expect(db.state.receipts).toEqual({});
  }
  const db = fixture();
  const service = createLaboratoryLinkedWorkService(db, true);
  const first = await service.submitStandalone(actor, direct);
  await service.submitStandalone(actor, direct);
  const valuesFor = (table) =>
    db.state.writes
      .filter(([sql]) => sql.startsWith("INSERT INTO public." + table + "("))
      .map(([, values]) => values);
  expect(valuesFor("orders")).toEqual([
    [first.result.order_id, shade, actor.accountId, expect.any(String)],
  ]);
  expect(valuesFor("order_status_events")[0].slice(0, 3)).toEqual([
    first.result.order_id,
    shade,
    actor.accountId,
  ]);
  expect(valuesFor("internal_notifications")).toHaveLength(1);
  expect(
    db.state.writes.filter(([sql]) =>
      sql.startsWith("INSERT INTO public.notification_deliveries"),
    ),
  ).toHaveLength(1);
  expect(
    (
      await createLaboratoryLinkedWorkService(fixture()).submitStandalone(
        actor,
        direct,
      )
    ).kind,
  ).toBe("denied");
});

test("9.9 activation requires clinic notices, order tracking and submission", async () => {
  const { laboratoryOrderEnabled } =
    await import("../../apps/api/dist/app/laboratory-order-config.js");
  const valid = {
    DENTAL_LAB_LABORATORY_ORDER_ENABLED: "true",
    DENTAL_LAB_ORDER_TRACKING_ENABLED: "true",
    DENTAL_LAB_ORDER_SUBMISSION_ENABLED: "true",
    DENTAL_LAB_INTERNAL_NOTICES_ENABLED: "true",
  };
  expect(laboratoryOrderEnabled({})).toBe(false);
  expect(laboratoryOrderEnabled(valid)).toBe(true);
  for (const key of Object.keys(valid).slice(1))
    expect(() =>
      laboratoryOrderEnabled({ ...valid, [key]: "false" }),
    ).toThrow();
});
