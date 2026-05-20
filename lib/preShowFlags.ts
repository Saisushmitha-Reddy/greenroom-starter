import type { Deal, Expense } from "@/db/schema";

export type FlagSeverity = "critical" | "warn" | "info";

export type PreShowFlag = {
  id: string;
  severity: FlagSeverity;
  type: "recoup_ambiguity" | "ratchet_conflict" | "hospitality_near_cap" | "hospitality_over_cap" | "freetext_only_bonus" | "unsupported_deal_type" | "status_signoff_conflict";
  title: string;
  detail: string;
  suggestedAction: string;
  draftEmailSnippet?: string;
};

interface FlagInput {
  deal: Deal;
  expenses: Expense[];
  settlementStatus?: string | null;
  signoffText?: string | null;
}

export function generatePreShowFlags(input: FlagInput): PreShowFlag[] {
  const { deal, expenses, settlementStatus, signoffText } = input;
  const flags: PreShowFlag[] = [];
  const notes = deal.dealNotesFreetext?.toLowerCase() ?? "";

  if (notes.includes("recoup") && !notes.includes("inside cap") && !notes.includes("outside cap") && !notes.includes("inside the cap") && !notes.includes("outside the cap") && !notes.includes("separate from") && !notes.includes("part of the cap")) {
    flags.push({ id: "recoup_ambiguity", severity: "critical", type: "recoup_ambiguity", title: "Marketing recoup — inside or outside the expense cap?", detail: "The deal notes mention a recoup without specifying whether it's inside or outside the expense cap. This exact ambiguity caused the Coastal Spell dispute ($720 concession, March 2025). Both interpretations are defensible until one is confirmed in writing.", suggestedAction: "Email the agent today to confirm: is the recoup inside the $" + (deal.expenseCap ?? "?") + " expense cap, or deducted separately from gross?", draftEmailSnippet: "Hi [agent name],\n\nQuick clarification on the [artist] deal before the show this [day]: the deal notes include a marketing recoup. Can you confirm whether that recoup is inside the $" + (deal.expenseCap ?? "?") + " expense cap, or deducted separately from gross before we apply the percentage?\n\nEasier to nail this down now than at 2am. Thanks —\nMariana" });
  }

  if (notes.includes("ratchet") || notes.includes("escalator")) {
    let structuredRatchetExists = false;
    if (deal.bonusesJson) {
      try {
        const bonuses = JSON.parse(deal.bonusesJson);
        structuredRatchetExists = Array.isArray(bonuses) ? bonuses.some((b: { type: string }) => b.type === "tier_ratchet") : false;
      } catch { structuredRatchetExists = false; }
    }
    if (!structuredRatchetExists) {
      flags.push({ id: "ratchet_conflict", severity: "critical", type: "ratchet_conflict", title: "Tier ratchet in deal notes — structured fields not updated", detail: "The deal notes describe a percentage ratchet but the structured bonus fields don't reflect it. The calculator will use the base percentage only — missing the ratchet upside if the threshold is hit.", suggestedAction: "Confirm the ratchet threshold and update the structured bonus fields before the show. If the threshold is near current ticket sales, the difference could be significant." });
    }
  }

  const hospitalitySpend = expenses.filter((e) => e.category === "hospitality" && !e.absorbedByVenue).reduce((sum, e) => sum + e.amount, 0);
  if (deal.hospitalityCap && hospitalitySpend > 0) {
    const pct = hospitalitySpend / deal.hospitalityCap;
    if (pct > 1.0) {
      flags.push({ id: "hospitality_over_cap", severity: "critical", type: "hospitality_over_cap", title: "Hospitality over cap — $" + (hospitalitySpend - deal.hospitalityCap).toFixed(0) + " over", detail: "Current hospitality spend: $" + hospitalitySpend.toFixed(0) + " against a $" + deal.hospitalityCap + " cap. The overage needs to be resolved before settlement.", suggestedAction: "Decide now whether to absorb the overage. If absorbing, mark it in expenses before showday so the TM isn't surprised.", draftEmailSnippet: "Hi [agent name],\n\nHeads up before [artist]'s show [day]: hospitality has run to $" + hospitalitySpend.toFixed(0) + " against the $" + deal.hospitalityCap + " rider cap. We're absorbing the $" + (hospitalitySpend - deal.hospitalityCap).toFixed(0) + " overage — just flagging it before the table.\n\nMariana" });
    } else if (pct >= 0.8) {
      flags.push({ id: "hospitality_near_cap", severity: "warn", type: "hospitality_near_cap", title: "Hospitality at " + Math.round(pct * 100) + "% of cap — monitor before show", detail: "Current hospitality spend: $" + hospitalitySpend.toFixed(0) + " of $" + deal.hospitalityCap + " cap (" + Math.round(pct * 100) + "%). Monitor before showday.", suggestedAction: "Check hospitality budget with the production manager. If it's going over, decide now." });
    }
  }

  const bonusKeywords = ["bonus", "sellout bonus", "+ $", "+$", "incentive"];
  const freTextHasBonus = bonusKeywords.some((k) => notes.includes(k));
  const hasStructuredBonus = !!deal.bonusesJson && deal.bonusesJson !== "[]";
  if (freTextHasBonus && !hasStructuredBonus) {
    flags.push({ id: "freetext_only_bonus", severity: "warn", type: "freetext_only_bonus", title: "Bonus in deal notes but not in structured fields", detail: "The deal notes describe a bonus but the structured bonus fields are empty. The settlement calculator won't apply it automatically.", suggestedAction: "Add the bonus to the structured bonus fields so the calculator can evaluate it on showday." });
  }

  if (["vs", "percentage_of_net", "door"].includes(deal.dealType)) {
    flags.push({ id: "unsupported_deal_type", severity: "info", type: "unsupported_deal_type", title: (deal.dealType === "vs" ? "Vs deal" : deal.dealType === "percentage_of_net" ? "% of net deal" : "Door deal") + " — calculator now supported", detail: "This deal type now has in-app calculator support. Run the settlement in-app rather than switching to a spreadsheet.", suggestedAction: "Go to the settlement page and run the calculator. Verify the output before showday." });
  }

  if (settlementStatus === "disputed" && signoffText) {
    const positiveSignals = ["looks good", "ok", "👍", "wire", "sign off", "good night", "sounds right"];
    const isPositiveSignoff = positiveSignals.some((s) => signoffText.toLowerCase().includes(s));
    if (isPositiveSignoff) {
      flags.push({ id: "status_signoff_conflict", severity: "warn", type: "status_signoff_conflict", title: "Status conflict — TM said yes, system says disputed", detail: "Settlement is marked Disputed but the recorded sign-off says \"" + signoffText + "\". The TM verbally agreed but someone disputed by email after. System state doesn't match reality.", suggestedAction: "Clarify with the agent: is the verbal sign-off the agreement, or is the email dispute still open? Update the status to match." });
    }
  }

  return flags;
}

export function daysUntilShow(showDate: string): number {
  const show = new Date(showDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((show.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}