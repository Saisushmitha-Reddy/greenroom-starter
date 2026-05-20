import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, AlertTriangle, Info, ArrowRight, Mail, Clock, ShieldCheck } from "lucide-react";
import { getShowById } from "@/lib/queries";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PlainBadge, DealTypeBadge } from "@/components/ui/badge";
import { generatePreShowFlags, daysUntilShow, type PreShowFlag } from "@/lib/preShowFlags";
import { formatMoney, formatShowDateFull } from "@/lib/format";

export default async function PreShowFlagsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getShowById(id);
  if (!data) notFound();

  const { show, artist, deal, expenses, settlement } = data;
  if (!deal) {
    return (
      <div className="px-12 py-10 max-w-4xl">
        <BackLink showId={show.id} />
        <div className="text-[13px] text-ink-400">No deal entered — flags can't run yet.</div>
      </div>
    );
  }

  const flags = generatePreShowFlags({
    deal,
    expenses,
    settlementStatus: settlement?.status ?? null,
    signoffText: settlement?.signoffText ?? null,
  });

  const criticalFlags = flags.filter((f) => f.severity === "critical");
  const warnFlags = flags.filter((f) => f.severity === "warn");
  const infoFlags = flags.filter((f) => f.severity === "info");

  const daysAway = daysUntilShow(show.date);
  const isUpcoming = daysAway > 0;
  const urgencyLabel =
    daysAway <= 0 ? "Show has passed"
    : daysAway === 1 ? "Tomorrow"
    : daysAway <= 3 ? `${daysAway} days away — urgent`
    : `${daysAway} days away`;

  const grossSoFar = data.ticketSales.reduce((s, t) => s + t.gross, 0);
  const ticketsSold = data.ticketSales.reduce((s, t) => s + (t.qty ?? 0), 0);

  return (
    <div className="px-12 py-10 max-w-4xl">
      <BackLink showId={show.id} />

      <div className="mb-10">
        <div className="flex items-center gap-2 mb-4">
          <DealTypeBadge type={deal.dealType} />
          {isUpcoming && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-500">
              <Clock className="h-3 w-3" />
              {urgencyLabel}
            </span>
          )}
        </div>
        <h1 className="font-display text-[44px] font-medium text-ink-900 leading-[1.05] mb-3" style={{ letterSpacing: "-0.02em" }}>
          Pre-show flags · {artist?.name}
        </h1>
        <p className="text-[13.5px] text-ink-500 leading-relaxed max-w-2xl">
          {formatShowDateFull(show.date)} · Things knowable now, so you&apos;re not discovering them at 2am.{" "}
          {criticalFlags.length > 0 && (
            <span className="text-rose-700 font-medium">
              {criticalFlags.length} item{criticalFlags.length > 1 ? "s" : ""} need your attention before this show.
            </span>
          )}
        </p>
      </div>

      {flags.length === 0 && (
        <Card accent="brand">
          <CardContent className="py-12 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 ring-1 ring-teal-200/80 mb-5">
              <ShieldCheck className="h-5 w-5 text-teal-700" />
            </div>
            <h2 className="font-display text-[22px] font-medium text-ink-900 mb-2" style={{ letterSpacing: "-0.02em" }}>
              No flags — this looks like a clean settlement
            </h2>
            <p className="text-[13px] text-ink-500 max-w-md mx-auto leading-relaxed">
              Deal terms are unambiguous, hospitality is on track, and no structured-vs-freetext conflicts detected. Settle with confidence.
            </p>
            <div className="mt-6">
              <Link href={`/shows/${show.id}/settle`} className="inline-flex items-center gap-1.5 text-[13px] text-brand-700 font-medium hover:text-brand-800">
                Go to settlement <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {criticalFlags.length > 0 && (
        <div className="mb-8">
          <div className="eyebrow text-[10px] text-rose-700 mb-3">{criticalFlags.length} critical — resolve before the show</div>
          <div className="space-y-4">{criticalFlags.map((flag) => <FlagCard key={flag.id} flag={flag} />)}</div>
        </div>
      )}

      {warnFlags.length > 0 && (
        <div className="mb-8">
          <div className="eyebrow text-[10px] text-amber-700 mb-3">{warnFlags.length} worth watching</div>
          <div className="space-y-4">{warnFlags.map((flag) => <FlagCard key={flag.id} flag={flag} />)}</div>
        </div>
      )}

      {infoFlags.length > 0 && (
        <div className="mb-8">
          <div className="eyebrow text-[10px] text-ink-400 mb-3">{infoFlags.length} informational</div>
          <div className="space-y-4">{infoFlags.map((flag) => <FlagCard key={flag.id} flag={flag} />)}</div>
        </div>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Show context</CardTitle>
            <CardDescription>Numbers available now — useful when reviewing flags</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <ContextStat label="Gross so far" value={formatMoney(grossSoFar)} />
            <ContextStat label="Tickets sold" value={String(ticketsSold)} />
            <ContextStat label="Guarantee" value={deal.guaranteeAmount ? formatMoney(deal.guaranteeAmount) : "—"} />
            <ContextStat label="Expense cap" value={deal.expenseCap ? formatMoney(deal.expenseCap) : "No cap"} />
          </div>
          {deal.dealNotesFreetext && (
            <div className="mt-5">
              <div className="eyebrow text-[10px] text-ink-500 mb-2">Deal notes (free text — source of most flag triggers)</div>
              <div className="text-[12.5px] text-ink-800 bg-canvas-soft rounded-lg p-4 ring-1 ring-ink-200/60 leading-relaxed">
                {deal.dealNotesFreetext}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-10 pt-8 border-t border-ink-200/60 flex items-center justify-between">
        <div className="text-[12.5px] text-ink-400">
          {flags.length === 0 ? "No flags. Safe to settle." : `${criticalFlags.length} critical flag${criticalFlags.length !== 1 ? "s" : ""} — resolve before settling.`}
        </div>
        <Link href={`/shows/${show.id}/settle`} className="inline-flex items-center gap-1.5 text-[13px] text-brand-700 font-medium hover:text-brand-800">
          Go to settlement <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

function FlagCard({ flag }: { flag: PreShowFlag }) {
  const isCritical = flag.severity === "critical";
  const isInfo = flag.severity === "info";
  const iconClass = isCritical ? "text-rose-700" : isInfo ? "text-ink-400" : "text-amber-700";
  const Icon = isInfo ? Info : AlertTriangle;
  const cardAccent = isCritical ? "rose" : undefined;

  return (
    <Card accent={cardAccent}>
      <CardContent className="py-5">
        <div className="flex gap-3">
          <Icon className={`h-4 w-4 ${iconClass} mt-0.5 shrink-0`} />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-[13px] font-semibold text-ink-900">{flag.title}</span>
              {isCritical ? <PlainBadge variant="rose">Critical</PlainBadge> : isInfo ? <PlainBadge variant="default">Info</PlainBadge> : <PlainBadge variant="default">Watch</PlainBadge>}
            </div>
            <p className="text-[12.5px] text-ink-600 leading-relaxed mb-3">{flag.detail}</p>
            <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/60 p-3 mb-3">
              <div className="eyebrow text-[9.5px] text-ink-400 mb-1">Suggested action</div>
              <p className="text-[12px] text-ink-700 leading-relaxed">{flag.suggestedAction}</p>
            </div>
            {flag.draftEmailSnippet && (
              <details>
                <summary className="inline-flex items-center gap-1.5 text-[12px] text-brand-700 font-medium cursor-pointer hover:text-brand-800 list-none">
                  <Mail className="h-3.5 w-3.5" />
                  Draft email to agent
                </summary>
                <div className="mt-3 rounded-md bg-blue-50/40 ring-1 ring-blue-200/60 p-3">
                  <pre className="text-[11.5px] text-ink-700 leading-relaxed whitespace-pre-wrap font-sans">{flag.draftEmailSnippet}</pre>
                </div>
              </details>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ContextStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-canvas-soft ring-1 ring-ink-200/60 p-3">
      <div className="eyebrow text-[10px] text-ink-400 mb-1">{label}</div>
      <div className="text-[15px] font-mono tabular text-ink-900 font-medium">{value}</div>
    </div>
  );
}

function BackLink({ showId }: { showId: string }) {
  return (
    <Link href={`/shows/${showId}`} className="inline-flex items-center gap-1 text-[12px] text-ink-400 hover:text-ink-900 mb-8 transition-colors">
      <ArrowLeft className="h-3.5 w-3.5" /> Back to show
    </Link>
  );
}