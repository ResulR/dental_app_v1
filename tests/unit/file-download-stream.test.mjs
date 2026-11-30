import { expect, test } from "vitest";
import { readAuthorizedOrderFile } from "../../apps/api/src/modules/orders/file-download-stream.ts";
const receipt = {
  objectKey: "a".repeat(64),
  sizeBytes: 2,
  sha256: "b".repeat(64),
};
test("private reader checks current authority per block and stops after revocation", async () => {
  let checks = 0;
  const repository = {
    authorize: async () =>
      ++checks <= 2 ? { kind: "authorized", receipt } : { kind: "denied" },
  };
  const store = {
    async *readSealed() {
      yield Buffer.from("a");
      yield Buffer.from("b");
    },
  };
  const iterator = readAuthorizedOrderFile(
    repository,
    store,
    { accountId: "a", sessionId: "s" },
    {},
  );
  expect((await iterator.next()).value.toString()).toBe("a");
  await expect(iterator.next()).rejects.toThrow("PRIVATE_DOWNLOAD_REVOKED");
  expect(checks).toBe(3);
});
test("private reader refuses a changed object receipt before releasing bytes", async () => {
  let checks = 0;
  const repository = {
    authorize: async () => ({
      kind: "authorized",
      receipt:
        ++checks === 1 ? receipt : { ...receipt, objectKey: "c".repeat(64) },
    }),
  };
  const store = {
    async *readSealed() {
      yield Buffer.from("a");
    },
  };
  const iterator = readAuthorizedOrderFile(
    repository,
    store,
    { accountId: "a", sessionId: "s" },
    {},
  );
  await expect(iterator.next()).rejects.toThrow("PRIVATE_DOWNLOAD_REVOKED");
  expect(checks).toBe(2);
});
