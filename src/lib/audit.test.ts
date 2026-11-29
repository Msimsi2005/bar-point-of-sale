import { describe, expect, it } from "vitest";
import { appendAudit, auditChanges, saleAudit, sealedAuditLog } from "./audit";

const actor = { staffId: "ada", staffName: "Ada" };
const at = "2026-11-29T18:00:00.000Z";

describe("audit log", () => {
  it("records a cash-up close and an adjustment once", () => {
    const closed = auditChanges({ cashUps: [] }, {
      cashUps: [{ id: "c1", status: "completed", staffName: "Ada", businessDate: "2026-11-29", currencies: [{ currencyCode: "ZAR", variance: -10 }] }],
    }, actor, at);
    expect(closed[0]).toMatchObject({ action: "cashup.closed", ref: "c1" });
    expect(closed[0].summary).toContain("Variance ZAR -10.00");
    const again = auditChanges({ cashUps: [{ id: "c1" }] }, { cashUps: [{ id: "c1", status: "completed" }] }, actor, at);
    expect(again).toEqual([]);
    const adjusted = auditChanges({ cashUps: [{ id: "c1" }] }, {
      cashUps: [{ id: "c1" }, { id: "a1", status: "adjustment", staffName: "Ada", businessDate: "2026-11-29", currencies: [{ currencyCode: "ZAR", variance: 5 }] }],
    }, actor, at);
    expect(adjusted.map((entry) => entry.action)).toEqual(["cashup.adjusted"]);
  });

  it("records a receipt without a second cost line, and records a selling-price change", () => {
    const entries = auditChanges({
      menu: [{ id: "beer", name: "Beer", price: 30, cost: 12, stock: 10 }],
      stockMovements: [],
    }, {
      menu: [{ id: "beer", name: "Beer", price: 32, cost: 11, stock: 16 }],
      stockMovements: [{ id: "r1", staffName: "Ada", reference: "GRN-1", supplier: "Brewer", totals: { net: 6, cost: 66 }, lines: [{ itemId: "beer", net: 6, unitCost: 11 }] }],
    }, actor, at);
    expect(entries.map((entry) => entry.action)).toEqual(["stock.received", "product.price"]);
    expect(entries[0].summary).toContain("GRN-1 from Brewer");
    expect(entries[0].summary).toContain("66.00");
    expect(entries[1].summary).toContain("30.00");
    expect(entries[1].summary).toContain("32.00");
  });

  it("records a stock edit and a credit edit that a receipt or sale did not explain", () => {
    const entries = auditChanges({
      menu: [{ id: "beer", name: "Beer", price: 30, cost: 12, stock: 10 }],
      customers: [{ id: "alex", name: "Alex", creditBalance: -50 }],
    }, {
      menu: [{ id: "beer", name: "Beer", price: 30, cost: 12, stock: 7 }],
      customers: [{ id: "alex", name: "Alex", creditBalance: -20 }],
    }, actor, at);
    expect(entries.map((entry) => entry.action)).toEqual(["stock.adjusted", "customer.credit"]);
  });

  it("records a PIN change without the PIN", () => {
    const entries = auditChanges({
      staff: [{ id: "ada", name: "Ada", pin: "pbkdf2$old" }],
    }, {
      staff: [{ id: "ada", name: "Ada", pin: "pbkdf2$new-secret" }],
    }, actor, at);
    expect(entries[0].action).toBe("staff.pin");
    expect(JSON.stringify(entries)).not.toContain("new-secret");
    expect(JSON.stringify(entries)).not.toContain("pbkdf2");
  });

  it("keeps the server entry when a save repeats it or tries to replace it", () => {
    const original = { id: "audit-cashup-c1", at, staffId: "ada", staffName: "Ada", action: "cashup.closed", summary: "Ada closed 2026-11-29." };
    const first = appendAudit({}, [original]);
    const next = appendAudit(first, [original, { ...original, id: "audit-receipt-r1", action: "stock.received", summary: "Ada received GRN-1." }]);
    expect(next.auditLog.map((entry) => entry.id)).toEqual(["audit-receipt-r1", "audit-cashup-c1"]);
    expect(sealedAuditLog([original], [{ ...original, summary: "Variance erased" }])).toEqual([original]);
  });

  it("describes a charged sale without storing a token", () => {
    const entry = saleAudit({ id: "s1", total: 115, paymentMethod: "Cash", currencyCode: "ZAR", items: [{ qty: 2 }], accountAction: "purchase" }, actor, at);
    expect(entry.summary).toBe("Ada charged 115.00 ZAR by Cash, 2 units.");
    expect(entry.id).toBe("audit-sale-s1");
  });
});
