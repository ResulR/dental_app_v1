import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { showRetouchEntry } from "../../apps/web/src/features/orders/retouch-entry.ts";

test("a delivered work exposes one retouch entry when its detail is open", () => {
  expect(showRetouchEntry(true, "delivered", "work-a", undefined, "list")).toBe(
    true,
  );
  expect(showRetouchEntry(true, "delivered", "work-a", "work-a", "list")).toBe(
    false,
  );
  expect(
    showRetouchEntry(true, "delivered", "work-a", "work-a", "detail"),
  ).toBe(true);
  expect(showRetouchEntry(true, "delivered", "work-b", "work-a", "list")).toBe(
    true,
  );
});
test("no retouch entry for laboratory or a work that is not delivered", () => {
  for (const status of ["pending", "rejected", "cancelled", "completed"]) {
    expect(showRetouchEntry(true, status, "work-a", undefined, "list")).toBe(
      false,
    );
    expect(showRetouchEntry(true, status, "work-a", "work-a", "detail")).toBe(
      false,
    );
  }
  expect(
    showRetouchEntry(false, "delivered", "work-a", "work-a", "detail"),
  ).toBe(false);
});

test("uncertain retouch replay remains actionable outside the disabled form", () => {
  const ui = readFileSync(new URL("../../apps/web/src/features/orders/OrderRetouchForm.tsx", import.meta.url), "utf8");
  const disabledForm = ui.indexOf("<fieldset disabled={busy || uncertain || !vaultReady}>");
  const end = ui.indexOf("</fieldset>", disabledForm);
  const replay = ui.indexOf("{uncertain && (");
  expect(disabledForm).toBeGreaterThan(-1);
  expect(replay).toBeGreaterThan(end);
  expect(ui.slice(replay)).toContain("onClick={() => void submit()}");
});

test("repeated unlock clicks cannot close an active vault handle", () => {
  const ui = readFileSync(new URL("../../apps/web/src/features/orders/OrderRetouchForm.tsx", import.meta.url), "utf8");
  expect(ui).toContain("if (unlocking.current) return;");
  expect(ui).toContain("unlocking.current = true;");
  expect(ui).toContain("unlocking.current = false;");
});

test("a recovered confirmed retouch requires an explicit tracking action", () => {
  const ui = readFileSync(new URL("../../apps/web/src/features/orders/OrderRetouchForm.tsx", import.meta.url), "utf8");
  expect(ui).toContain('saved.reply?.kind === "submitted"');
  expect(ui).toContain('onClick={() => onFinished({ ...recoveredReceipt');
  expect(ui).not.toMatch(/setRecoveredReceipt\([^)]*\);\s*onFinished\(/);
});

test("retouch replay is pinned to the displayed source and unlocked account", () => {
  const form = readFileSync(new URL("../../apps/web/src/features/orders/OrderRetouchForm.tsx", import.meta.url), "utf8");
  const tracking = readFileSync(new URL("../../apps/web/src/features/orders/OrderTrackingPanel.tsx", import.meta.url), "utf8");
  expect(form).toContain("command.input.source_order_id !== sourceId");
  expect(form).toContain("vault.current.envelope.accountId !== accountId");
  expect(tracking).toContain("key={`${accountId}:${row.id}`}");
  expect(tracking).toContain("key={`${accountId}:${detail.order.id}`}");
});
