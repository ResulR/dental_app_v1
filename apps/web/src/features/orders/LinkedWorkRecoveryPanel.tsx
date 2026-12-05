import { useEffect, useRef, useState } from "react";
import type { OrderTrackingDetail } from "@dental-lab/contracts";
import {
  openLocalVault,
  readVault,
  createVault,
  unlockVault,
  prepareVault,
  readLinkedWorkIntent,
  settleLinkedWorkIntent,
  clearLinkedWorkIntent,
} from "../drafts/index.js";
import type { LaboratoryOrderVault } from "../drafts/index.js";
import { Button } from "../../shared/Button.js";
import { LaboratoryLinkedWorkForm } from "./LaboratoryLinkedWorkForm.js";
import { createLaboratoryLinkedWorkClient } from "./laboratory-linked-api.js";
import { createOrderTrackingClient } from "./tracking-api.js";

const linked = createLaboratoryLinkedWorkClient();
const tracking = createOrderTrackingClient();
type Saved = NonNullable<Awaited<ReturnType<typeof readLinkedWorkIntent>>>;
type Receipt = NonNullable<Saved["reply"]>;

export function LinkedWorkRecoveryPanel({
  accountId,
  source,
  canCancel,
  onInspectOrder,
  onFinished,
}: {
  accountId: string;
  source?: OrderTrackingDetail["order"] | undefined;
  canCancel: boolean;
  onInspectOrder?: (number: string) => void;
  onFinished: (text: string) => void;
}) {
  const vault = useRef<LaboratoryOrderVault | null>(null);
  const prepared = useRef<Awaited<ReturnType<typeof prepareVault>> | null>(
    null,
  );
  const pending = useRef<AbortController | null>(null);
  const [phrase, setPhrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [createMode, setCreateMode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [savedCode, setSavedCode] = useState(false);
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState<LaboratoryOrderVault | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [verified, setVerified] = useState<Receipt | null>(null);
  const [canReplay, setCanReplay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () => () => {
      pending.current?.abort();
      vault.current?.db.close();
      prepared.current = null;
    },
    [],
  );
  async function inspect(context: LaboratoryOrderVault) {
    const record = await readLinkedWorkIntent(context, accountId);
    setSaved(record);
    setVerified(null);
    setCanReplay(false);
    setReady(true);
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
        setMessage("Krijoni kasafortën e këtij konti para dërgimit.");
        return;
      }
      const key = await unlockVault(envelope, accountId, phrase, "phrase");
      const context = { db, envelope, key };
      await inspect(context);
      vault.current?.db.close();
      vault.current = context;
      setOpened(context);
      db = null;
      setPhrase("");
      setMessage("");
    } catch {
      setMessage("Kasaforta nuk u hap. Kontrolloni frazën dhe llogarinë.");
    } finally {
      db?.close();
      setBusy(false);
    }
  }
  async function create() {
    if (busy || phrase.length < 12 || phrase !== confirmation) return;
    setBusy(true);
    try {
      prepared.current = await prepareVault(accountId, phrase);
      setRecoveryCode(prepared.current.recoveryCode);
      setSavedCode(false);
      setPhrase("");
      setConfirmation("");
    } catch {
      setMessage("Kasaforta nuk u përgatit.");
    } finally {
      setBusy(false);
    }
  }
  async function confirmCreation() {
    if (busy || !savedCode || !prepared.current) return;
    setBusy(true);
    let db: IDBDatabase | null = null;
    try {
      db = await openLocalVault();
      await createVault(db, prepared.current.envelope);
      const context = {
        db,
        envelope: prepared.current.envelope,
        key: prepared.current.active,
      };
      await inspect(context);
      vault.current?.db.close();
      vault.current = context;
      setOpened(context);
      db = null;
      prepared.current = null;
      setRecoveryCode("");
      setCreateMode(false);
    } catch {
      setMessage("Krijimi nuk u verifikua. Hapni kasafortën ekzistuese.");
    } finally {
      db?.close();
      setBusy(false);
    }
  }
  async function run(replay: boolean) {
    if (pending.current || !saved || !vault.current || (replay && !canReplay))
      return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setVerified(null);
    setCanReplay(false);
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const current = await readLinkedWorkIntent(vault.current, accountId);
      if (
        !current ||
        current.revision !== saved.revision ||
        JSON.stringify(current.command) !== JSON.stringify(saved.command)
      )
        throw new Error("LINKED_INTENT_CHANGED");
      const origin = await tracking.detail(
        { order_id: current.command.source_order_id },
        controller.signal,
      );
      if (origin.order.id !== current.command.source_order_id)
        throw new Error("LINKED_SOURCE_SCOPE");
      if (
        current.command.kind === "replacement" &&
        origin.order.status === "manufacturing" &&
        !canCancel
      )
        throw new Error("LINKED_CANCEL_PERMISSION");
      // Always consult the authoritative receipt before any manual replay.
      const found = await linked.lookup(current.command, controller.signal);
      if (found.kind === "conflict") throw new Error("LINKED_RECEIPT_CONFLICT");
      if (found.kind === "submitted") {
        if (found.order_id === origin.order.id || !found.replayed)
          throw new Error("LINKED_RECEIPT_SCOPE");
        const child = await tracking.detail(
          { order_id: found.order_id },
          controller.signal,
        );
        if (child.order.id !== found.order_id)
          throw new Error("LINKED_CHILD_SCOPE");
        if (
          current.state === "settled" &&
          current.reply &&
          (current.reply.order_id !== found.order_id ||
            current.reply.number !== found.number ||
            current.reply.received_at !== found.received_at)
        )
          throw new Error("LINKED_RECEIPT_CONFLICT");
        if (current.state === "uncertain")
          await settleLinkedWorkIntent(
            vault.current,
            accountId,
            current.command,
            found,
          );
        setSaved(await readLinkedWorkIntent(vault.current, accountId));
        setVerified(found);
        setMessage("Fatura u verifikua. Puna e lidhur është regjistruar.");
        return;
      }
      if (current.state === "settled")
        throw new Error("LINKED_RECEIPT_MISSING");
      const valid =
        origin.order.version_id ===
          current.command.expected_source_version_id &&
        origin.order.revision === current.command.expected_source_revision &&
        ["manufacturing", "completed", "delivered"].includes(
          origin.order.status,
        );
      if (!valid) throw new Error("LINKED_SOURCE_CHANGED");
      if (!replay) {
        setCanReplay(true);
        setMessage(
          "Nuk ka faturë. Burimi u riverifikua; mund të riprovoni shprehimisht të njëjtën kërkesë.",
        );
        return;
      }
      const reply = await linked.submit(current.command, controller.signal);
      if (reply.kind !== "submitted" || reply.order_id === origin.order.id) {
        setMessage(
          "Kërkesa nuk u konfirmua. Gjurma ruhet; kontrolloni burimin dhe faturën.",
        );
        return;
      }
      const child = await tracking.detail(
        { order_id: reply.order_id },
        controller.signal,
      );
      if (child.order.id !== reply.order_id)
        throw new Error("LINKED_CHILD_SCOPE");
      await settleLinkedWorkIntent(
        vault.current,
        accountId,
        current.command,
        reply,
      );
      setSaved(await readLinkedWorkIntent(vault.current, accountId));
      setVerified(reply);
      setMessage("Fatura u verifikua. Puna e lidhur është regjistruar.");
      onFinished(`Puna Nr. ${reply.number} u regjistrua. Ringarkoni listën.`);
    } catch {
      setMessage(
        "Kontrolli nuk u konfirmua. Gjurma e koduar ruhet. Kontrolloni lejet dhe lidhjen përpara një prove tjetër.",
      );
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setBusy(false);
    }
  }
  async function clear() {
    if (!verified || !vault.current || busy || !saved) return;
    setBusy(true);
    try {
      await clearLinkedWorkIntent(vault.current, accountId);
      setSaved(null);
      setVerified(null);
      setMessage("Gjurma e përfunduar u hoq.");
    } catch {
      setMessage("Gjurma nuk u hoq.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Rikuperimi i punës së lidhur">
      <h3>Punë e lidhur nga laboratori</h3>
      {!ready && (
        <div>
          {!recoveryCode ? (
            <>
              <label>
                Fraza e kasafortës{" "}
                <input
                  type="password"
                  autoComplete="off"
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value)}
                />
              </label>
              {createMode && (
                <label>
                  Konfirmoni frazën{" "}
                  <input
                    type="password"
                    autoComplete="off"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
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
              <output>{recoveryCode}</output>
              <label>
                <input
                  type="checkbox"
                  checked={savedCode}
                  onChange={(e) => setSavedCode(e.target.checked)}
                />{" "}
                E ruajta kodin
              </label>
              <Button
                disabled={busy || !savedCode}
                onClick={() => void confirmCreation()}
              >
                Krijo kasafortën
              </Button>
            </>
          )}
        </div>
      )}
      {ready && saved && (
        <div>
          <p role="status">
            Kërkesë e koduar për burimin {saved.command.source_order_id}. Asnjë
            ridërgim automatik.
          </p>
          <Button disabled={busy || sending} onClick={() => void run(false)}>
            Kërko faturën dhe riverifiko të drejtat
          </Button>
          {canReplay && (
            <Button disabled={busy} onClick={() => void run(true)}>
              Riprovo të njëjtën kërkesë
            </Button>
          )}
          {verified && (
            <>
              <p role="status">Fatura e verifikuar: Nr. {verified.number}</p>
              {onInspectOrder && (
                <Button onClick={() => onInspectOrder(verified.number)}>
                  Hap punën në ndjekje
                </Button>
              )}
              <Button disabled={busy} onClick={() => void clear()}>
                Hiq gjurmën e konfirmuar
              </Button>
            </>
          )}
        </div>
      )}
      {ready && !saved && source && (
        <LaboratoryLinkedWorkForm
          key={`${source.id}:${source.revision}`}
          source={source}
          accountId={accountId}
          vault={opened!}
          canCancel={canCancel}
          onSendingChange={setSending}
          onSendingEnd={() => {
            if (vault.current) void inspect(vault.current);
          }}
          onFinished={onFinished}
        />
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
