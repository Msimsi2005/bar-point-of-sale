export interface StockItem {
  id: string;
  name: string;
  stock: number;
  price: number;
  cost?: number;
  currencyCode?: string;
}

export interface ReceiptDraftLine {
  itemId: string;
  received: number;
  damaged: number;
  unitCost?: number;
  sellingPrice?: number;
  currencyCode?: string;
  batchNo?: string;
  expiryDate?: string;
}

export interface PostedReceiptLine {
  itemId: string;
  itemName: string;
  previousStock: number;
  received: number;
  damaged: number;
  net: number;
  nextStock: number;
  unitCost: number;
  lineCost: number;
  sellingPrice: number;
  currencyCode?: string;
  batchNo?: string;
  expiryDate?: string;
  purchaseUnit: "unit";
}

export interface PostedReceipt {
  id: string;
  timestamp: string;
  staffId: string;
  staffName: string;
  supplier: string;
  reference: string;
  location: string;
  status: "posted";
  lines: PostedReceiptLine[];
  totals: { received: number; damaged: number; net: number; cost: number };
}

function whole(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function money(value: number) {
  return Math.round(value * 100) / 100;
}

// The bar stores one stock count per product. Cases are not a unit on the product,
// so a missing conversion is individual units and is never multiplied.
export function unitsReceived(looseUnits: number, cases = 0, unitsPerCase?: number) {
  const loose = whole(looseUnits);
  if (!unitsPerCase || unitsPerCase < 1) return loose;
  return whole(cases) * Math.trunc(unitsPerCase) + loose;
}

export function postReceipt(
  menu: StockItem[],
  draft: {
    id: string;
    timestamp: string;
    staffId: string;
    staffName: string;
    supplier?: string;
    reference?: string;
    location?: string;
    lines: ReceiptDraftLine[];
  },
  history: PostedReceipt[],
): { menu: StockItem[]; history: PostedReceipt[]; duplicate?: boolean } | { error: string } {
  if (history.some((receipt) => receipt.id === draft.id)) {
    return { menu, history, duplicate: true };
  }

  const nextMenu = menu.map((item) => ({ ...item }));
  const lines: PostedReceiptLine[] = [];
  for (const row of draft.lines) {
    const item = nextMenu.find((entry) => entry.id === row.itemId);
    if (!item) return { error: "Unknown product" };
    if (item.stock === -1) continue;
    const received = unitsReceived(row.received);
    const damaged = whole(row.damaged);
    const unitCost = Number.isFinite(row.unitCost) ? money(Math.max(0, Number(row.unitCost))) : money(item.cost ?? 0);
    const sellingPrice = Number.isFinite(row.sellingPrice) ? money(Math.max(0, Number(row.sellingPrice))) : item.price;
    const priceChanged = sellingPrice !== item.price;
    const costChanged = unitCost !== money(item.cost ?? 0);
    const currencyChanged = Boolean(row.currencyCode) && row.currencyCode !== item.currencyCode;
    const net = received - damaged;
    if (net === 0 && !priceChanged && !costChanged && !currencyChanged && !row.batchNo && !row.expiryDate) continue;
    const nextStock = item.stock + net;
    item.stock = nextStock;
    item.cost = unitCost;
    if (priceChanged) item.price = sellingPrice;
    if (currencyChanged && row.currencyCode) item.currencyCode = row.currencyCode;
    lines.push({
      itemId: item.id,
      itemName: item.name,
      previousStock: nextStock - net,
      received,
      damaged,
      net,
      nextStock,
      unitCost,
      lineCost: money(unitCost * received),
      sellingPrice: item.price,
      currencyCode: item.currencyCode,
      batchNo: row.batchNo,
      expiryDate: row.expiryDate,
      purchaseUnit: "unit",
    });
  }

  if (lines.length === 0) return { error: "Nothing to receive" };
  const receipt: PostedReceipt = {
    id: draft.id,
    timestamp: draft.timestamp,
    staffId: draft.staffId,
    staffName: draft.staffName,
    supplier: draft.supplier?.trim() || "",
    reference: draft.reference?.trim() || draft.id,
    location: draft.location?.trim() || "Bar",
    status: "posted",
    lines,
    totals: {
      received: lines.reduce((sum, line) => sum + line.received, 0),
      damaged: lines.reduce((sum, line) => sum + line.damaged, 0),
      net: lines.reduce((sum, line) => sum + line.net, 0),
      cost: money(lines.reduce((sum, line) => sum + line.lineCost, 0)),
    },
  };
  return { menu: nextMenu, history: [receipt, ...history] };
}

export function closingStock(opening: number, receivedNet: number[], sold: number) {
  return opening + receivedNet.reduce((sum, net) => sum + net, 0) - sold;
}

export function unionReceipts<T extends { id: string }>(existing: T[], incoming: T[]) {
  const byId = new Map<string, T>();
  for (const receipt of existing) if (receipt?.id) byId.set(receipt.id, receipt);
  for (const receipt of incoming) if (receipt?.id && !byId.has(receipt.id)) byId.set(receipt.id, receipt);
  return [...byId.values()];
}
