export function emailQueueRetryEnabled(env: NodeJS.ProcessEnv) {
  const flag = env.DENTAL_LAB_EMAIL_QUEUE_RETRY_ENABLED;
  if (flag === undefined || flag === "false") return false;
  if (flag !== "true" || env.DENTAL_LAB_EMAIL_QUEUE_READ_ENABLED !== "true")
    throw new Error("INVALID_EMAIL_QUEUE_RETRY_CONFIG");
  return true;
}
