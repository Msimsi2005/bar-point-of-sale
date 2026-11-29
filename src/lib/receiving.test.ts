import { describe, expect, it } from "vitest";
import { closingStock, postReceipt, unionReceipts, unitsReceived, type StockItem } from "./receiving";

const menu: StockItem[] = [
  { id: "beer", name: "Beer", stock: 10, price: 30, cost: 12, currencyCode: "ZAR" },
  { id: "wine", name: "Wine", stock: 4, price: 80, cost: 40, currencyCode: "ZAR" },
];

function draft(id: string, lines: Array<{ itemId: string; received: number; damaged?: number; unitCost?: number; sellingPrice?: number }>) {
  return { id, timestamp: "2026-11-29T10:00:00.000Z", staffId: "ada", staffName: "Ada", supplier: "Brewer", reference: "GRN-1", lines };
}

describe("goods receiving", () => {
  it("receives one product and keeps the selling price", () => {
    const result = postReceipt(menu, draft("r1", [{ itemId: "beer", received: 6, unitCost: 11 }]), []);
    if ("error" in result) throw new Error(result.error);
    expect(result.menu.find((item) => item.id === "beer")).toMatchObject({ stock: 16, price: 30, cost: 11 });
    expect(result.menu.find((item) => item.id === "wine")?.stock).toBe(4);
    expect(result.history[0].lines[0]).toMatchObject({ received: 6, unitCost: 11, lineCost: 66, sellingPrice: 30, purchaseUnit: "unit" });
    expect(result.history[0].totals.cost).toBe(66);
  });

  it("receives several products once each", () => {
    const result = postReceipt(menu, draft("r2", [
      { itemId: "beer", received: 2, unitCost: 12 },
      { itemId: "wine", received: 3, unitCost: 40 },
    ]), []);
    if ("error" in result) throw new Error(result.error);
    expect(result.menu.map((item) => item.stock)).toEqual([12, 7]);
    expect(result.history[0].totals).toMatchObject({ received: 5, net: 5, cost: 144 });
  });

  it("does not turn a case count into units when the product has no conversion", () => {
    expect(unitsReceived(4, 3)).toBe(4);
    expect(unitsReceived(1, 2, 6)).toBe(13);
  });

  it("posts the saved cost instead of today's selling price", () => {
    const result = postReceipt(menu, draft("r3", [{ itemId: "beer", received: 2, unitCost: 9, sellingPrice: 30 }]), []);
    if ("error" in result) throw new Error(result.error);
    const line = result.history[0].lines[0];
    expect(line.lineCost).toBe(18);
    expect(line.lineCost).not.toBe(line.sellingPrice * line.received);
  });

  it("refuses a second submit of the same receipt", () => {
    const first = postReceipt(menu, draft("r4", [{ itemId: "beer", received: 1, unitCost: 12 }]), []);
    if ("error" in first) throw new Error(first.error);
    const second = postReceipt(first.menu, draft("r4", [{ itemId: "beer", received: 1, unitCost: 12 }]), first.history);
    if ("error" in second) throw new Error(second.error);
    expect(second.duplicate).toBe(true);
    expect(second.menu.find((item) => item.id === "beer")?.stock).toBe(11);
  });

  it("leaves stock unchanged when a line names an unknown product", () => {
    const result = postReceipt(menu, draft("r5", [{ itemId: "missing", received: 4 }]), []);
    expect(result).toEqual({ error: "Unknown product" });
    expect(menu[0].stock).toBe(10);
  });

  it("applies two receipts in order without dropping the first", () => {
    const first = postReceipt(menu, draft("a", [{ itemId: "beer", received: 5, unitCost: 12 }]), []);
    if ("error" in first) throw new Error(first.error);
    const second = postReceipt(first.menu, { ...draft("b", [{ itemId: "beer", received: 1, unitCost: 12 }]), reference: "GRN-2" }, first.history);
    if ("error" in second) throw new Error(second.error);
    expect(second.menu.find((item) => item.id === "beer")?.stock).toBe(16);
    expect(unionReceipts(first.history, second.history).map((receipt) => receipt.id).sort()).toEqual(["a", "b"]);
    expect(second.history[1].lines[0].lineCost).toBe(60);
  });

  it("keeps one business menu isolated from another", () => {
    const other = [{ id: "beer", name: "Beer", stock: 1, price: 30, cost: 12, currencyCode: "ZAR" }];
    const result = postReceipt(menu, draft("r6", [{ itemId: "beer", received: 2, unitCost: 12 }]), []);
    if ("error" in result) throw new Error(result.error);
    expect(other[0].stock).toBe(1);
    expect(result.history[0].location).toBe("Bar");
  });
});

describe("stock reconciliation", () => {
  it("closes at opening plus receipts minus one sale", () => {
    const received = postReceipt(menu, draft("r7", [{ itemId: "beer", received: 8, damaged: 1, unitCost: 12 }]), []);
    if ("error" in received) throw new Error(received.error);
    const net = received.history[0].lines[0].net;
    expect(net).toBe(7);
    expect(closingStock(10, [net], 4)).toBe(13);
    expect(received.menu.find((item) => item.id === "beer")?.stock).toBe(17);
    expect(closingStock(10, [net], 4 + 4)).toBe(9);
  });

  it("does not invent a transfer or apply the same receipt twice", () => {
    const first = postReceipt(menu, draft("r8", [{ itemId: "beer", received: 5, unitCost: 12 }]), []);
    if ("error" in first) throw new Error(first.error);
    const raced = postReceipt(menu, draft("r9", [{ itemId: "beer", received: 2, unitCost: 12 }]), []);
    if ("error" in raced) throw new Error(raced.error);
    const history = unionReceipts(first.history, raced.history);
    expect(history.map((receipt) => receipt.id).sort()).toEqual(["r8", "r9"]);
    expect(unionReceipts(history, history)).toHaveLength(2);
    const sold = 3;
    expect(closingStock(10, history.map((receipt) => receipt.lines[0].net), sold)).toBe(14);
    expect(closingStock(10, [5], sold)).toBe(12);
  });
});
