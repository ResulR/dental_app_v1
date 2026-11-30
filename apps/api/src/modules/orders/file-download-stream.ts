import type { createOrderFileDownloadRepository } from "./file-download.repository.js";
import type { createPrivateObjectStore } from "../files/private-object-store.js";

type Actor = { accountId: string; sessionId: string };
type Repository = ReturnType<typeof createOrderFileDownloadRepository>;
type Store = Awaited<ReturnType<typeof createPrivateObjectStore>>;
// Internal composition only. No HTTP route; the caller must stop a response on
// error and must not cache this generator or its receipt across sessions.
export async function* readAuthorizedOrderFile(
  repository: Repository,
  store: Store,
  actor: Actor,
  request: unknown,
) {
  // Keep one target for the entire stream, even if a caller mutates its input.
  const target = structuredClone(request);
  const initial = await repository.authorize(actor, target);
  if (initial.kind !== "authorized") throw new Error("PRIVATE_DOWNLOAD_DENIED");
  const expected = initial.receipt;
  for await (const block of store.readSealed(
    expected.objectKey,
    expected.sizeBytes,
    expected.sha256,
  )) {
    const current = await repository.authorize(actor, target);
    if (
      current.kind !== "authorized" ||
      current.receipt.objectKey !== expected.objectKey ||
      current.receipt.sizeBytes !== expected.sizeBytes ||
      current.receipt.sha256 !== expected.sha256
    )
      throw new Error("PRIVATE_DOWNLOAD_REVOKED");
    yield block;
  }
}
