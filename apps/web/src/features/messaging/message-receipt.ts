import type {
  GeneralMessagePageSchema,
  MessageHistoryResultSchema,
  MessageSubmissionResult,
} from "@dental-lab/contracts";

type Page = ReturnType<typeof GeneralMessagePageSchema.parse>;
type Receipt = Extract<MessageSubmissionResult, { kind: "sent" }>;
export function confirmsMessageReceipt(
  page: Page,
  conversationId: string,
  originalBody: string,
  reply: Receipt,
) {
  return (
    page.conversation_id === conversationId &&
    page.messages.some(
      (row) =>
        row.id === reply.message_id &&
        row.sequence_number === reply.sequence_number &&
        row.created_at === reply.created_at &&
        row.own &&
        row.revision === 1 &&
        !row.hidden &&
        !row.edited &&
        row.body === originalBody,
    )
  );
}

// A concurrent edit or hide can replace the visible body before a lost send
// response is reconciled. The immutable first version remains available to
// the same author through the conversation-scoped history endpoint.
export function confirmsOriginalMessageVersion(
  page: Page,
  conversationId: string,
  originalBody: string,
  reply: Receipt,
  history: ReturnType<typeof MessageHistoryResultSchema.parse>,
) {
  return (
    page.conversation_id === conversationId &&
    page.messages.some(
      (row) =>
        row.id === reply.message_id &&
        row.sequence_number === reply.sequence_number &&
        row.created_at === reply.created_at &&
        row.own &&
        row.revision > 1,
    ) &&
    history.versions.some(
      (version) =>
        version.version_number === 1 && version.body === originalBody,
    )
  );
}
