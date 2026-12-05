import {
  LaboratoryLinkedWorkSchema,
  LaboratoryLinkedWorkResultSchema,
  type LaboratoryLinkedWork,
} from "@dental-lab/contracts";
import {
  readLocalDraft,
  saveLocalDraft,
  deleteLocalDraft,
} from "./local-vault.js";
import type { LaboratoryOrderVault } from "./laboratory-order-intent.js";
const recordId = "laboratory-linked-work";
type Receipt = Extract<
  ReturnType<typeof LaboratoryLinkedWorkResultSchema.parse>,
  { kind: "submitted" }
>;
export function parseLinkedWorkIntent(
  raw: unknown,
  revision: number,
  accountId: string,
) {
  if (
    !raw ||
    typeof raw !== "object" ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    throw new Error("LINKED_INTENT_INVALID");
  const value = raw as Record<string, unknown>;
  const command = LaboratoryLinkedWorkSchema.safeParse(value.command);
  const reply =
    value.reply === null
      ? null
      : LaboratoryLinkedWorkResultSchema.safeParse(value.reply);
  if (
    value.accountId !== accountId ||
    !command.success ||
    value.sourceId !== command.data.source_order_id ||
    !["uncertain", "settled"].includes(String(value.state)) ||
    (value.state === "uncertain" && reply !== null) ||
    (value.state === "settled" &&
      (!reply?.success || reply.data.kind !== "submitted"))
  )
    throw new Error("LINKED_INTENT_INVALID");
  return {
    state: value.state as "uncertain" | "settled",
    command: command.data,
    reply:
      reply?.success && reply.data.kind === "submitted" ? reply.data : null,
    revision,
  };
}
export async function readLinkedWorkIntent(
  vault: LaboratoryOrderVault,
  accountId: string,
) {
  if (vault.envelope.accountId !== accountId)
    throw new Error("LINKED_INTENT_ACCOUNT");
  const record = await readLocalDraft<unknown>(
    vault.db,
    vault.envelope,
    vault.key,
    recordId,
  );
  if (!record) return null;
  if (record.remote) throw new Error("LINKED_INTENT_INVALID");
  return parseLinkedWorkIntent(record.value, record.revision, accountId);
}
export async function storeLinkedWorkIntent(
  vault: LaboratoryOrderVault,
  accountId: string,
  command: LaboratoryLinkedWork,
) {
  if (await readLinkedWorkIntent(vault, accountId))
    throw new Error("LINKED_INTENT_PENDING");
  const parsed = LaboratoryLinkedWorkSchema.parse(command);
  await saveLocalDraft(
    vault.db,
    vault.envelope,
    vault.key,
    {
      state: "uncertain",
      accountId,
      sourceId: parsed.source_order_id,
      command: parsed,
      reply: null,
    },
    0,
    null,
    recordId,
  );
  return readLinkedWorkIntent(vault, accountId);
}
export async function settleLinkedWorkIntent(
  vault: LaboratoryOrderVault,
  accountId: string,
  command: LaboratoryLinkedWork,
  reply: Receipt,
) {
  const current = await readLinkedWorkIntent(vault, accountId);
  if (
    current?.state !== "uncertain" ||
    JSON.stringify(current.command) !== JSON.stringify(command) ||
    reply.kind !== "submitted"
  )
    throw new Error("LINKED_INTENT_CONFLICT");
  await saveLocalDraft(
    vault.db,
    vault.envelope,
    vault.key,
    {
      state: "settled",
      accountId,
      sourceId: command.source_order_id,
      command,
      reply,
    },
    current.revision,
    null,
    recordId,
  );
  return readLinkedWorkIntent(vault, accountId);
}
export async function clearLinkedWorkIntent(
  vault: LaboratoryOrderVault,
  accountId: string,
) {
  const current = await readLinkedWorkIntent(vault, accountId);
  if (current?.state !== "settled") throw new Error("LINKED_INTENT_PENDING");
  await deleteLocalDraft(vault.db, vault.envelope, current.revision, recordId);
}
