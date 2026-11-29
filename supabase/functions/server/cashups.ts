const NEW_ROW_CAP = 5;
const ADJUSTMENT_CAP = 8;

function cashAmount(value: unknown) {
  const number = Number(value);
  return Math.round((Number.isFinite(number) ? number : 0) * 100) / 100;
}

function sameCompletedCashUp(saved: any, incoming: any) {
  if (saved?.salesTotal !== incoming?.salesTotal || saved?.businessDate !== incoming?.businessDate || saved?.staffId !== incoming?.staffId) return false;
  const fields = ["openingFloat", "cashSales", "cashIn", "cardSales", "accountSales", "otherSales", "refunds", "voids", "expenses", "removals", "expectedClosing", "actualClosing", "variance"];
  const left = [...(saved.currencies ?? [])].sort((a, b) => String(a?.currencyCode).localeCompare(String(b?.currencyCode)));
  const right = [...(incoming.currencies ?? [])].sort((a, b) => String(a?.currencyCode).localeCompare(String(b?.currencyCode)));
  if (left.length !== right.length) return false;
  return left.every((row, index) => {
    const other = right[index];
    return row?.currencyCode === other?.currencyCode && fields.every((field) => cashAmount(row?.[field]) === cashAmount(other?.[field]));
  });
}

export function guardCashUps(existing: any[], incoming: any[], actor?: { staffId?: string; canCloseOthers?: boolean }) {
  const prior = Array.isArray(existing) ? existing : [];
  const next = Array.isArray(incoming) ? incoming : [];
  for (const row of prior) {
    if (row?.status !== "completed") continue;
    const found = next.find((entry) => entry?.id === row.id);
    if (found && !sameCompletedCashUp(row, found)) return { error: "A completed cash-up cannot be changed." };
  }
  const kept = prior.slice();
  const ids = new Set(kept.map((entry) => entry?.id));
  const added = [];
  for (const row of next) {
    if (!row?.id || ids.has(row.id)) continue;
    if (actor && !actor.canCloseOthers && String(row.staffId ?? "") !== String(actor.staffId ?? "")) return { error: "You can only close your own cashier day." };
    if (row.status === "adjustment") {
      const original = [...kept, ...added].find((entry) => entry?.id === row.adjustsId && entry?.status === "completed")
        ?? next.find((entry) => entry?.id === row.adjustsId && entry?.status === "completed");
      if (!original) return { error: "An adjustment needs the completed cash-up." };
      if (original.businessDate !== row.businessDate || String(original.staffId) !== String(row.staffId)) return { error: "An adjustment must stay on the same cashier and day." };
      const already = [...kept, ...added].filter((entry) => entry?.status === "adjustment" && entry?.adjustsId === row.adjustsId).length;
      if (already >= ADJUSTMENT_CAP) return { error: "Too many adjustments for this cash-up." };
    }
    added.push(row);
    ids.add(row.id);
    if (added.length > NEW_ROW_CAP) return { error: "Too many cash-ups in one save." };
  }
  const cashUps = [...kept, ...added];
  const seen = new Set<string>();
  for (const row of cashUps) {
    if (row?.status !== "completed") continue;
    const key = `${row.businessDate}|${row.staffId}`;
    if (seen.has(key)) return { error: "This cashier is already closed for that day." };
    seen.add(key);
  }
  return { cashUps };
}
