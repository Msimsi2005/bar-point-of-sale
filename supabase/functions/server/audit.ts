export interface AuditEntry {
  id: string;
  at: string;
  staffId: string;
  staffName: string;
  action: string;
  summary: string;
  ref?: string;
}

export interface AuditActor {
  staffId: string;
  staffName: string;
}

const LIMIT = 300;

function money(value: unknown) {
  const number = Number(value);
  return (Math.round((Number.isFinite(number) ? number : 0) * 100) / 100).toFixed(2);
}

function list(value: unknown): Array<Record<string, any>> {
  return Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : [];
}

export function normalizeAuditLog(value: unknown): AuditEntry[] {
  return list(value).flatMap((row) => {
    if (!row.id || !row.summary) return [];
    const entry: AuditEntry = {
      id: String(row.id),
      at: String(row.at ?? ""),
      staffId: String(row.staffId ?? ""),
      staffName: String(row.staffName ?? ""),
      action: String(row.action ?? ""),
      summary: String(row.summary),
    };
    if (row.ref) entry.ref = String(row.ref);
    return [entry];
  });
}

export function sealedAuditLog(existing: unknown, _incoming?: unknown) {
  return normalizeAuditLog(existing);
}

export function appendAudit(config: Record<string, any>, entries: AuditEntry[]) {
  const existing = normalizeAuditLog(config?.auditLog);
  const seen = new Set(existing.map((entry) => entry.id));
  const fresh = entries.filter((entry) => entry?.id && !seen.has(entry.id));
  return { ...config, auditLog: [...fresh, ...existing].slice(0, LIMIT) };
}

export function auditChanges(
  before: { cashUps?: unknown; stockMovements?: unknown; menu?: unknown; customers?: unknown; staff?: unknown },
  after: { cashUps?: unknown; stockMovements?: unknown; menu?: unknown; customers?: unknown; staff?: unknown },
  actor: AuditActor,
  at: string,
) {
  const entries: AuditEntry[] = [];
  const priorCash = new Set(list(before.cashUps).map((row) => String(row.id)));
  for (const row of list(after.cashUps)) {
    if (!row.id || priorCash.has(String(row.id))) continue;
    const variance = list(row.currencies).map((currency) => `${currency.currencyCode} ${Number(currency.variance) >= 0 ? "+" : ""}${money(currency.variance)}`).join(", ");
    const adjusted = row.status === "adjustment";
    entries.push({
      id: `audit-cashup-${row.id}`,
      at,
      staffId: actor.staffId,
      staffName: actor.staffName,
      action: adjusted ? "cashup.adjusted" : "cashup.closed",
      summary: adjusted
        ? `${row.staffName || actor.staffName} adjusted ${row.businessDate}${variance ? ` (${variance})` : ""}.`
        : `${row.staffName || actor.staffName} closed ${row.businessDate}${variance ? `. Variance ${variance}` : ""}.`,
      ref: String(row.id),
    });
  }

  const priorReceipts = new Set(list(before.stockMovements).map((row) => String(row.id)));
  const receivedNet = new Map<string, number>();
  const receivedCost = new Set<string>();
  for (const receipt of list(after.stockMovements)) {
    if (!receipt.id || priorReceipts.has(String(receipt.id))) continue;
    for (const line of list(receipt.lines)) {
      receivedNet.set(String(line.itemId), (receivedNet.get(String(line.itemId)) ?? 0) + Number(line.net ?? 0));
      receivedCost.add(`${line.itemId}:${money(line.unitCost)}`);
    }
    const supplier = String(receipt.supplier ?? "").trim();
    entries.push({
      id: `audit-receipt-${receipt.id}`,
      at,
      staffId: actor.staffId,
      staffName: actor.staffName,
      action: "stock.received",
      summary: `${receipt.staffName || actor.staffName} received ${receipt.reference || receipt.id}${supplier ? ` from ${supplier}` : ""}. Net ${receipt.totals?.net ?? 0}, cost ${money(receipt.totals?.cost)}.`,
      ref: String(receipt.id),
    });
  }

  const beforeMenu = new Map(list(before.menu).map((item) => [String(item.id), item]));
  const afterIds = new Set<string>();
  for (const item of list(after.menu)) {
    if (!item.id) continue;
    afterIds.add(String(item.id));
    const previous = beforeMenu.get(String(item.id));
    if (!previous) {
      entries.push({ id: `audit-product-${item.id}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "product.added", summary: `${actor.staffName} added ${item.name}.`, ref: String(item.id) });
      continue;
    }
    if (money(previous.price) !== money(item.price)) {
      entries.push({ id: `audit-price-${item.id}-${money(item.price)}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "product.price", summary: `${actor.staffName} changed ${item.name} selling price from ${money(previous.price)} to ${money(item.price)}.`, ref: String(item.id) });
    }
    if (money(previous.cost ?? 0) !== money(item.cost ?? 0) && !receivedCost.has(`${item.id}:${money(item.cost)}`)) {
      entries.push({ id: `audit-cost-${item.id}-${money(item.cost)}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "product.cost", summary: `${actor.staffName} changed ${item.name} cost from ${money(previous.cost ?? 0)} to ${money(item.cost)}.`, ref: String(item.id) });
    }
    const expectedStock = Number(previous.stock) + (receivedNet.get(String(item.id)) ?? 0);
    if (Number(previous.stock) !== -1 && Number(item.stock) !== -1 && Number(item.stock) !== expectedStock) {
      entries.push({ id: `audit-stock-${item.id}-${item.stock}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "stock.adjusted", summary: `${actor.staffName} set ${item.name} stock from ${previous.stock} to ${item.stock}.`, ref: String(item.id) });
    }
  }
  for (const [id, item] of beforeMenu) {
    if (!afterIds.has(id)) {
      entries.push({ id: `audit-removed-${id}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "product.removed", summary: `${actor.staffName} removed ${item.name}.`, ref: id });
    }
  }

  const beforeCustomers = new Map(list(before.customers).map((customer) => [String(customer.id), customer]));
  for (const customer of list(after.customers)) {
    const previous = beforeCustomers.get(String(customer.id));
    if (!previous) continue;
    if (money(previous.creditBalance ?? previous.credit ?? 0) !== money(customer.creditBalance ?? customer.credit ?? 0)) {
      entries.push({ id: `audit-credit-${customer.id}-${money(customer.creditBalance)}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "customer.credit", summary: `${actor.staffName} set ${customer.name} credit from ${money(previous.creditBalance ?? previous.credit ?? 0)} to ${money(customer.creditBalance)}.`, ref: String(customer.id) });
    }
  }

  const beforeStaff = new Map(list(before.staff).map((member) => [String(member.id), member]));
  const afterStaff = new Set<string>();
  for (const member of list(after.staff)) {
    if (!member.id) continue;
    afterStaff.add(String(member.id));
    const previous = beforeStaff.get(String(member.id));
    if (!previous) {
      entries.push({ id: `audit-staff-${member.id}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "staff.added", summary: `${actor.staffName} added ${member.name}.`, ref: String(member.id) });
      continue;
    }
    if (String(previous.pin ?? "") !== String(member.pin ?? "")) {
      entries.push({ id: `audit-pin-${member.id}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "staff.pin", summary: `${actor.staffName} changed the PIN for ${member.name}.`, ref: String(member.id) });
    }
  }
  for (const [id, member] of beforeStaff) {
    if (!afterStaff.has(id)) {
      entries.push({ id: `audit-staff-removed-${id}-${at}`, at, staffId: actor.staffId, staffName: actor.staffName, action: "staff.removed", summary: `${actor.staffName} removed ${member.name}.`, ref: id });
    }
  }
  return entries;
}

export function saleAudit(sale: { id: string; total?: number; paymentMethod?: string; currencyCode?: string; accountAction?: string; items?: Array<{ qty?: number }> }, actor: AuditActor, at: string): AuditEntry {
  const units = (sale.items ?? []).reduce((sum, line) => sum + (Number(line?.qty) || 0), 0);
  const account = sale.accountAction === "on-account" ? " on account" : sale.accountAction === "settlement" ? " as a settlement" : sale.accountAction === "deposit" ? " as a deposit" : "";
  return {
    id: `audit-sale-${sale.id}`,
    at,
    staffId: actor.staffId,
    staffName: actor.staffName,
    action: "sale.charged",
    summary: `${actor.staffName} charged ${money(sale.total)} ${sale.currencyCode || "ZAR"} by ${sale.paymentMethod || "Unknown"}${account}${units ? `, ${units} units` : ""}.`,
    ref: sale.id,
  };
}
