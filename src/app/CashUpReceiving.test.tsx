import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPanel, POSView } from "./App";

const permissions = {
  adminAccess: true,
  editProducts: true,
  editCategories: true,
  editPayments: true,
  editCurrencies: true,
  editVat: true,
  editBusiness: true,
  manageStaff: true,
  manageCustomers: true,
  viewSales: true,
  manageSystem: true,
  openTabs: true,
  editOrders: true,
  chargeTabs: true,
  useClientDisplay: true,
};

const config = {
  defaultCurrencyCode: "ZAR",
  allowZeroSales: false,
  allowCredits: true,
  vatEnabled: true,
  vatRate: 15,
  currencies: [
    { code: "ZAR", symbol: "R", name: "South African Rand", rate: 1, enabled: true },
    { code: "USD", symbol: "$", name: "US Dollar", rate: 0.054, enabled: true },
  ],
  paymentMethods: [{ id: "cash", name: "Cash", icon: "cash", enabled: true }],
  categories: [{ name: "Beer", enabled: true }],
  printers: [],
  scanners: [],
  stockMovements: [],
    cashUps: [],
    auditLog: [{ id: "audit-cashup-c1", at: "2026-11-29T18:00:00.000Z", staffId: "owner", staffName: "Ada", action: "cashup.closed", summary: "Ada closed 2026-11-29. Variance ZAR -10.00." }],
  posState: { tabs: [{ id: "t1", name: "Bar", orders: [], opened: "2026-11-29T08:00:00.000Z" }], activeTabId: "t1" },
  receiptTemplate: { headerLine1: "", headerLine2: "", footerLine: "", showLogo: false, showAddress: false, showPhone: false, showVatNumber: false, showTabName: true, showPaymentMethod: true },
};

function tenant(overrides: Record<string, unknown> = {}) {
  return {
    id: "tenant-1",
    email: "venue@example.com",
    password: "",
    plan: "starter",
    businessInfo: { name: "Misty", logo: null, address: "", phone: "", email: "venue@example.com", website: "", regNumber: "", vatNumber: "" },
    config,
    menu: [{ id: "beer", name: "Beer", category: "Beer", price: 30, cost: 12, description: "Bottle", stock: 10, currencyCode: "ZAR" }],
    sales: [
      { id: "s1", staffId: "owner", timestamp: new Date(), paymentMethod: "Cash", currencyCode: "ZAR", total: 100, totalConverted: 100, items: [], subtotal: 100, tax: 0 },
      { id: "s2", staffId: "ben", timestamp: new Date(), paymentMethod: "Cash", currencyCode: "ZAR", total: 999, totalConverted: 999, items: [], subtotal: 999, tax: 0 },
    ],
    customers: [],
    staff: [
      { id: "owner", name: "Ada", role: "owner", permissions },
      { id: "ben", name: "Ben", role: "bartender", permissions: { ...permissions, adminAccess: false, viewSales: false } },
    ],
    createdAt: new Date("2026-11-29T08:00:00.000Z"),
    ...overrides,
  };
}

describe("cash-up and receiving screens", () => {
  it("closes one cashier from that cashier's sales and will not close the day twice", async () => {
    const user = userEvent.setup();
    const saved: Array<{ config: { cashUps?: Array<{ status: string; staffId: string; currencies: Array<{ cashSales: number; expectedClosing: number; variance: number }> }> } }> = [];
    render(<POSView tenant={tenant() as never} staffId="owner" onTenantChange={(next) => saved.push(next as never)} onSalePersisted={() => undefined} onAdmin={() => undefined} onClient={() => undefined} onLogout={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "Cash-up" }));
    expect(screen.getByText("Cash R100.00")).toBeInTheDocument();
    expect(screen.queryByText("Cash R999.00")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("ZAR openingFloat"), "50");
    await user.type(screen.getByLabelText("ZAR actualClosing"), "150");
    await user.click(screen.getByRole("button", { name: "Close cashier" }));

    const closed = saved.at(-1)?.config.cashUps?.[0];
    expect(closed?.status).toBe("completed");
    expect(closed?.staffId).toBe("owner");
    expect(closed?.currencies[0]).toMatchObject({ cashSales: 100, expectedClosing: 150, variance: 0 });
    fireEvent.change(screen.getByLabelText("Business date"), { target: { value: "2026-11-28" } });
    expect(screen.getByLabelText("ZAR openingFloat")).toHaveValue("");

    cleanup();
    render(<POSView tenant={tenant({ config: { ...config, cashUps: saved.at(-1)?.config.cashUps } }) as never} staffId="owner" onTenantChange={() => undefined} onSalePersisted={() => undefined} onAdmin={() => undefined} onClient={() => undefined} onLogout={() => undefined} />);
    await user.click(screen.getByRole("button", { name: "Cash-up" }));
    expect(screen.getByRole("button", { name: "Adjust" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close cashier" })).not.toBeInTheDocument();
  });

  it("receives stock once, keeps the selling price, and stores the purchase cost", async () => {
    const user = userEvent.setup();
    const saved: Array<{ menu: Array<{ id: string; stock: number; price: number; cost?: number }>; config: { stockMovements?: Array<{ supplier?: string; lines: Array<{ lineCost?: number; sellingPrice?: number }> }> } }> = [];
    render(<AdminPanel tenant={tenant() as never} currentStaffId="owner" onTenantChange={(next) => saved.push(next as never)} onCredentialsUpdate={async () => undefined} onBack={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "Receive Stock" }));
    await user.type(screen.getByLabelText("Supplier"), "Brewer");
    await user.type(screen.getByLabelText("Beer received"), "6");
    await user.clear(screen.getByLabelText("Beer unit cost"));
    await user.type(screen.getByLabelText("Beer unit cost"), "11");
    await user.click(screen.getByRole("button", { name: "Apply Session" }));

    await waitFor(() => expect(saved.at(-1)?.menu.find((item) => item.id === "beer")).toMatchObject({ stock: 16, price: 30, cost: 11 }));
    const receipt = saved.at(-1)?.config.stockMovements?.[0];
    expect(receipt?.supplier).toBe("Brewer");
    expect(receipt?.lines[0]).toMatchObject({ lineCost: 66, sellingPrice: 30 });
  });

  it("shows the newest receipt first when older ones were stored ahead of it", () => {
    const older = Array.from({ length: 9 }, (_, index) => ({
      id: `old-${index}`,
      timestamp: `2026-01-${String(index + 1).padStart(2, "0")}T10:00:00.000Z`,
      staffId: "owner",
      staffName: "Ada",
      lines: [],
      totals: { received: 1, damaged: 0, net: 1 },
      reference: index === 0 ? "OLD-FIRST" : `OLD-${index}`,
      supplier: "",
      location: "Bar",
      status: "posted",
    }));
    const newest = { ...older[0], id: "new", timestamp: "2026-11-29T10:00:00.000Z", reference: "NEW-GRN" };
    render(<AdminPanel tenant={tenant({ config: { ...config, stockMovements: [...older, newest] } }) as never} currentStaffId="owner" onTenantChange={() => undefined} onCredentialsUpdate={async () => undefined} onBack={() => undefined} />);
    expect(screen.getByText(/NEW-GRN/)).toBeInTheDocument();
    expect(screen.queryByText(/OLD-FIRST/)).not.toBeInTheDocument();
  });

  it("clears part of a customer's credit and keeps the amount left", async () => {
    const user = userEvent.setup();
    const saved: Array<{ customers: Array<{ id: string; creditBalance?: number }> }> = [];
    render(<AdminPanel tenant={tenant({ customers: [{ id: "alex", name: "Alex", email: "", phone: "", totalSpent: 0, visits: 0, notes: "", creditBalance: -50, creditAllowed: true }] }) as never} currentStaffId="owner" onTenantChange={(next) => saved.push(next as never)} onCredentialsUpdate={async () => undefined} onBack={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "Customers" }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    await user.type(screen.getByLabelText("Clear amount for Alex"), "20");
    expect(screen.getByText("Left R30.00 · Negative")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Apply" }));

    expect(saved.at(-1)?.customers.find((customer) => customer.id === "alex")?.creditBalance).toBe(-30);
  });

  it("shows the saved audit entry to an owner", async () => {
    const user = userEvent.setup();
    render(<AdminPanel tenant={tenant() as never} currentStaffId="owner" onTenantChange={() => undefined} onCredentialsUpdate={async () => undefined} onBack={() => undefined} />);
    await user.click(screen.getByRole("button", { name: "System" }));
    expect(screen.getByText("Ada closed 2026-11-29. Variance ZAR -10.00.")).toBeInTheDocument();
  });
});
