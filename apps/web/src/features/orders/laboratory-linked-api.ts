import {
  LaboratoryLinkedWorkSchema,
  LaboratoryLinkedWorkResultSchema,
  LaboratoryLinkedReceiptResultSchema,
} from "@dental-lab/contracts";
export function createLaboratoryLinkedWorkClient(
  transport: typeof fetch = fetch,
) {
  return {
    async lookup(raw: unknown, signal: AbortSignal) {
      const command = LaboratoryLinkedWorkSchema.parse(raw);
      const response = await transport(
        "/api/v1/orders/laboratory-linked-receipt",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(command),
          signal,
        },
      );
      if (response.status !== 200 || signal.aborted)
        throw new Error("LINKED_RECEIPT_UNVERIFIED");
      return LaboratoryLinkedReceiptResultSchema.parse(await response.json());
    },
    async submit(raw: unknown, signal: AbortSignal) {
      const input = LaboratoryLinkedWorkSchema.parse(raw);
      const response = await transport("/api/v1/orders/laboratory-linked", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal,
      });
      if (response.status !== 200)
        throw new Error("ORDER_SUBMISSION_UNCERTAIN");
      const result = LaboratoryLinkedWorkResultSchema.parse(
        await response.json(),
      );
      if (signal.aborted) throw new Error("ORDER_SUBMISSION_UNCERTAIN");
      return result;
    },
  };
}
