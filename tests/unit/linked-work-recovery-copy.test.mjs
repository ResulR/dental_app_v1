import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { LaboratoryLinkedWorkForm } from "../../apps/web/src/features/orders/LaboratoryLinkedWorkForm.tsx";
const id = "91000000-0000-4000-8000-000000000001";
test("linked work offers encrypted recovery after closing its form", () => {
  const html = renderToStaticMarkup(
    createElement(LaboratoryLinkedWorkForm, {
      source: {
        id,
        number: "1",
        clinic_name: "Klinika",
        status: "manufacturing",
        version_id: id,
        revision: 1,
      },
      onFinished: () => {},
    }),
  );
  expect(html).toContain("çelësi ruhen të koduar para dërgimit");
  expect(html).not.toContain("Rimerr rezultatin e së njëjtës kërkesë");
});
test("standalone laboratory order retains the encrypted recovery explanation", () => {
  const html = renderToStaticMarkup(
    createElement(LaboratoryLinkedWorkForm, {
      clinic: { id, name: "Klinika" },
      onFinished: () => {},
    }),
  );
  expect(html).toContain("Kërkesa ruhet e koduar");
});
