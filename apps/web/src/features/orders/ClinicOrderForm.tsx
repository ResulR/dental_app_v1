import { createOrderSubmissionClient } from "./submission-api.js";
import { uniqueDraftTeeth } from "./unique-draft-teeth.js";
import {
  OrderSubmissionSchema,
  type OrderSubmissionResultSchema,
} from "@dental-lab/contracts";
import { useEffect, useRef, useState } from "react";
import {
  FDI,
  OrderPreflightInputSchema,
  ToothSchema,
  DraftPayloadSchema,
} from "@dental-lab/contracts";
import type {
  ActiveCatalogItemSchema,
  OrderEditView,
  CatalogKindSchema,
  OrderPreflightResultSchema,
  OrderSimilarityResultSchema,
} from "@dental-lab/contracts";
import { createCatalogClient } from "../catalog/index.js";
import { appendActiveCatalogPage } from "../catalog/active-catalog-page.js";
import { createOrderPreflightClient } from "./preflight-api.js";
import { createOrderSimilarityClient } from "./similarity-api.js";
import { Button } from "../../shared/Button.js";
import { ClinicDraftVault } from "../drafts/index.js";
import type { SubmissionStorePort } from "../drafts/index.js";
type Kind = ReturnType<typeof CatalogKindSchema.parse>;
type Item = ReturnType<typeof ActiveCatalogItemSchema.parse>;
type Tooth = ReturnType<typeof ToothSchema.parse>;
const catalog = createCatalogClient(),
  api = createOrderPreflightClient(),
  similarityApi = createOrderSimilarityClient(),
  submissionApi = createOrderSubmissionClient();
const kinds: Kind[] = ["material", "shade", "work_type"];
const labels: Record<Kind, string> = {
  material: "Materiali",
  shade: "Ngjyra",
  work_type: "Lloji i punës (opsional)",
};
const issues = {
  catalog_forbidden: "Referencë e ndaluar: nuk lejohet dërgimi ose pranimi.",
  catalog_missing: "Referenca nuk u gjet ose kategoria nuk përputhet.",
  files_not_ready: "Skedarët nuk janë verifikuar.",
  catalog_unavailable:
    "Referencë e padisponueshme: pranimi përjashtimor kërkon arsyetim dhe konfirmim nga laboratori.",
  low_detail: "Nuk janë zgjedhur dhëmbë dhe përshkrimi është bosh.",
};
export function ClinicOrderForm({
  onInspectOrder,
  accountId,
  duplicateSource,
}: {
  onInspectOrder?: (number: string) => void;
  accountId: string;
  duplicateSource?: OrderEditView;
}) {
  const [first, setFirst] = useState(
      duplicateSource?.input.patient.first_name ?? "",
    ),
    [last, setLast] = useState(duplicateSource?.input.patient.last_name ?? ""),
    [reference, setReference] = useState(
      duplicateSource?.input.patient.internal_reference ?? "",
    ),
    [date, setDate] = useState(
      duplicateSource?.input.requested_delivery_date ?? "",
    ),
    [description, setDescription] = useState(
      duplicateSource?.input.description ?? "",
    );
  const [selected, setSelected] = useState<Record<Kind, string>>({
    material: duplicateSource?.input.material_id ?? "",
    shade: duplicateSource?.input.shade_id ?? "",
    work_type: duplicateSource?.input.work_type_id ?? "",
  });
  const [entries, setEntries] = useState<Record<Kind, Item[]>>({
    material: [],
    shade: [],
    work_type: [],
  });
  const [cursors, setCursors] = useState<Partial<Record<Kind, string | null>>>(
    {},
  );
  const [teeth, setTeeth] = useState<Tooth[]>(
      duplicateSource?.input.teeth ?? [],
    ),
    [result, setResult] = useState<ReturnType<
      typeof OrderPreflightResultSchema.parse
    > | null>(null);
  const [similar, setSimilar] = useState<ReturnType<
    typeof OrderSimilarityResultSchema.parse
  > | null>(null);
  const [similarityUnavailable, setSimilarityUnavailable] = useState(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [submission, setSubmission] = useState<ReturnType<
    typeof OrderSubmissionResultSchema.parse
  > | null>(null);
  const [intent, setIntent] = useState<ReturnType<
    typeof OrderSubmissionSchema.parse
  > | null>(null);
  const [ack, setAck] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const connectionChanged = () => {
      setOnline(navigator.onLine);
      // A previous preflight cannot authorize a submission after disconnection.
      setResult(null);
      setSimilar(null);
      setAck(false);
    };
    window.addEventListener("online", connectionChanged);
    window.addEventListener("offline", connectionChanged);
    return () => {
      window.removeEventListener("online", connectionChanged);
      window.removeEventListener("offline", connectionChanged);
    };
  }, []);
  const frozen = busy || intent !== null || submission?.kind === "submitted";
  const pending = useRef<AbortController | null>(null);
  const submissionStoreRef = useRef<SubmissionStorePort | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  function edit() {
    setSubmission(null);
    setAck(false);
    setResult(null);
    setSimilar(null);
    setSimilarityUnavailable(false);
    setMessage("");
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage("");
    setResult(null);
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      await work(controller.signal);
    } catch {
      if (pending.current === controller)
        setMessage(
          "Kontrolli nuk u përfundua. Të dhënat mbeten vetëm në këtë ekran; nuk është dërguar asnjë porosi.",
        );
    } finally {
      clearTimeout(timer);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  async function load(kind: Kind, next = false) {
    await run(async (signal) => {
      const page = await catalog.list(
        kind,
        signal,
        next ? (cursors[kind] ?? undefined) : undefined,
      );
      if (signal.aborted) return;
      const after = cursors[kind];
      const merged =
        next && after
          ? appendActiveCatalogPage(
              { items: entries[kind], next_after: after },
              page,
              after,
            )
          : page;
      if (!merged) {
        // A catalog entry changed between pages. Keep the user's choice, but
        // discard the mixed snapshot and require a fresh authorized read.
        setEntries((previous) => ({ ...previous, [kind]: [] }));
        setCursors((previous) => ({ ...previous, [kind]: null }));
        setMessage(
          "Katalogu ndryshoi gjatë ngarkimit. Zgjedhja juaj u ruajt; ringarkoni listën dhe kontrollojeni para dërgimit.",
        );
        return;
      }
      setEntries((previous) => ({ ...previous, [kind]: merged.items }));
      setCursors((previous) => ({ ...previous, [kind]: merged.next_after }));
    });
  }
  function input() {
    return {
      patient: {
        ...(first.trim() ? { first_name: first.trim() } : {}),
        ...(last.trim() ? { last_name: last.trim() } : {}),
        ...(reference.trim() ? { internal_reference: reference.trim() } : {}),
      },
      requested_delivery_date: date,
      material_id: selected.material,
      shade_id: selected.shade,
      ...(selected.work_type ? { work_type_id: selected.work_type } : {}),
      description,
      teeth,
      file_ids: [],
    };
  }
  async function submit() {
    if (!navigator.onLine) {
      setMessage("Nuk ka lidhje. Porosia nuk dërgohet jashtë linje.");
      return;
    }
    if (
      pending.current ||
      (submission?.kind === "submitted" && !intent) ||
      submission?.kind === "conflict"
    )
      return;
    const store = submissionStoreRef.current;
    if (!store) {
      setMessage("Hapni kasafortën për të ruajtur kërkesën para dërgimit.");
      return;
    }
    await run(async (signal) => {
      let request: ReturnType<typeof OrderSubmissionSchema.parse>;
      let staged = false;
      try {
        const link = intent ? null : await store.link();
        request =
          intent ??
          OrderSubmissionSchema.parse({
            idempotency_key: crypto.randomUUID(),
            input: input(),
            confirmed_warnings: ack,
            ...(duplicateSource
              ? {
                  duplicate_source: {
                    order_id: duplicateSource.order_id,
                    expected_version_id: duplicateSource.current_version_id,
                    expected_revision: duplicateSource.revision,
                  },
                }
              : {}),
            ...(link ?? {}),
          });
        setIntent(request);
        await store.stage(request);
        staged = true;
        await store.markAttempt(request);
      } catch {
        if (!staged) setIntent(null);
        setMessage(
          "Kërkesa nuk u dërgua: ruajtja e koduar ose drafti i serverit nuk u verifikua. Kontrolloni kasafortën.",
        );
        return;
      }
      try {
        const response = await submissionApi.submit(request, signal);
        // A response can arrive even if the UI timeout raced with it.
        // The same encrypted intention remains available for manual reconciliation.
        if (signal.aborted) return;
        try {
          await store.record(request, response);
          setSubmission(response);
          if (response.kind === "submitted") setIntent(null);
        } catch {
          // A receipt that conflicts with the encrypted intention is not a
          // confirmed result for this screen. Retain the exact request.
          setSubmission(null);
          setMessage(
            "Përgjigjja e serverit nuk u lidh me kërkesën e koduar. Verifikojeni përsëri të njëjtën kërkesë.",
          );
        }
      } catch {
        setMessage(
          "Rezultati i dërgimit është i pasigurt. Kërkesa është ruajtur e koduar; pas rihapjes verifikojeni me të njëjtin identifikues.",
        );
      }
    });
  }
  async function check() {
    if (!navigator.onLine) {
      setMessage("Nuk ka lidhje. Kontrolli dhe dërgimi kërkojnë serverin.");
      return;
    }
    if (!OrderPreflightInputSchema.safeParse(input()).success) {
      setResult(null);
      setMessage(
        "Plotësoni emrin dhe mbiemrin, ose referencën e klinikës; kontrolloni datën, materialin dhe ngjyrën. Nëse shkruani emrin, kërkohet edhe mbiemri.",
      );
      return;
    }
    await run(async (signal) => {
      const requested = input();
      const checked = await api.check(requested, signal);
      if (signal.aborted) return;
      setResult(checked);
      setSimilar(null);
      setSimilarityUnavailable(false);
      try {
        const found = await similarityApi.check(requested, signal);
        if (!signal.aborted) setSimilar(found);
      } catch {
        if (pending.current) setSimilarityUnavailable(true);
      }
    });
  }
  function captureDraft() {
    return {
      format: 1,
      first,
      last,
      reference,
      date,
      description,
      selected,
      teeth,
    };
  }
  function toServerDraft(raw: ReturnType<typeof captureDraft>) {
    const patient = {
      ...(raw.first.trim() ? { first_name: raw.first.trim() } : {}),
      ...(raw.last.trim() ? { last_name: raw.last.trim() } : {}),
      ...(raw.reference.trim()
        ? { internal_reference: raw.reference.trim() }
        : {}),
    };
    const parsed = DraftPayloadSchema.safeParse({
      ...(Object.keys(patient).length ? { patient } : {}),
      ...(raw.date ? { requested_delivery_date: raw.date } : {}),
      ...(raw.selected.material ? { material: raw.selected.material } : {}),
      ...(raw.selected.shade ? { shade: raw.selected.shade } : {}),
      ...(raw.selected.work_type ? { work_type: raw.selected.work_type } : {}),
      ...(raw.description ? { description: raw.description } : {}),
      teeth: raw.teeth,
    });
    return parsed.success ? parsed.data : null;
  }
  function fromServerDraft(raw: ReturnType<typeof DraftPayloadSchema.parse>) {
    const parsed = DraftPayloadSchema.safeParse(raw);
    if (
      !parsed.success ||
      (parsed.data.teeth && !uniqueDraftTeeth(parsed.data.teeth))
    )
      return null;
    return {
      format: 1,
      first: parsed.data.patient?.first_name ?? "",
      last: parsed.data.patient?.last_name ?? "",
      reference: parsed.data.patient?.internal_reference ?? "",
      date: parsed.data.requested_delivery_date ?? "",
      description: parsed.data.description ?? "",
      selected: {
        material: parsed.data.material ?? "",
        shade: parsed.data.shade ?? "",
        work_type: parsed.data.work_type ?? "",
      },
      teeth: parsed.data.teeth ?? [],
    };
  }
  function restoreDraft(raw: unknown) {
    if (!raw || typeof raw !== "object") return false;
    const value = raw as ReturnType<typeof captureDraft>;
    if (
      value.format !== 1 ||
      ![
        value.first,
        value.last,
        value.reference,
        value.date,
        value.description,
        value.selected?.material,
        value.selected?.shade,
        value.selected?.work_type,
      ].every((field) => typeof field === "string") ||
      !Array.isArray(value.teeth) ||
      value.teeth.length > FDI.length ||
      value.teeth.some((tooth) => !ToothSchema.safeParse(tooth).success) ||
      !uniqueDraftTeeth(value.teeth)
    )
      return false;
    edit();
    setFirst(value.first);
    setLast(value.last);
    setReference(value.reference);
    setDate(value.date);
    setDescription(value.description);
    setSelected(value.selected);
    setTeeth(value.teeth);
    return true;
  }
  function cycle(fdi: Tooth["fdi"]) {
    edit();
    setTeeth((previous) => {
      const old = previous.find((t) => t.fdi === fdi);
      return [
        ...previous.filter((t) => t.fdi !== fdi),
        ...(old?.selection === "pontic"
          ? []
          : [
              {
                fdi,
                selection: old ? ("pontic" as const) : ("normal" as const),
              },
            ]),
      ].sort((a, b) => a.fdi - b.fdi);
    });
  }
  return (
    <section aria-label="Përgatitja e porosisë">
      <h3>
        {duplicateSource
          ? `Porosi e re nga Nr. ${duplicateSource.number}`
          : "Përgatitja e porosisë"}
      </h3>
      {duplicateSource && (
        <p>
          Porosia e mëparshme mbetet e pandryshuar. Kontrolloni datën dhe
          referencat; skedarët e vjetër nuk kopjohen. Porosia e re merr numër
          dhe bisedë të veçantë.
        </p>
      )}
      <p>
        Kontrolloni të dhënat, pastaj dërgoni porosinë me konfirmim të qartë.
        Drafti ruhet vetëm me veprim të qartë në kasafortën lokale. Skedarët nuk
        ruhen ende aty. Mos e mbyllni ekranin nëse rezultati i dërgimit është i
        pasigurt. Hapni kasafortën lokale përpara depozitimit që kërkesa të
        ruhet e koduar deri në përgjigjen e serverit.
      </p>
      <ClinicDraftVault
        accountId={accountId}
        capture={captureDraft}
        restore={restoreDraft}
        disabled={frozen}
        confirmed={submission?.kind === "submitted"}
        toServer={toServerDraft}
        fromServer={fromServerDraft}
        submissionStoreRef={submissionStoreRef}
        onSubmissionRecovered={(stored) => {
          if (!stored) {
            setIntent(null);
            setSubmission(null);
          } else if (stored.state === "settled") {
            setIntent(null);
            setSubmission(stored.reply);
          } else {
            setIntent(stored.request);
            setSubmission(null);
            setMessage(
              "U gjet një kërkesë e papërfunduar. Verifikojeni shprehimisht me të njëjtin identifikues.",
            );
          }
        }}
      />
      {!online && (
        <p role="status">
          Jashtë linje: drafti mund të ruhet lokalisht; kontrolli dhe dërgimi
          kërkojnë lidhje. Pas rilidhjes kontrolloni sërish të dhënat.
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!frozen) void check();
        }}
      >
        <fieldset disabled={frozen}>
          <legend>Identifikimi i pacientit</legend>
          <label>
            Emri
            <input
              value={first}
              onChange={(e) => {
                edit();
                setFirst(e.target.value);
              }}
              autoComplete="off"
            />
          </label>
          <label>
            Mbiemri
            <input
              value={last}
              onChange={(e) => {
                edit();
                setLast(e.target.value);
              }}
              autoComplete="off"
            />
          </label>
          <label>
            Referenca e klinikës
            <input
              value={reference}
              onChange={(e) => {
                edit();
                setReference(e.target.value);
              }}
              autoComplete="off"
            />
          </label>
          <p>
            Emër dhe mbiemër, ose referencë e brendshme. Mund të plotësohen të
            dyja.
          </p>
        </fieldset>
        <fieldset disabled={frozen}>
          <legend>Puna e kërkuar</legend>
          {kinds.map((kind) => (
            <div key={kind}>
              <label>
                {labels[kind]}
                <select
                  value={selected[kind]}
                  onChange={(event) => {
                    edit();
                    setSelected({ ...selected, [kind]: event.target.value });
                  }}
                >
                  <option value="">Zgjidhni</option>
                  {selected[kind] &&
                    !entries[kind].some(
                      (item) => item.id === selected[kind],
                    ) && (
                      <option value={selected[kind]}>
                        Zgjedhja e mëparshme — kërkon verifikim
                      </option>
                    )}
                  {entries[kind].map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                onClick={() => {
                  void load(kind);
                }}
              >
                Ngarko {labels[kind].toLowerCase()}
              </Button>
              {cursors[kind] && (
                <Button
                  onClick={() => {
                    void load(kind, true);
                  }}
                >
                  Më shumë
                </Button>
              )}
            </div>
          ))}
          <label>
            Data e dëshiruar
            <input
              type="date"
              value={date}
              onChange={(event) => {
                edit();
                setDate(event.target.value);
              }}
            />
          </label>
          <p>Data e planifikuar caktohet veçmas nga laboratori.</p>
          <label>
            Përshkrimi (opsional)
            <textarea
              maxLength={10000}
              value={description}
              onChange={(event) => {
                edit();
                setDescription(event.target.value);
              }}
            />
          </label>
        </fieldset>
        <fieldset disabled={frozen}>
          <legend>Dhëmbët (opsional)</legend>
          <p>Shtypni për të kaluar: bosh → normal → pontik (antar) → bosh.</p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit,minmax(4.5rem,1fr))",
              gap: "0.25rem",
            }}
          >
            {FDI.map((fdi) => {
              const value = teeth.find((t) => t.fdi === fdi)?.selection;
              return (
                <Button
                  key={fdi}
                  aria-label={`Dhëmbi ${fdi}: ${value === "pontic" ? "antar" : value === "normal" ? "normal" : "bosh"}. Shtypni për të ndryshuar.`}
                  onClick={() => cycle(fdi)}
                >
                  {fdi} ·{" "}
                  {value === "pontic"
                    ? "Antar"
                    : value === "normal"
                      ? "Normal"
                      : "Bosh"}
                </Button>
              );
            })}
          </div>
          <p>
            {teeth.length
              ? teeth
                  .map(
                    (t) =>
                      t.fdi +
                      " " +
                      (t.selection === "pontic" ? "antar" : "normal"),
                  )
                  .join(", ")
              : "Asnjë dhëmb i zgjedhur."}
          </p>
        </fieldset>
        {!teeth.length && !description.trim() && (
          <p>Nuk ka dhëmbë ose përshkrim. Ky është paralajmërim, jo ndalim.</p>
        )}
        <Button type="submit" disabled={frozen || !online}>
          Kontrollo të dhënat
        </Button>
      </form>
      {intent && submission?.kind !== "conflict" && (
        <Button disabled={busy || !online} onClick={() => void submit()}>
          Verifiko përsëri të njëjtin dërgim
        </Button>
      )}
      {submission?.kind === "submitted" && (
        <SubmittedOrderReceipt
          number={submission.number}
          receivedAt={submission.received_at}
          onInspectOrder={onInspectOrder}
        />
      )}
      {submission?.kind === "blocked" && (
        <ul role="alert">
          {submission.reasons.map((code) => (
            <li key={code}>{issues[code]}</li>
          ))}
        </ul>
      )}
      {submission?.kind === "confirmation_required" && (
        <p role="alert">
          Gjendja ndryshoi. Kontrolloni përsëri dhe konfirmoni paralajmërimet
          para dërgimit.
        </p>
      )}
      {submission?.kind === "source_unavailable" && (
        <p role="alert">
          Burimi ndryshoi ose nuk është më i refuzuar/anuluar. Ringarkoni
          porosinë dhe nisni një kopje të re.
        </p>
      )}
      {submission?.kind === "draft_conflict" && (
        <p role="alert">
          Drafti i serverit ndryshoi ose nuk përputhet me porosinë. Asnjë porosi
          e re nuk u regjistrua; rishikoni draftin dhe konfliktin.
        </p>
      )}
      {submission?.kind === "conflict" && (
        <p role="alert">
          Kjo kërkesë është përdorur me të dhëna të tjera. Nevojitet verifikim;
          dërgimi i ri është bllokuar.
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {result && (
        <div role="status">
          <p>
            {result.status === "blocked"
              ? "U gjetën pengesa."
              : "Kontrolli përfundoi."}{" "}
            Asnjë porosi nuk është dërguar.
          </p>
          <ul>
            {[...result.reasons, ...result.warnings].map((code) => (
              <li key={code}>{issues[code]}</li>
            ))}
          </ul>
          <ul>
            {result.references.map((item) => (
              <li key={item.id}>
                {labels[item.kind]}:{" "}
                {item.label ?? "Referencë historike pa hyrje aktuale"} ·{" "}
                {item.state === "available"
                  ? "E disponueshme"
                  : item.state === "unavailable"
                    ? "E padisponueshme"
                    : "E ndaluar"}
              </li>
            ))}
          </ul>
          {similarityUnavailable && (
            <p role="status">
              Kontrolli i ngjashmërisë nuk u përfundua. Mund të vazhdoni;
              kontrolloni listën e porosive nëse keni dyshim.
            </p>
          )}
          {similar && similar.matches.length > 0 && (
            <div role="alert">
              <p>
                Mund të ekzistojë një porosi e ngjashme në klinikën tuaj. Kjo
                nuk e ndalon dërgimin; emri i njëjtë nuk provon se është i
                njëjti pacient.
              </p>
              <ul>
                {similar.matches.map((item) => (
                  <li key={item.order_id}>
                    Nr. {item.number} ·{" "}
                    {item.signal === "same_reference_and_work"
                      ? "referencë, datë, material dhe ngjyrë të njëjta"
                      : "emër, datë, material dhe ngjyrë të njëjta"}
                    .{" "}
                    <a
                      href="#order-tracking"
                      onClick={() => onInspectOrder?.(item.number)}
                    >
                      Shikoni porosinë në listë
                    </a>
                  </li>
                ))}
              </ul>
              <p>Mund të vazhdoni me një porosi të re nëse është e saktë.</p>
            </div>
          )}
          {result.status === "checked" && !frozen && (
            <>
              {result.warnings.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={ack}
                    onChange={(e) => setAck(e.target.checked)}
                  />
                  I lexova paralajmërimet dhe dëshiroj të vazhdoj.
                </label>
              )}
              <Button
                disabled={!online || (result.warnings.length > 0 && !ack)}
                onClick={() => void submit()}
              >
                Konfirmo dhe dërgo porosinë
              </Button>
            </>
          )}
          <p>
            Ky kontroll nuk rezervon referencat; gjendja duhet kontrolluar
            sërish gjatë depozitimit zyrtar.
          </p>
        </div>
      )}
    </section>
  );
}

export function SubmittedOrderReceipt({
  number,
  receivedAt,
  onInspectOrder,
}: {
  number: string;
  receivedAt: string;
  onInspectOrder?: ((number: string) => void) | undefined;
}) {
  return (
    <p role="status">
      Porosia nr. {number} u regjistrua. Marrë më {receivedAt}. Statusi
      fillestar: Në pritje.{" "}
      <a href="#order-tracking" onClick={() => onInspectOrder?.(number)}>
        Shikoni porosinë në listë
      </a>
    </p>
  );
}
