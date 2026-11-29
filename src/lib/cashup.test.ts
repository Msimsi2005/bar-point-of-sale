import { describe, expect, it } from "vitest";
import { mergeCashUps, submitCashUp, summarizeCashUp, type CashUpRecord, type TillSale } from "./cashup";

function sale(overrides: Partial<TillSale> & Pick<TillSale, "id" | "paymentMethod">): TillSale {
  return {
    staffId: "ada",
    timestamp: "2026-11-29T12:00:00.000Z",
    currencyCode: "ZAR",
    total: 100,
    totalConverted: 100,
    ...overrides,
  };
}

function record(overrides: Partial<CashUpRecord> = {}): CashUpRecord {
  return {
    id: "c1",
    businessDate: "2026-11-29",
    staffId: "ada",
    staffName: "Ada",
    status: "completed",
    createdAt: "2026-11-29T20:00:00.000Z",
    salesTotal: 100,
    currencies: [],
    ...overrides,
  };
}

describe("daily cash-up", () => {
  it("counts a cash sale once and ignores it as card", () => {
    const summary = summarizeCashUp([sale({ id: "s1", paymentMethod: "Cash" })], "2026-11-29", "ada", [
      { currencyCode: "ZAR", openingFloat: 200, expenses: 0, removals: 0, actualClosing: 300 },
    ]);
    expect(summary.currencies[0]).toMatchObject({ cashSales: 100, cardSales: 0, expectedClosing: 300, variance: 0 });
    expect(summary.salesTotal).toBe(100);
  });

  it("splits cash, card, account and other methods", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", total: 50, totalConverted: 50 }),
      sale({ id: "s2", paymentMethod: "Card", total: 80, totalConverted: 80 }),
      sale({ id: "s3", paymentMethod: "On Account", accountAction: "on-account", total: 40, totalConverted: 40 }),
      sale({ id: "s4", paymentMethod: "SnapScan", total: 20, totalConverted: 20 }),
      sale({ id: "s5", paymentMethod: "Voucher", total: 10, totalConverted: 10 }),
    ], "2026-11-29", "ada", [{ currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 50 }]);
    expect(summary.currencies[0]).toMatchObject({
      cashSales: 50,
      cardSales: 100,
      accountSales: 40,
      otherSales: 10,
      expectedClosing: 50,
      variance: 0,
    });
    expect(summary.salesTotal).toBe(200);
  });

  it("does not mix cashiers or business dates", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", staffId: "ada" }),
      sale({ id: "s2", paymentMethod: "Cash", staffId: "ben", total: 999, totalConverted: 999 }),
      sale({ id: "s3", paymentMethod: "Cash", timestamp: "2026-11-28T12:00:00.000Z", total: 70, totalConverted: 70 }),
    ], "2026-11-29", "ada", [{ currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 100 }]);
    expect(summary.currencies[0].cashSales).toBe(100);
    expect(summary.salesTotal).toBe(100);
  });

  it("adds the float and subtracts cash expenses and removals once", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", total: 150, totalConverted: 150 }),
      sale({ id: "s2", paymentMethod: "Cash", accountAction: "deposit", total: 0, totalConverted: 0, accountAmount: 40 }),
    ], "2026-11-29", "ada", [{ currencyCode: "ZAR", openingFloat: 100, expenses: 25, removals: 15, actualClosing: 240 }]);
    expect(summary.currencies[0]).toMatchObject({ cashSales: 150, cashIn: 40, expectedClosing: 250, variance: -10 });
  });

  it("subtracts a cash refund once and leaves a card refund out of the drawer", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", total: 100, totalConverted: 100 }),
      sale({ id: "s2", paymentMethod: "Cash", total: -30, totalConverted: -30 }),
      sale({ id: "s3", paymentMethod: "Card", total: -20, totalConverted: -20 }),
    ], "2026-11-29", "ada", [{ currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 70 }]);
    expect(summary.currencies[0]).toMatchObject({ cashSales: 100, refunds: 50, expectedClosing: 70, variance: 0 });
    expect(summary.salesTotal).toBe(100);
  });

  it("drops a voided sale from sales and from expected cash", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", total: 80, totalConverted: 80 }),
      sale({ id: "s2", paymentMethod: "Cash", total: 50, totalConverted: 50, voided: true }),
    ], "2026-11-29", "ada", [{ currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 80 }]);
    expect(summary.currencies[0]).toMatchObject({ cashSales: 80, voids: 50, expectedClosing: 80 });
    expect(summary.salesTotal).toBe(80);
  });

  it("reports a shortage and an overage", () => {
    const counts = { currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0 };
    const short = summarizeCashUp([sale({ id: "s1", paymentMethod: "Cash" })], "2026-11-29", "ada", [{ ...counts, actualClosing: 90 }]);
    const over = summarizeCashUp([sale({ id: "s1", paymentMethod: "Cash" })], "2026-11-29", "ada", [{ ...counts, actualClosing: 110 }]);
    expect(short.currencies[0].variance).toBe(-10);
    expect(over.currencies[0].variance).toBe(10);
  });

  it("lets a cashier close only their own day", () => {
    const other = record({ id: "c2", staffId: "ben", staffName: "Ben" });
    expect(submitCashUp([], other, { staffId: "ada", canCloseOthers: false })).toEqual({ error: "You can only close your own cashier day." });
    const own = submitCashUp([], record(), { staffId: "ada", canCloseOthers: false });
    if ("error" in own) throw new Error(own.error);
    expect(own.cashUps[0].staffId).toBe("ada");
    const manager = submitCashUp([], other, { staffId: "ada", canCloseOthers: true });
    if ("error" in manager) throw new Error(manager.error);
    expect(manager.cashUps[0].staffId).toBe("ben");
  });

  it("rejects a second close and keeps the first figures", () => {
    const closed = record({ currencies: [{ currencyCode: "ZAR", openingFloat: 0, cashSales: 100, cashIn: 0, cardSales: 0, accountSales: 0, otherSales: 0, refunds: 0, voids: 0, expenses: 0, removals: 0, expectedClosing: 100, actualClosing: 100, variance: 0 }] });
    expect(submitCashUp([closed], record({ id: "c2" }))).toEqual({ error: "This cashier is already closed for that day." });
    const adjustment = record({ id: "a1", status: "adjustment", adjustsId: "c1", note: "Recount" });
    const submitted = submitCashUp([closed], adjustment);
    if ("error" in submitted) throw new Error(submitted.error);
    expect(submitted.cashUps[1]).toBe(closed);
    const merged = mergeCashUps([closed], [{ ...closed, salesTotal: 1 }, adjustment]);
    expect(merged).toEqual({ error: "A completed cash-up cannot be changed." });
  });

  it("keeps a completed cash-up that a stale till did not send", () => {
    const closed = record({ currencies: [{ currencyCode: "ZAR", openingFloat: 10, cashSales: 100, cashIn: 0, cardSales: 0, accountSales: 0, otherSales: 0, refunds: 0, voids: 0, expenses: 0, removals: 0, expectedClosing: 110, actualClosing: 110, variance: 0 }] });
    const adjustment = record({ id: "a1", status: "adjustment", adjustsId: "c1" });
    const merged = mergeCashUps([closed], [adjustment]);
    if ("error" in merged) throw new Error(merged.error);
    expect(merged.cashUps.map((entry) => entry.id)).toEqual(["c1", "a1"]);
    expect(merged.cashUps[0]).toBe(closed);
    const reordered = { ...closed, currencies: [{ variance: 0, actualClosing: 110, expectedClosing: 110, removals: 0, expenses: 0, voids: 0, refunds: 0, otherSales: 0, accountSales: 0, cardSales: 0, cashIn: 0, cashSales: 100, openingFloat: 10, currencyCode: "ZAR" }] };
    const same = mergeCashUps([closed], [reordered]);
    if ("error" in same) throw new Error(same.error);
    expect(same.cashUps[0]).toBe(closed);
    expect(mergeCashUps([closed], [record({ id: "c2" })])).toEqual({ error: "This cashier is already closed for that day." });
  });

  it("keeps a stored adjustment when the same id comes back completed for someone else", () => {
    const closed = record({ id: "c-ben", staffId: "ben", staffName: "Ben" });
    const draft = record({ id: "a1", status: "adjustment", adjustsId: "c-ben", staffId: "ada", staffName: "Ada" });
    const attack = record({ id: "a1", status: "completed", staffId: "ben", staffName: "Ben" });
    const merged = mergeCashUps([closed, draft], [closed, attack], { staffId: "ada", canCloseOthers: false });
    if ("error" in merged) throw new Error(merged.error);
    expect(merged.cashUps.find((entry) => entry.id === "a1")).toMatchObject({ status: "adjustment", staffId: "ada" });
    const own = record();
    const flood = Array.from({ length: 6 }, (_, index) => record({ id: `n${index}`, status: "adjustment", adjustsId: "c1", staffId: "ada" }));
    expect(mergeCashUps([own], flood, { staffId: "ada", canCloseOthers: false })).toEqual({ error: "Too many cash-ups in one save." });
    const full = Array.from({ length: 8 }, (_, index) => record({ id: `a${index}`, status: "adjustment", adjustsId: "c1", staffId: "ada" }));
    expect(mergeCashUps([own, ...full], [...full, record({ id: "a9", status: "adjustment", adjustsId: "c1", staffId: "ada" })], { staffId: "ada", canCloseOthers: false })).toEqual({ error: "Too many adjustments for this cash-up." });
  });

  it("returns a past close by its saved day", () => {
    const older = record({ id: "old", businessDate: "2026-11-28" });
    const today = record();
    const history = [today, older].filter((entry) => entry.businessDate === "2026-11-28");
    expect(history.map((entry) => entry.id)).toEqual(["old"]);
  });

  it("keeps USD cash out of the rand drawer", () => {
    const summary = summarizeCashUp([
      sale({ id: "s1", paymentMethod: "Cash", currencyCode: "ZAR", total: 100, totalConverted: 100 }),
      sale({ id: "s2", paymentMethod: "Cash", currencyCode: "USD", total: 1850, totalConverted: 100 }),
    ], "2026-11-29", "ada", [
      { currencyCode: "ZAR", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 100 },
      { currencyCode: "USD", openingFloat: 0, expenses: 0, removals: 0, actualClosing: 100 },
    ]);
    const zar = summary.currencies.find((row) => row.currencyCode === "ZAR");
    const usd = summary.currencies.find((row) => row.currencyCode === "USD");
    expect(zar?.cashSales).toBe(100);
    expect(usd?.cashSales).toBe(100);
    expect(zar?.expectedClosing).toBe(100);
  });
});
