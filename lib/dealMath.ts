/**
 * Deal calculation logic for the in-app settlement tool.
 */

import type { Deal, Expense, TicketSale, Bonus } from "@/db/schema";

export type SettlementCalculation =
  | {
      supported: true;
      grossBoxOffice: number;
      netBoxOffice: number;
      totalExpenses: number;
      totalToArtist: number;
      steps: { label: string; value: number; note?: string }[];
      finalFormula: string;
      bonusesApplied: { label: string; amount: number; reason: string }[];
      bonusesNotTriggered: { label: string; amount: number; reason: string }[];
    }
  | {
      supported: false;
      reason: string;
      dealType: Deal["dealType"];
    };

interface CalcInput {
  deal: Deal;
  ticketSales: TicketSale[];
  expenses: Expense[];
  venueCapacity?: number;
  ticketsSold?: number;
}

export function parseBonuses(deal: Deal): Bonus[] {
  if (!deal.bonusesJson) return [];
  try {
    const parsed = JSON.parse(deal.bonusesJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function calculateSettlement(input: CalcInput): SettlementCalculation {
  const { deal, ticketSales, expenses, venueCapacity, ticketsSold } = input;

  const grossBoxOffice = ticketSales.reduce((sum, t) => sum + t.gross, 0);
  const totalFees = ticketSales.reduce((sum, t) => sum + t.fees, 0);
  const netBoxOffice = grossBoxOffice - totalFees;
  const totalExpenses = expenses
    .filter((e) => !e.absorbedByVenue)
    .reduce((sum, e) => sum + e.amount, 0);

  const tickets =
    ticketsSold ?? ticketSales.reduce((sum, t) => sum + (t.qty ?? 0), 0);

  // ---------- flat guarantee ----------
  if (deal.dealType === "flat") {
    if (deal.guaranteeAmount == null) {
      return { supported: false, reason: "Flat deal is missing a guarantee amount.", dealType: deal.dealType };
    }
    const bonusResult = applyBonuses(parseBonuses(deal), { gross: grossBoxOffice, tickets, capacity: venueCapacity });
    return {
      supported: true,
      grossBoxOffice,
      netBoxOffice,
      totalExpenses,
      totalToArtist: deal.guaranteeAmount + bonusResult.totalApplied,
      steps: [
        { label: "Flat guarantee", value: deal.guaranteeAmount, note: "No expense deductions. The guarantee is the floor." },
        ...bonusResult.applied.map((b) => ({ label: b.label, value: b.amount, note: b.reason })),
      ],
      finalFormula: bonusResult.applied.length
        ? `flat ${deal.guaranteeAmount} + bonuses ${bonusResult.totalApplied} = ${(deal.guaranteeAmount + bonusResult.totalApplied).toFixed(2)}`
        : `flat guarantee = ${deal.guaranteeAmount}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- percentage of gross ----------
  if (deal.dealType === "percentage_of_gross") {
    if (deal.percentage == null) {
      return { supported: false, reason: "Percentage-of-gross deal is missing a percentage.", dealType: deal.dealType };
    }
    const payout = grossBoxOffice * deal.percentage;
    const bonusResult = applyBonuses(parseBonuses(deal), { gross: grossBoxOffice, tickets, capacity: venueCapacity });
    return {
      supported: true,
      grossBoxOffice,
      netBoxOffice,
      totalExpenses,
      totalToArtist: payout + bonusResult.totalApplied,
      steps: [
        { label: "Gross box office", value: grossBoxOffice },
        { label: `× ${(deal.percentage * 100).toFixed(0)}%`, value: payout, note: "Percentage of gross — no expense deductions." },
        ...bonusResult.applied.map((b) => ({ label: b.label, value: b.amount, note: b.reason })),
      ],
      finalFormula: bonusResult.applied.length
        ? `gross × ${deal.percentage} + bonuses = ${(payout + bonusResult.totalApplied).toFixed(2)}`
        : `gross × ${deal.percentage} = ${payout.toFixed(2)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- percentage of net ----------
  if (deal.dealType === "percentage_of_net") {
    if (deal.percentage == null) {
      return { supported: false, reason: "% of net deal is missing a percentage.", dealType: deal.dealType };
    }
    const cappedExpenses = deal.expenseCap ? Math.min(totalExpenses, deal.expenseCap) : totalExpenses;
    const netAfterExpenses = Math.max(0, netBoxOffice - cappedExpenses);
    const payout = netAfterExpenses * deal.percentage;
    const bonusResult = applyBonuses(parseBonuses(deal), { gross: grossBoxOffice, tickets, capacity: venueCapacity });
    return {
      supported: true,
      grossBoxOffice,
      netBoxOffice,
      totalExpenses: cappedExpenses,
      totalToArtist: payout + bonusResult.totalApplied,
      steps: [
        { label: "Gross box office", value: grossBoxOffice },
        { label: "Less platform & ticketing fees", value: -(totalFees), note: "Deducted from gross to get net" },
        { label: `Less expenses${deal.expenseCap ? ` (capped at $${deal.expenseCap.toLocaleString()})` : ""}`, value: -(cappedExpenses), note: deal.expenseCap && totalExpenses > deal.expenseCap ? `Actual $${totalExpenses.toLocaleString()} — capped at $${deal.expenseCap.toLocaleString()}` : undefined },
        { label: `Net revenue × ${(deal.percentage * 100).toFixed(0)}%`, value: payout, note: `$${netAfterExpenses.toFixed(2)} × ${deal.percentage}` },
        ...bonusResult.applied.map((b) => ({ label: b.label, value: b.amount, note: b.reason })),
      ],
      finalFormula: `(net $${netAfterExpenses.toFixed(2)}) × ${(deal.percentage * 100).toFixed(0)}% = $${payout.toFixed(2)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- vs deal (guarantee vs % of net, whichever is greater) ----------
  if (deal.dealType === "vs") {
    if (deal.guaranteeAmount == null || deal.percentage == null) {
      return { supported: false, reason: "Vs deal requires both a guarantee amount and a percentage. One or both are missing.", dealType: deal.dealType };
    }
    const cappedExpenses = deal.expenseCap ? Math.min(totalExpenses, deal.expenseCap) : totalExpenses;
    const netAfterExpenses = Math.max(0, netBoxOffice - cappedExpenses);
    const percentagePayout = netAfterExpenses * deal.percentage;
    const guaranteeWins = deal.guaranteeAmount >= percentagePayout;
    const baseArtistPayout = Math.max(deal.guaranteeAmount, percentagePayout);
    const bonusResult = applyBonuses(parseBonuses(deal), { gross: grossBoxOffice, tickets, capacity: venueCapacity });
    return {
      supported: true,
      grossBoxOffice,
      netBoxOffice,
      totalExpenses: cappedExpenses,
      totalToArtist: baseArtistPayout + bonusResult.totalApplied,
      steps: [
        { label: "Gross box office", value: grossBoxOffice },
        { label: "Less platform & ticketing fees", value: -(totalFees) },
        { label: `Less expenses${deal.expenseCap ? ` (capped at $${deal.expenseCap.toLocaleString()})` : ""}`, value: -(cappedExpenses), note: deal.expenseCap && totalExpenses > deal.expenseCap ? `Actual $${totalExpenses.toLocaleString()} — capped at $${deal.expenseCap.toLocaleString()}` : undefined },
        { label: `Net × ${(deal.percentage * 100).toFixed(0)}% = $${percentagePayout.toFixed(2)}`, value: percentagePayout, note: `$${netAfterExpenses.toFixed(2)} × ${deal.percentage}` },
        { label: `Guarantee = $${deal.guaranteeAmount.toFixed(2)}`, value: deal.guaranteeAmount, note: "Floor — artist always receives at least this" },
        { label: guaranteeWins ? "Guarantee wins — floor applies" : `% of net wins — $${(percentagePayout - deal.guaranteeAmount).toFixed(2)} above guarantee`, value: baseArtistPayout, note: `max($${deal.guaranteeAmount.toFixed(2)}, $${percentagePayout.toFixed(2)})` },
        ...bonusResult.applied.map((b) => ({ label: b.label, value: b.amount, note: b.reason })),
      ],
      finalFormula: guaranteeWins
        ? `guarantee $${deal.guaranteeAmount.toFixed(2)} > % payout $${percentagePayout.toFixed(2)} → $${baseArtistPayout.toFixed(2)}`
        : `% of net $${percentagePayout.toFixed(2)} > guarantee $${deal.guaranteeAmount.toFixed(2)} → $${baseArtistPayout.toFixed(2)}`,
      bonusesApplied: bonusResult.applied,
      bonusesNotTriggered: bonusResult.notTriggered,
    };
  }

  // ---------- everything else: not supported ----------
  const friendlyName: Record<Deal["dealType"], string> = {
    flat: "Flat guarantee",
    percentage_of_gross: "Percentage of gross",
    percentage_of_net: "Percentage of net",
    vs: "Vs deal (guarantee vs %)",
    door: "Door deal",
  };

  return {
    supported: false,
    dealType: deal.dealType,
    reason: `${friendlyName[deal.dealType]} deals aren't supported in the in-app tool yet. Power users at venues like The Crescent default to spreadsheets for these.`,
  };
}

/** Evaluate a list of bonuses against the show's actual numbers. */
function applyBonuses(bonuses: Bonus[], ctx: { gross: number; tickets: number; capacity?: number }) {
  const applied: { label: string; amount: number; reason: string }[] = [];
  const notTriggered: { label: string; amount: number; reason: string }[] = [];

  for (const b of bonuses) {
    if (b.type === "gross_threshold") {
      if (ctx.gross >= b.threshold) {
        applied.push({ label: b.label, amount: b.amount, reason: `Gross ${ctx.gross.toLocaleString()} ≥ ${b.threshold.toLocaleString()}` });
      } else {
        notTriggered.push({ label: b.label, amount: b.amount, reason: `Gross ${ctx.gross.toLocaleString()} < ${b.threshold.toLocaleString()}` });
      }
    } else if (b.type === "sellout") {
      if (ctx.capacity != null && ctx.tickets >= ctx.capacity * 0.95) {
        applied.push({ label: b.label, amount: b.amount, reason: `${ctx.tickets} of ${ctx.capacity} sold` });
      } else {
        notTriggered.push({ label: b.label, amount: b.amount, reason: ctx.capacity != null ? `${ctx.tickets} of ${ctx.capacity} sold (sellout = ≥95%)` : `Capacity unknown — can't evaluate` });
      }
    } else if (b.type === "attendance_threshold") {
      if (ctx.tickets >= b.threshold) {
        applied.push({ label: b.label, amount: b.amount, reason: `${ctx.tickets} ≥ ${b.threshold}` });
      } else {
        notTriggered.push({ label: b.label, amount: b.amount, reason: `${ctx.tickets} < ${b.threshold}` });
      }
    } else if (b.type === "tier_ratchet") {
      notTriggered.push({ label: b.label, amount: 0, reason: "Tier ratchets need vs-deal or % of net support — not yet handled" });
    }
  }

  return { applied, notTriggered, totalApplied: applied.reduce((s, b) => s + b.amount, 0) };
}