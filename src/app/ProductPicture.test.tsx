import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdminPanel, POSView } from "./App";

vi.mock("../lib/productImage", () => ({
  prepareProductImage: vi.fn(async () => ({
    image: "data:image/png;base64,cut",
    original: "data:image/png;base64,orig",
    cut: true,
    note: "Background removed.",
  })),
}));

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

const tenant = {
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
    categories: [{ name: "Cocktails", enabled: true }],
    printers: [],
    scanners: [],
    stockMovements: [],
    posState: { tabs: [{ id: "t1", name: "Bar", orders: [], opened: "2026-11-29T08:00:00.000Z" }], activeTabId: "t1" },
    receiptTemplate: { headerLine1: "", headerLine2: "", footerLine: "", showLogo: false, showAddress: false, showPhone: false, showVatNumber: false, showTabName: true, showPaymentMethod: true },
  },
  menu: [{ id: "c1", name: "Negroni", category: "Cocktails", price: 145, description: "Gin", stock: -1, image: "data:image/png;base64,drink" }],
  sales: [],
  customers: [],
  staff: [{ id: "owner", name: "Ada", role: "owner", permissions }],
  createdAt: new Date("2026-11-29T08:00:00.000Z"),
};

describe("product pictures", () => {
  it("shows a cut-out on the till and leaves it off the open tab", async () => {
    const user = userEvent.setup();
    const saved: Array<{ config: { posState?: { tabs: Array<{ orders: Array<{ menuItem: { image?: string | null } }> }> } } }> = [];
    render(<POSView tenant={tenant as never} staffId="owner" onTenantChange={(next) => saved.push(next as never)} onSalePersisted={() => undefined} onAdmin={() => undefined} onClient={() => undefined} onLogout={() => undefined} />);

    expect(document.querySelector('img[src="data:image/png;base64,drink"]')).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add Negroni" }));

    const order = saved.flatMap((entry) => entry.config.posState?.tabs ?? []).flatMap((tab) => tab.orders).at(-1);
    expect(order?.menuItem.image).toBeNull();
  });

  it("imports a picture, removes the background, and can keep it", async () => {
    const user = userEvent.setup();
    render(<AdminPanel tenant={tenant as never} currentStaffId="owner" onTenantChange={() => undefined} onCredentialsUpdate={async () => undefined} onBack={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "Add Product" }));
    await user.upload(screen.getByLabelText("Product picture"), new File(["pic"], "beer.png", { type: "image/png" }));

    expect(await screen.findByText("Background removed.")).toBeInTheDocument();
    expect(document.querySelector('img[src="data:image/png;base64,cut"]')).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Keep background" }));
    expect(document.querySelector('img[src="data:image/png;base64,orig"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove background" })).toBeInTheDocument();
  });
});
