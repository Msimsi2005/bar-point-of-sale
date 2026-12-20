import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { POSView } from "./App";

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

function tenant(posState?: { tabs: Array<{ id: string; name: string; orders: []; opened: string }>; activeTabId: string | null }) {
  return {
    id: "tenant-1",
    email: "venue@example.com",
    password: "",
    plan: "starter",
    businessInfo: { name: "Misty", logo: null, address: "", phone: "", email: "venue@example.com", website: "", regNumber: "", vatNumber: "" },
    config: {
      defaultCurrencyCode: "ZAR",
      allowZeroSales: false,
      allowCredits: false,
      vatEnabled: true,
      vatRate: 15,
      currencies: [{ code: "ZAR", symbol: "R", name: "South African Rand", rate: 1, enabled: true }],
      paymentMethods: [{ id: "cash", name: "Cash", icon: "cash", enabled: true }],
      categories: [{ name: "Beer", enabled: true }],
      printers: [],
      scanners: [],
      stockMovements: [],
      posState,
      receiptTemplate: { headerLine1: "", headerLine2: "", footerLine: "", showLogo: false, showAddress: false, showPhone: false, showVatNumber: false, showTabName: true, showPaymentMethod: true },
    },
    menu: [{ id: "beer", name: "Beer", category: "Beer", price: 30, description: "Bottle", stock: 10 }],
    sales: [],
    customers: [],
    staff: [{ id: "owner", name: "Ada", role: "owner", permissions }],
    createdAt: new Date("2026-11-29T08:00:00.000Z"),
  };
}

function renderTill(posState?: Parameters<typeof tenant>[0]) {
  return render(<POSView tenant={tenant(posState) as never} staffId="owner" onTenantChange={() => undefined} onSalePersisted={() => undefined} onAdmin={() => undefined} onClient={() => undefined} onLogout={() => undefined} />);
}

describe("walk-in default tab", () => {
  it("opens on Walk-in and stays there until another tab is selected", async () => {
    const user = userEvent.setup();
    renderTill({ tabs: [], activeTabId: null });

    expect(screen.getByRole("heading", { name: "Walk-in" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add Beer" }));
    expect(screen.getByLabelText("Quantity 1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "+ New Tab" }));
    await user.click(screen.getByRole("button", { name: "Table" }));
    await user.type(screen.getByLabelText("Table *"), "12");
    await user.click(screen.getByRole("button", { name: "Open Tab" }));

    expect(screen.getByRole("heading", { name: "12" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Walk-in/ }));
    expect(screen.getByRole("heading", { name: "Walk-in" })).toBeInTheDocument();
    expect(screen.getByLabelText("Quantity 1")).toBeInTheDocument();
  });

  it("keeps a saved tab instead of replacing it with Walk-in", () => {
    renderTill({ tabs: [{ id: "t1", name: "Bar", orders: [], opened: "2026-11-29T08:00:00.000Z" }], activeTabId: "t1" });
    expect(screen.getByRole("heading", { name: "Bar" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Walk-in" })).not.toBeInTheDocument();
  });
});
