import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../shared/Button.js";
import {
  openLocalVault,
  readVault,
  unlockVault,
  prepareVault,
  createVault,
} from "../drafts/index.js";
import type { LaboratoryOrderVault } from "../drafts/index.js";
import {
  readLocalDraft,
  saveLocalDraft,
  deleteLocalDraft,
} from "../drafts/local-vault.js";
const recordId = "email-retry-intent";
const intentSchema = z.strictObject({
  accountId: z.uuid(),
  deliveryId: z.uuid(),
  requestId: z.uuid(),
});
type Intent = z.infer<typeof intentSchema> & { revision: number };
async function call(action: "reserve" | "receipt", intent: Intent) {
  const response = await fetch(`/api/v1/notifications/email-queue/${action}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      delivery_id: intent.deliveryId,
      request_id: intent.requestId,
    }),
  });
  if (!response.ok) throw new Error("RETRY_UNCERTAIN");
  return z
    .discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("reserved"),
        state: z.string().optional(),
        attempt_count: z.number().optional(),
      }),
      z.strictObject({
        kind: z.enum(["unconfirmed", "uncertain", "obsolete", "unavailable"]),
      }),
    ])
    .parse(await response.json());
}
export function EmailRetryControl({
  accountId,
  deliveryId,
  onChanged,
  canReserve,
}: {
  accountId: string;
  deliveryId: string;
  canReserve: boolean;
  onChanged: () => void;
}) {
  const [phrase, setPhrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [recovery, setRecovery] = useState("");
  const [saved, setSaved] = useState(false);
  const [createMode, setCreateMode] = useState(false);
  const [ready, setReady] = useState(false);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [armed, setArmed] = useState(false);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const vault = useRef<LaboratoryOrderVault | null>(null);
  const prepared = useRef<Awaited<ReturnType<typeof prepareVault>> | null>(
    null,
  );
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      vault.current?.db.close();
      vault.current = null;
    },
    [],
  );
  async function recoverIntent(v: LaboratoryOrderVault) {
    const row = await readLocalDraft<unknown>(
      v.db,
      v.envelope,
      v.key,
      recordId,
    );
    if (row) {
      if (row.remote) throw new Error("INVALID_RETRY_INTENT");
      const parsed = intentSchema.parse(row.value);
      if (parsed.accountId !== accountId)
        throw new Error("INVALID_RETRY_ACCOUNT");
      setIntent({ ...parsed, revision: row.revision });
    }
  }
  async function unlock() {
    if (busy) return;
    setBusy(true);
    let db: IDBDatabase | null = null;
    try {
      db = await openLocalVault();
      const envelope = await readVault(db, accountId);
      if (!envelope) {
        setCreateMode(true);
        setMessage("Krijoni kasafortën e këtij konti.");
        return;
      }
      const key = await unlockVault(envelope, accountId, phrase, "phrase");
      const next = { db, envelope, key };
      await recoverIntent(next);
      vault.current?.db.close();
      vault.current = next;
      db = null;
      setReady(true);
      setPhrase("");
      setMessage("");
    } catch {
      setMessage("Kasaforta nuk u hap ose qëllimi i ruajtur nuk u verifikua.");
    } finally {
      db?.close();
      setBusy(false);
    }
  }
  async function create() {
    if (busy || phrase.length < 12 || phrase !== confirm) return;
    setBusy(true);
    try {
      prepared.current = await prepareVault(accountId, phrase);
      setRecovery(prepared.current.recoveryCode);
      setPhrase("");
      setConfirm("");
    } catch {
      setMessage("Kasaforta nuk u përgatit.");
    } finally {
      setBusy(false);
    }
  }
  async function finishCreation() {
    if (busy || !saved || !prepared.current) return;
    setBusy(true);
    let db: IDBDatabase | null = null;
    try {
      db = await openLocalVault();
      await createVault(db, prepared.current.envelope);
      const next = {
        db,
        envelope: prepared.current.envelope,
        key: prepared.current.active,
      };
      vault.current = next;
      db = null;
      prepared.current = null;
      setRecovery("");
      setReady(true);
      setCreateMode(false);
    } catch {
      setMessage("Krijimi nuk u verifikua. Hapni kasafortën ekzistuese.");
    } finally {
      db?.close();
      setBusy(false);
    }
  }
  async function reserve() {
    if (!armed || !ready || !vault.current || intent || inFlight.current)
      return;
    inFlight.current = true;
    setBusy(true);
    try {
      const current = await readLocalDraft(
        vault.current.db,
        vault.current.envelope,
        vault.current.key,
        recordId,
      );
      if (current) throw new Error("PENDING_INTENT");
      const value = intentSchema.parse({
        accountId,
        deliveryId,
        requestId: crypto.randomUUID(),
      });
      const revision = await saveLocalDraft(
        vault.current.db,
        vault.current.envelope,
        vault.current.key,
        value,
        0,
        null,
        recordId,
      );
      const next = { ...value, revision };
      setIntent(next);
      setArmed(false);
      const result = await call("reserve", next);
      setMessage(
        result.kind === "reserved"
          ? "Rezervimi u konfirmua. Kontrolloni reçetën."
          : "Rezervimi u refuzua: " + result.kind,
      );
      onChanged();
    } catch {
      setMessage(
        "Rezultati është i pasigurt. Lexoni reçetën; mos e përsëritni rezervimin.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function receipt() {
    if (!intent || intent.deliveryId !== deliveryId || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await call("receipt", intent);
      setVerified(result.kind === "reserved");
      setMessage(
        result.kind === "reserved"
          ? `Reçeta u gjet: ${result.state} · tentativa ${result.attempt_count}`
          : "Nuk ka reçetë të konfirmuar. Kërkoni verifikim; mos e ridërgoni automatikisht.",
      );
      onChanged();
    } catch {
      setMessage("Reçeta nuk u lexua ose lejet ndryshuan.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function clear() {
    if (!intent || !vault.current || busy || !verified) return;
    setBusy(true);
    try {
      await deleteLocalDraft(
        vault.current.db,
        vault.current.envelope,
        intent.revision,
        recordId,
      );
      setIntent(null);
      setVerified(false);
      setMessage("Gjurma lokale u hoq.");
    } catch {
      setMessage("Gjurma nuk u hoq.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      {!ready &&
        (!recovery ? (
          <>
            <label>
              Fraza e kasafortës
              <input
                type="password"
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
              />
            </label>
            {createMode && (
              <label>
                Konfirmoni frazën
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
            )}
            <Button
              disabled={busy || !phrase}
              onClick={() => void (createMode ? create() : unlock())}
            >
              {createMode ? "Përgatit kasafortën" : "Hap kasafortën"}
            </Button>
          </>
        ) : (
          <>
            <p>Ruajeni kodin e rikuperimit jashtë pajisjes.</p>
            <output>{recovery}</output>
            <label>
              <input
                type="checkbox"
                checked={saved}
                onChange={(e) => setSaved(e.target.checked)}
              />{" "}
              E ruajta kodin
            </label>
            <Button
              disabled={busy || !saved}
              onClick={() => void finishCreation()}
            >
              Krijo kasafortën
            </Button>
          </>
        ))}
      {ready && intent && (
        <>
          <p>Qëllim i ruajtur për {intent.deliveryId}.</p>
          <Button
            disabled={busy || intent.deliveryId !== deliveryId}
            onClick={() => void receipt()}
          >
            Rilexo reçetën pa rezervim të ri
          </Button>
          <Button disabled={busy || !verified} onClick={() => void clear()}>
            Hiq gjurmën lokale
          </Button>
        </>
      )}
      {ready && !intent && canReserve && (
        <>
          <label>
            <input
              type="checkbox"
              checked={armed}
              onChange={(e) => setArmed(e.target.checked)}
            />{" "}
            Konfirmoj rezervimin e një prove tjetër vetëm për dështim
            përfundimtar.
          </label>
          <Button disabled={busy || !armed} onClick={() => void reserve()}>
            Rezervo përsëritjen
          </Button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
