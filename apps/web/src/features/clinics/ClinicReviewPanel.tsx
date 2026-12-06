import {
  nextPageHistory,
  previousPage,
} from "../../shared/page-cursor-history.js";
import { ClinicProfilePanel } from "./ClinicProfilePanel.js";
import { useEffect, useRef, useState } from "react";
import type { ClinicReviewQueue } from "@dental-lab/contracts";
import { Button } from "../../shared/Button.js";
import { createClinicReviewClient } from "./review-api.js";
const api = createClinicReviewClient();
export function ClinicReviewPanel({
  initialClinic,
  onApplied,
}: {
  initialClinic?: ClinicReviewQueue["items"][number];
  onApplied?: () => void;
} = {}) {
  const [queue, setQueue] = useState<ClinicReviewQueue | null>(null);
  const [previousCursors, setPreviousCursors] = useState<string[]>([]);
  const [currentAfter, setCurrentAfter] = useState<string | undefined>();
  const [selected, setSelected] = useState<
    ClinicReviewQueue["items"][number] | null
  >(initialClinic ?? null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState<{
    id: string;
    name: string;
    expected_revision: number;
    decision: "approved" | "refused";
    reason?: string;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  async function operation(work: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setMessage("");
    const timer = setTimeout(() => c.abort(), 8000);
    try {
      await work(c.signal);
    } catch {
      if (pending.current === c)
        setMessage(
          "Veprimi nuk u konfirmua. Ringarkoni listën para se të provoni sërish.",
        );
    } finally {
      clearTimeout(timer);
      if (pending.current === c) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  async function load(after?: string, previous: string[] = []) {
    if (pending.current) return;
    setQueue(null);
    setSelected(null);
    setReason("");
    setUncertain(null);
    await operation(async (signal) => {
      const result = await api.pending(signal, after);
      if (signal.aborted) return;
      setQueue(result);
      if (result) {
        setPreviousCursors(previous);
        setCurrentAfter(after);
      }
      if (!result)
        setMessage("Lista nuk është e disponueshme ose nuk keni leje.");
    });
  }
  async function decide(decision: "approved" | "refused") {
    if (!selected || pending.current) return;
    const current = selected;
    const request = {
      expected_revision: current.revision,
      decision,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    };
    setUncertain({ id: current.id, name: current.name, ...request });
    setQueue(null);
    setSelected(null);
    setReason("");
    await operation(async (signal) => {
      const result = await api.decide(current.id, request, signal);
      if (signal.aborted) return;
      if (result !== "uncertain") setUncertain(null);
      if (result === "applied" && onApplied) {
        onApplied();
        return;
      }
      setMessage(
        result === "applied"
          ? "Vendimi u ruajt. Ringarkoni listën."
          : result === "conflict"
            ? "Kërkesa ka ndryshuar. Ringarkoni listën."
            : result === "denied"
              ? "Nuk keni leje për këtë veprim."
              : "Vendimi nuk u konfirmua. Ringarkoni listën.",
      );
    });
  }
  async function recover() {
    if (!uncertain) return;
    const request = uncertain;
    await operation(async (signal) => {
      const receipt = await api.receipt(
        request.id,
        {
          expected_revision: request.expected_revision,
          decision: request.decision,
          ...(request.reason !== undefined ? { reason: request.reason } : {}),
        },
        signal,
      );
      if (signal.aborted) return;
      if (
        receipt.kind === "confirmed" &&
        receipt.decision === request.decision &&
        receipt.revision === request.expected_revision + 1
      ) {
        setUncertain(null);
        setMessage(
          `Vendimi për ${request.name} u verifikua: ${receipt.decision === "approved" ? "miratuar" : "refuzuar"}, r${receipt.revision}.`,
        );
        onApplied?.();
      } else if (receipt.kind === "missing") {
        setMessage(
          "Nuk ka vendim të regjistruar. Ringarkoni listën përpara një veprimi të ri.",
        );
      } else {
        setMessage(
          "Vendimi ose rishikimi nuk përputhet. Mos e përsëritni; kontrolloni historikun.",
        );
      }
    });
  }
  return (
    <section aria-label="Miratimi i klinikave">
      <h3>Klinikat në pritje</h3>
      <Button
        disabled={busy}
        onClick={() => {
          void load();
        }}
      >
        Ngarko kërkesat
      </Button>
      {message && <p role="status">{message}</p>}
      {uncertain && (
        <Button disabled={busy} onClick={() => void recover()}>
          Kërko faturën e vendimit për {uncertain.name}
        </Button>
      )}
      {queue && (
        <>
          <ul>
            {queue.items.map((item) => (
              <li key={item.id}>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setSelected(item);
                    setReason("");
                  }}
                >
                  {item.name}
                </Button>
              </li>
            ))}
          </ul>
          {queue.items.length === 0 && <p>Nuk ka kërkesa në këtë faqe.</p>}
          {previousCursors.length > 0 && (
            <Button
              disabled={busy}
              onClick={() => {
                const previous = previousPage(previousCursors);
                void load(previous.after, previous.history);
              }}
            >
              Faqja e mëparshme
            </Button>
          )}
          {queue.next_after && (
            <Button
              disabled={busy}
              onClick={() => {
                void load(
                  queue.next_after ?? undefined,
                  nextPageHistory(previousCursors, currentAfter),
                );
              }}
            >
              Faqja tjetër
            </Button>
          )}
        </>
      )}
      {selected && (
        <ClinicProfilePanel key={selected.id} clinicId={selected.id} />
      )}
      {selected && (
        <fieldset disabled={busy}>
          <legend>{selected.name}</legend>
          <label>
            Arsyeja (opsionale)
            <textarea
              value={reason}
              maxLength={2000}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button
            onClick={() => {
              void decide("approved");
            }}
          >
            Mirato klinikën
          </Button>
          <Button
            onClick={() => {
              void decide("refused");
            }}
          >
            Refuzo regjistrimin
          </Button>
        </fieldset>
      )}
    </section>
  );
}
