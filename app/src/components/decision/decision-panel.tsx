import Image from "next/image";
import { StatusBadge } from "@/components/cases/status-badge";
import {
  CASE_TYPE_LABELS,
  DECISION_SOURCE_LABELS,
  EQUIPMENT_CATEGORY_LABELS,
  FLAG_LABELS,
  JEV_QUESTION_LABELS,
  JEV_STATUS_LABELS,
  REASON_CATEGORY_LABELS,
  RULE_LABELS,
  formatProbability,
  formatRoutingReason,
} from "@/lib/labels";
import type {
  CaseType,
  EquipmentCategory,
  FlagCode,
  JevQuestionKey,
  ReasonCategory,
  RoutingReason,
  RuleCode,
} from "@/lib/schemas/enums";
import type { ImageDescription } from "@/lib/schemas/image-description";
import type { CaseDetail } from "@/server/db/read-queries";
import { DecisionBar } from "./decision-bar";
import { decisionLabel, formatRuleValues, formatTimestamp, jevValueLabel, ruleResultLabel } from "./format";
import { ReassessButton } from "./reassess-button";
import { StageErrorBanner } from "./stage-error-banner";

type Assessment = CaseDetail["assessments"][number];

const TRIGGER_LABELS: Record<Assessment["trigger"], string> = {
  initial: "Ocena początkowa",
  retry: "Ponowienie analizy",
  reassess: "Ponowna ocena",
};

function asArray<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function proposalDecision(a: Assessment | undefined) {
  const d = (a?.proposal as { decision?: string } | null)?.decision;
  return d === "accept" || d === "reject" || d === "partial_refund" ? d : null;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function CaseSummary({ detail }: { detail: CaseDetail }) {
  const c = detail.case;
  const category = EQUIPMENT_CATEGORY_LABELS[c.category as EquipmentCategory] ?? "—";
  const reason = REASON_CATEGORY_LABELS[c.reasonCategory as ReasonCategory] ?? "—";
  return (
    <Section title="Dane sprawy">
      <dl className="flex flex-col gap-1">
        <Row label="Typ">{CASE_TYPE_LABELS[c.type]}</Row>
        <Row label="Zamówienie">
          {c.orderId !== null ? `#${c.orderId}${c.orderVerified ? "" : " (niezweryfikowane)"}` : "Brak numeru zamówienia"}
        </Row>
        <Row label="Produkt">
          {c.modelName} ({category})
        </Row>
        <Row label="Data zakupu">
          {c.purchaseDateEffective} ({c.purchaseDateSource === "order" ? "z zamówienia" : "z formularza"})
        </Row>
        <Row label="Powód">{reason}</Row>
        <Row label="Utworzono">{formatTimestamp(c.createdAt)}</Row>
      </dl>
      {c.description ? <p className="rounded-lg bg-surface-light p-2 text-sm whitespace-pre-wrap">{c.description}</p> : null}
    </Section>
  );
}

function PhotoPreview({ caseId, detail, current }: { caseId: string; detail: CaseDetail; current: Assessment | undefined }) {
  const photo = detail.photos.find((p) => p.id === current?.photoId) ?? detail.photos.find((p) => p.source === "form") ?? detail.photos[0];
  if (!photo) return null;
  const base = `/api/cases/${caseId}/photos/${photo.id}`;
  const width = Math.min(photo.width, 320);
  return (
    <Section title="Zdjęcie">
      <a href={`${base}?variant=original`} target="_blank" rel="noreferrer" aria-label="Otwórz oryginalne zdjęcie" className="block w-fit">
        <Image
          src={`${base}?variant=model`}
          alt="Zdjęcie urządzenia dołączone do sprawy"
          width={width}
          height={Math.round((width * photo.height) / photo.width)}
          unoptimized
          className="max-h-56 w-auto rounded-lg border object-contain"
        />
      </a>
      <a href={`${base}?variant=original`} target="_blank" rel="noreferrer" className="text-xs text-accent-blue underline">
        Otwórz oryginał
      </a>
    </Section>
  );
}

function ImageDescriptionBox({ value }: { value: unknown }) {
  const d = value as ImageDescription | null;
  if (!d) return null;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Opis zdjęcia</summary>
      <div className="mt-2 flex flex-col gap-1 text-muted-foreground">
        {!d.photo_usable ? <p className="font-medium text-destructive">Zdjęcie nieprzydatne do oceny.</p> : null}
        <p>{d.summary_pl}</p>
        {d.confidence_note_pl ? <p className="text-xs">{d.confidence_note_pl}</p> : null}
      </div>
    </details>
  );
}

function RuleResults({ current, caseType }: { current: Assessment; caseType: CaseType }) {
  const rules = current.ruleResults.filter((r) => r.ruleCode !== "KNOWN_ISSUE");
  if (!rules.length) return null;
  return (
    <Section title="Reguły">
      <ul className="flex flex-col gap-1.5">
        {rules.map((r) => {
          const values = formatRuleValues(r.ruleCode, r.values);
          return (
            <li key={r.id} className="rounded-lg border px-3 py-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-medium">{RULE_LABELS[r.ruleCode as RuleCode] ?? "—"}</span>
                <span>{ruleResultLabel(r.ruleCode, r.resultCode)}</span>
              </div>
              {values ? <p className="text-xs text-muted-foreground">{values}</p> : null}
              {r.hardOutcome ? (
                <p className="text-xs font-semibold text-brand-primary">Reguła nadrzędna: {decisionLabel(caseType, r.hardOutcome)}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function KnownIssueBox({ current }: { current: Assessment }) {
  const ki = current.ruleResults.find((r) => r.ruleCode === "KNOWN_ISSUE");
  if (!ki) return null;
  const v = (ki.values ?? {}) as { issueText?: string | null };
  return (
    <Section title="Znana wada">
      <div className="rounded-lg border border-warning bg-warning-tint p-3 text-sm">
        <p className="font-medium">{ruleResultLabel("KNOWN_ISSUE", ki.resultCode)}</p>
        {v.issueText ? <p className="mt-1 text-muted-foreground">{v.issueText}</p> : null}
      </div>
    </Section>
  );
}

function JevJudgments({ current, caseType }: { current: Assessment; caseType: CaseType }) {
  if (!current.jevJudgments.length) return null;
  return (
    <Section title="Oceny Jev">
      <ul className="flex flex-col gap-1.5">
        {current.jevJudgments.map((j) => (
          <li key={j.id} className="rounded-lg border px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{JEV_QUESTION_LABELS[j.questionKey as JevQuestionKey] ?? "—"}</span>
              <span>{jevValueLabel(caseType, j.questionKey, j.value)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {j.status === "refusal" ? (
                <span>{JEV_STATUS_LABELS.refusal}</span>
              ) : (
                <span>
                  {j.probability !== null ? `pewność ${formatProbability(j.probability)}` : "brak pewności"}
                  {j.threshold !== null ? `, próg ${formatProbability(j.threshold)}` : ""}
                </span>
              )}
              {j.status === "low_confidence" ? (
                <span className="rounded-full bg-warning-tint px-2 py-0.5 font-semibold text-[#7a5c00]">{JEV_STATUS_LABELS.low_confidence}</span>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function FlagsAndReasons({ current }: { current: Assessment }) {
  const flags = asArray<FlagCode | { code: FlagCode }>(current.flags).map((f) => (typeof f === "string" ? f : f.code));
  const reasons = asArray<RoutingReason>(current.routingReasons);
  return (
    <>
      {reasons.length ? (
        <Section title="Powody przekazania">
          <ul className="list-disc pl-5 text-sm">
            {reasons.map((r, i) => (
              <li key={`${r.code}-${r.questionKey ?? i}`}>{formatRoutingReason(r)}</li>
            ))}
          </ul>
        </Section>
      ) : null}
      {flags.length ? (
        <Section title="Flagi">
          <ul className="flex flex-wrap gap-1.5">
            {flags.map((f) => (
              <li key={f} className="rounded-full bg-warning-tint px-3 py-1 text-xs font-semibold text-[#7a5c00]">
                {FLAG_LABELS[f] ?? "—"}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}

function PreviousAssessments({ list, caseType }: { list: Assessment[]; caseType: CaseType }) {
  if (!list.length) return null;
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Poprzednie oceny ({list.length})</summary>
      <ul className="mt-2 flex flex-col gap-2">
        {list.map((a) => (
          <li key={a.id} className="rounded-lg bg-surface-light p-2">
            <p className="font-medium">
              Ocena #{a.seq} · {TRIGGER_LABELS[a.trigger]}
            </p>
            <p className="text-xs text-muted-foreground">
              Propozycja: {decisionLabel(caseType, proposalDecision(a))} · {formatTimestamp(a.startedAt)}
            </p>
            {asArray<RoutingReason>(a.routingReasons).map((r, i) => (
              <p key={`${r.code}-${i}`} className="text-xs text-muted-foreground">
                {formatRoutingReason(r)}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </details>
  );
}

function ClosedDecision({ detail }: { detail: CaseDetail }) {
  const c = detail.case;
  return (
    <section aria-label="Decyzja końcowa" className="flex flex-col gap-2 rounded-xl border border-success/40 bg-success-tint p-4">
      <h2 className="text-sm font-semibold text-success">Sprawa zamknięta</h2>
      <p className="text-lg font-bold">Decyzja końcowa: {decisionLabel(c.type, c.finalDecision)}</p>
      <dl className="flex flex-col gap-1">
        <Row label="Źródło decyzji">{c.decisionSource ? DECISION_SOURCE_LABELS[c.decisionSource] : "—"}</Row>
        {c.decidedAt ? <Row label="Czas decyzji">{formatTimestamp(c.decidedAt)}</Row> : null}
      </dl>
      {c.overrideNote ? (
        <p className="rounded-lg bg-white p-2 text-sm">
          <span className="font-medium">Notatka: </span>
          {c.overrideNote}
        </p>
      ) : null}
    </section>
  );
}

export function DecisionPanel({ detail }: { detail: CaseDetail }) {
  const c = detail.case;
  const current = detail.assessments.find((a) => a.id === c.currentAssessmentId) ?? detail.assessments.at(-1);
  const previous = detail.assessments.filter((a) => a.id !== current?.id);
  const closed = c.status === "closed";

  return (
    <aside aria-label="Panel decyzji" className="flex flex-col gap-5 rounded-[20px] bg-white p-6 shadow-[0_4px_20px_rgba(0,0,0,0.06)]">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-brand-primary">Panel decyzji</h2>
        <StatusBadge status={c.status} />
      </div>

      {c.status === "analysis_error" ? <StageErrorBanner caseId={c.id} failedStage={current?.failedStage ?? null} /> : null}

      {closed ? (
        <ClosedDecision detail={detail} />
      ) : c.status !== "analysing" ? (
        <DecisionBar caseId={c.id} caseType={c.type} status={c.status} proposedDecision={proposalDecision(current)} />
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Analiza w toku…
        </p>
      )}

      {!closed && c.status !== "analysing" && c.status !== "analysis_error" ? <ReassessButton caseId={c.id} /> : null}

      {current ? <FlagsAndReasons current={current} /> : null}
      <CaseSummary detail={detail} />
      <PhotoPreview caseId={c.id} detail={detail} current={current} />
      {current ? <ImageDescriptionBox value={current.imageDescription} /> : null}
      {current ? <RuleResults current={current} caseType={c.type} /> : null}
      {current ? <KnownIssueBox current={current} /> : null}
      {current ? <JevJudgments current={current} caseType={c.type} /> : null}
      <PreviousAssessments list={previous} caseType={c.type} />
    </aside>
  );
}
