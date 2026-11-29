import { businessDateKey, roundMoney } from "./money";

export interface TillSale {
  id: string;
  staffId: string;
  timestamp: string | Date;
  paymentMethod: string;
  currencyCode: string;
  total: number;
  totalConverted: number;
  accountAction?: string;
  accountAmount?: number;
  voided?: boolean;
}

export interface CashCount {
  currencyCode: string;
  openingFloat: number;
  expenses: number;
  removals: number;
  actualClosing: number;
}

export interface CurrencyCashUp {
  currencyCode: string;
  openingFloat: number;
  cashSales: number;
  cashIn: number;
  cardSales: number;
  accountSales: number;
  otherSales: number;
  refunds: number;
  voids: number;
  expenses: number;
  removals: number;
  expectedClosing: number;
  actualClosing: number;
  variance: number;
}

export interface CashUpRecord {
  id: string;
  businessDate: string;
  staffId: string;
  staffName: string;
  status: "completed" | "adjustment";
  adjustsId?: string;
  createdAt: string;
  note?: string;
  salesTotal: number;
  currencies: CurrencyCashUp[];
}

function amount(value: number) {
  return roundMoney(Number.isFinite(value) ? value : 0);
}

function when(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function isCashMethod(method: string) {
  return /(^|[^a-z])cash([^a-z]|$)/i.test(method);
}

export function isCardMethod(method: string) {
  return /card|snapscan|zapper|eft|apple pay/i.test(method);
}

function tender(sale: TillSale) {
  if (sale.accountAction === "settlement" || sale.accountAction === "deposit") {
    return amount(sale.accountAmount ?? sale.totalConverted ?? 0);
  }
  return amount(sale.totalConverted ?? 0);
}

export function summarizeCashUp(sales: TillSale[], businessDate: string, staffId: string, counts: CashCount[]): { currencies: CurrencyCashUp[]; salesTotal: number } {
  const mine = sales.filter((sale) => {
    const date = when(sale.timestamp);
    return sale.staffId === staffId && date !== null && businessDateKey(date) === businessDate;
  });
  const codes = new Set<string>(counts.map((count) => count.currencyCode || "ZAR"));
  for (const sale of mine) codes.add(sale.currencyCode || "ZAR");
  if (codes.size === 0) codes.add("ZAR");

  let salesTotal = 0;
  const currencies = [...codes].map((currencyCode) => {
    const count = counts.find((entry) => entry.currencyCode === currencyCode);
    const openingFloat = amount(Math.max(0, count?.openingFloat ?? 0));
    const expenses = amount(Math.max(0, count?.expenses ?? 0));
    const removals = amount(Math.max(0, count?.removals ?? 0));
    const actualClosing = amount(Math.max(0, count?.actualClosing ?? 0));
    let cashSales = 0;
    let cashIn = 0;
    let cardSales = 0;
    let accountSales = 0;
    let otherSales = 0;
    let refunds = 0;
    let voids = 0;
    for (const sale of mine) {
      if ((sale.currencyCode || "ZAR") !== currencyCode) continue;
      const paid = tender(sale);
      if (sale.voided) {
        voids = amount(voids + Math.abs(paid));
        continue;
      }
      const refund = paid < 0 || /refund/i.test(sale.paymentMethod);
      if (refund) {
        refunds = amount(refunds + Math.abs(paid));
        continue;
      }
      const goodsSale = sale.accountAction !== "settlement" && sale.accountAction !== "deposit";
      if (goodsSale) salesTotal = amount(salesTotal + amount(sale.total));
      if (sale.accountAction === "on-account" || sale.paymentMethod.trim().toLowerCase() === "on account") {
        accountSales = amount(accountSales + Math.abs(paid));
        continue;
      }
      if (sale.accountAction === "settlement" || sale.accountAction === "deposit") {
        if (isCashMethod(sale.paymentMethod)) cashIn = amount(cashIn + paid);
        else if (isCardMethod(sale.paymentMethod)) cardSales = amount(cardSales + paid);
        else otherSales = amount(otherSales + paid);
        continue;
      }
      if (isCashMethod(sale.paymentMethod)) cashSales = amount(cashSales + paid);
      else if (isCardMethod(sale.paymentMethod)) cardSales = amount(cardSales + paid);
      else otherSales = amount(otherSales + paid);
    }
    const cashRefunds = mine
      .filter((sale) => (sale.currencyCode || "ZAR") === currencyCode && !sale.voided && isCashMethod(sale.paymentMethod) && (tender(sale) < 0 || /refund/i.test(sale.paymentMethod)))
      .reduce((sum, sale) => amount(sum + Math.abs(tender(sale))), 0);
    const expectedClosing = amount(openingFloat + cashSales + cashIn - cashRefunds - expenses - removals);
    return {
      currencyCode,
      openingFloat,
      cashSales,
      cashIn,
      cardSales,
      accountSales,
      otherSales,
      refunds,
      voids,
      expenses,
      removals,
      expectedClosing,
      actualClosing,
      variance: amount(actualClosing - expectedClosing),
    };
  });
  return { currencies, salesTotal };
}

export function submitCashUp(existing: CashUpRecord[], record: CashUpRecord, actor?: { staffId: string; canCloseOthers: boolean }): { cashUps: CashUpRecord[] } | { error: string } {
  if (actor && !actor.canCloseOthers && record.staffId !== actor.staffId) return { error: "You can only close your own cashier day." };
  if (record.status === "completed") {
    const clash = existing.find((entry) => entry.status === "completed" && entry.businessDate === record.businessDate && entry.staffId === record.staffId);
    if (clash) return { error: "This cashier is already closed for that day." };
  }
  if (record.status === "adjustment") {
    const original = existing.find((entry) => entry.id === record.adjustsId && entry.status === "completed");
    if (!original) return { error: "An adjustment needs the completed cash-up." };
    if (original.businessDate !== record.businessDate || original.staffId !== record.staffId) {
      return { error: "An adjustment must stay on the same cashier and day." };
    }
  }
  const kept = existing.map((entry) => entry.status === "completed" ? entry : entry);
  return { cashUps: [record, ...kept.filter((entry) => entry.id !== record.id)] };
}

function sameNumber(left: number, right: number) {
  return amount(left) === amount(right);
}

export function sameCompletedCashUp(saved: CashUpRecord, incoming: CashUpRecord) {
  if (saved.salesTotal !== incoming.salesTotal || saved.businessDate !== incoming.businessDate || saved.staffId !== incoming.staffId) return false;
  const left = [...saved.currencies].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
  const right = [...(incoming.currencies ?? [])].sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
  if (left.length !== right.length) return false;
  return left.every((row, index) => {
    const other = right[index];
    return row.currencyCode === other.currencyCode
      && sameNumber(row.openingFloat, other.openingFloat)
      && sameNumber(row.cashSales, other.cashSales)
      && sameNumber(row.cashIn, other.cashIn)
      && sameNumber(row.cardSales, other.cardSales)
      && sameNumber(row.accountSales, other.accountSales)
      && sameNumber(row.otherSales, other.otherSales)
      && sameNumber(row.refunds, other.refunds)
      && sameNumber(row.voids, other.voids)
      && sameNumber(row.expenses, other.expenses)
      && sameNumber(row.removals, other.removals)
      && sameNumber(row.expectedClosing, other.expectedClosing)
      && sameNumber(row.actualClosing, other.actualClosing)
      && sameNumber(row.variance, other.variance);
  });
}

export function mergeCashUps(existing: CashUpRecord[], incoming: CashUpRecord[]) {
  const prior = Array.isArray(existing) ? existing : [];
  const next = Array.isArray(incoming) ? incoming : [];
  for (const row of prior) {
    if (row.status !== "completed") continue;
    const found = next.find((entry) => entry.id === row.id);
    if (found && !sameCompletedCashUp(row, found)) return { error: "A completed cash-up cannot be changed." };
  }
  const kept = prior.map((entry) => entry.status === "completed" ? entry : (next.find((row) => row.id === entry.id) ?? entry));
  const ids = new Set(kept.map((entry) => entry.id));
  const added: CashUpRecord[] = [];
  for (const row of next) {
    if (!row?.id || ids.has(row.id)) continue;
    if (row.status === "adjustment") {
      const original = kept.find((entry) => entry.id === row.adjustsId && entry.status === "completed")
        ?? next.find((entry) => entry.id === row.adjustsId && entry.status === "completed");
      if (!original) return { error: "An adjustment needs the completed cash-up." };
      if (original.businessDate !== row.businessDate || original.staffId !== row.staffId) return { error: "An adjustment must stay on the same cashier and day." };
    }
    added.push(row);
    ids.add(row.id);
  }
  const cashUps = [...kept, ...added];
  const seen = new Set<string>();
  for (const row of cashUps) {
    if (row.status !== "completed") continue;
    const key = `${row.businessDate}|${row.staffId}`;
    if (seen.has(key)) return { error: "This cashier is already closed for that day." };
    seen.add(key);
  }
  return { cashUps };
}
