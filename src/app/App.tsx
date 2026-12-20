import { useState, useEffect, useRef, useCallback } from "react";
import {
  apiLogin, apiSaveTenant, apiAddSale, apiUpdateTenantCredentials,
  apiAdminLogin, apiAdminListTenants, apiAdminCreateTenant,
  apiAdminUpdateTenant, apiAdminDeleteTenant, apiGetTenant,
  apiStartStaffSession, apiLogout,
} from "../lib/api";
import { API_BASE } from "../lib/supabase";
import { businessDateKey, businessMonthKey, creditAfterClear, customerCreditDelta, fromBase, splitVat, toBase } from "../lib/money";
import { summarizeCashUp, submitCashUp, type CashUpRecord } from "../lib/cashup";
import { normalizeAuditLog, type AuditEntry } from "../lib/audit";
import { chargeKeyChanged, createClickLock, publicError, reuseSaleId } from "../lib/feedback";
import { TillPhoto, useOnline } from "./Feedback";
import { postReceipt } from "../lib/receiving";
import { cartAddedMessage } from "../lib/cartNotice";
import { prepareProductImage } from "../lib/productImage";
import { toast } from "sonner";
import "sonner/dist/styles.css";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "./components/ui/dialog";
import {
  X, Plus, Minus, CreditCard, Banknote, Users, Clock, ChevronRight,
  Receipt, Trash2, AlertCircle, Settings, ShoppingBag, Monitor,
  Package, Globe, Edit2, Check, Printer, ArrowLeft, Save,
  Smartphone, Building2, Bitcoin, QrCode, Zap, BarChart2,
  TrendingUp, Calendar, ChevronDown, Tag, Star, LogOut,
  User, Shield, Upload, Phone, Mail, MapPin, Percent,
  Info, CheckCircle, Eye, EyeOff, Store,
  UserCheck, Bell, Wallet,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

type AppScreen = "landing" | "superadmin_login" | "superadmin" | "venue_login" | "pos" | "admin" | "client";
type AdminSection =
  | "products" | "categories" | "payment-methods" | "currencies"
  | "vat" | "business" | "staff" | "customers" | "sales" | "system";

type StaffPermissionKey =
  | "adminAccess"
  | "editProducts"
  | "editCategories"
  | "editPayments"
  | "editCurrencies"
  | "editVat"
  | "editBusiness"
  | "manageStaff"
  | "manageCustomers"
  | "viewSales"
  | "manageSystem"
  | "openTabs"
  | "editOrders"
  | "chargeTabs"
  | "useClientDisplay";

interface StaffPermissions {
  adminAccess: boolean;
  editProducts: boolean;
  editCategories: boolean;
  editPayments: boolean;
  editCurrencies: boolean;
  editVat: boolean;
  editBusiness: boolean;
  manageStaff: boolean;
  manageCustomers: boolean;
  viewSales: boolean;
  manageSystem: boolean;
  openTabs: boolean;
  editOrders: boolean;
  chargeTabs: boolean;
  useClientDisplay: boolean;
}

interface StaffMember { id: string; name: string; pin?: string; pinMustChange?: boolean; role: "owner" | "manager" | "bartender"; permissions: StaffPermissions; }
interface Customer { id: string; name: string; email: string; phone: string; totalSpent: number; visits: number; notes: string; creditBalance?: number; creditAllowed?: boolean; }
interface CategoryConfig { name: string; enabled: boolean; }
interface Currency { code: string; symbol: string; name: string; rate: number; enabled: boolean; }
interface PaymentMethod { id: string; name: string; icon: string; enabled: boolean; custom?: boolean; }
interface HardwareDevice {
  id: string;
  name: string;
  connection: "usb" | "network" | "bluetooth";
  target: string;
  enabled: boolean;
}

interface ReceiptTemplate {
  headerLine1: string;
  headerLine2: string;
  footerLine: string;
  showLogo: boolean;
  showAddress: boolean;
  showPhone: boolean;
  showVatNumber: boolean;
  showTabName: boolean;
  showPaymentMethod: boolean;
}

interface PersistedPosTab {
  id: string;
  name: string;
  orders: OrderItem[];
  opened: string;
  customerId?: string;
  prepaid?: number;
}

interface PersistedPosState {
  tabs: PersistedPosTab[];
  activeTabId: string | null;
}

interface TenantConfig {
  defaultCurrencyCode: string;
  currencies: Currency[];
  paymentMethods: PaymentMethod[];
  categories: CategoryConfig[];
  receiptTemplate: ReceiptTemplate;
  allowZeroSales: boolean;
  allowCredits: boolean;
  vatEnabled: boolean;
  vatRate: number;
  vatPricesIncludeVat?: boolean;
  printers: HardwareDevice[];
  scanners: HardwareDevice[];
  defaultPrinterId?: string;
  defaultScannerId?: string;
  posState?: PersistedPosState;
  stockMovements?: StockMovementRecord[];
  cashUps?: CashUpRecord[];
  auditLog?: AuditEntry[];
}

interface BusinessInfo {
  name: string; logo: string | null; address: string; phone: string;
  email: string; website: string; regNumber: string; vatNumber: string;
}

interface MenuItem {
  id: string; name: string; category: string; price: number;
  description: string; stock: number; cost?: number; popular?: boolean;
  currencyCode?: string;
  basePrice?: number;
  image?: string | null;
}

interface OrderItem { menuItem: MenuItem; qty: number; }

interface Tab {
  id: string; name: string; orders: OrderItem[]; opened: Date;
  customerId?: string; prepaid?: number;
}

interface SaleRecord {
  id: string; tabName: string; items: OrderItem[];
  subtotal: number; tax: number; total: number; totalConverted: number;
  paymentMethod: string; currencyCode: string; currencySymbol: string;
  timestamp: Date; staffId: string; customerId?: string;
  prepaid?: number; change?: number; cashTendered?: number;
  accountAction?: "purchase" | "on-account" | "settlement" | "deposit";
  accountAmount?: number;
  voided?: boolean;
  rateSnapshot?: number;
  soldPastZero?: boolean;
}

interface StockMovementLine {
  itemId: string;
  itemName: string;
  previousStock: number;
  received: number;
  damaged: number;
  net: number;
  nextStock: number;
  newPrice?: number;
  currencyCode?: string;
  batchNo?: string;
  expiryDate?: string;
  unitCost?: number;
  lineCost?: number;
  sellingPrice?: number;
  purchaseUnit?: "unit";
}

interface StockMovementRecord {
  id: string;
  timestamp: string;
  staffId: string;
  staffName: string;
  lines: StockMovementLine[];
  totals: {
    received: number;
    damaged: number;
    net: number;
    cost?: number;
  };
  supplier?: string;
  reference?: string;
  location?: string;
  status?: "posted";
}

interface Tenant {
  id: string; email: string; password: string;
  tenantToken?: string;
  plan: "starter" | "pro" | "enterprise";
  businessInfo: BusinessInfo; config: TenantConfig;
  menu: MenuItem[]; sales: SaleRecord[];
  customers: Customer[]; staff: StaffMember[];
  createdAt: Date;
  updatedAt?: string;
}

interface Session { tenantId: string; staffId: string; }
interface TenantSummary {
  email: string;
  name: string;
  logo?: string | null;
  paused?: boolean;
  createdAt: string;
  receiptTemplate?: Partial<ReceiptTemplate>;
}

// ─────────────────────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────

const PAYMENT_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  cash: Banknote, card: CreditCard, qr: QrCode, bank: Building2,
  mobile: Smartphone, bitcoin: Bitcoin, zap: Zap,
};

const CHANGELOG = [
  { version: "2.4.0", date: "15 Jun 2026", notes: ["Multi-currency checkout", "Pre-pay / deposit tabs", "Customer accounts", "Customer walk in", "Super admin can see monthly payment due dates", "VAT toggle per business"] },
  { version: "2.3.1", date: "2 Jun 2026", notes: ["Receipt printing improvements", "Stock limit enforcement", "Category management"] },
  { version: "2.2.0", date: "18 May 2026", notes: ["Client display view", "Sales analytics dashboard", "Custom payment methods"] },
  { version: "2.1.0", date: "1 May 2026", notes: ["Platform launch", "Staff PIN login", "Business branding"] },
];

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function fmtTime(d: Date) { return d.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: true }); }
function fmtDate(d: Date) { return d.toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" }); }
function dateKey(d: Date) { return businessDateKey(d); }
function shiftKey(key: string, days: number) {
  const [year, month, day] = key.split("-").map(Number);
  const utc = new Date(Date.UTC(year, (month || 1) - 1, (day || 1) + days));
  return utc.toISOString().slice(0, 10);
}
function calcSubtotal(orders: OrderItem[], currencies?: Currency[]) {
  return orders.reduce((sum, order) => sum + toBase(order.menuItem.price, order.menuItem.currencyCode, currencies) * order.qty, 0);
}
function elapsed(d: Date) {
  const m = Math.floor((Date.now() - d.getTime()) / 60000);
  if (m < 1) return "now"; if (m < 60) return `${m}m`; return `${Math.floor(m / 60)}h ${m % 60}m`;
}
function fmt(amount: number, cur: Currency) { return `${cur.symbol}${(amount * cur.rate).toFixed(2)}`; }
function roundMoney(v: number) { return Math.round(v * 100) / 100; }
function customerCreditState(balance: number) {
  if (balance > 0) return { label: "Positive", style: "text-green-400" };
  if (balance < 0) return { label: "Negative", style: "text-red-400" };
  return { label: "Clear", style: "text-muted-foreground" };
}
function defaultCurrency(config: Pick<TenantConfig, "currencies" | "defaultCurrencyCode">): Currency {
  const fallback: Currency = { code: "ZAR", symbol: "R", name: "South African Rand", rate: 1, enabled: true };
  const currencies = Array.isArray(config.currencies) ? config.currencies : [];
  const byCode = currencies.find((c) => c.code === config.defaultCurrencyCode);
  if (byCode) return byCode;
  const enabled = currencies.find((c) => c.enabled);
  return enabled ?? currencies[0] ?? fallback;
}
function uid() { return crypto.randomUUID(); }
function calcTax(sub: number, cfg: TenantConfig) { return splitVat(sub, cfg).tax; }
function defaultReceiptTemplate(): ReceiptTemplate {
  return {
    headerLine1: "",
    headerLine2: "",
    footerLine: "Thank you for visiting {{businessName}}!",
    showLogo: true,
    showAddress: true,
    showPhone: true,
    showVatNumber: true,
    showTabName: true,
    showPaymentMethod: true,
  };
}

function fillReceiptPlaceholders(templateText: string, sale: SaleRecord, businessInfo: BusinessInfo) {
  return templateText
    .replace(/{{\s*businessName\s*}}/gi, businessInfo.name || "MISTYPOS")
    .replace(/{{\s*tabName\s*}}/gi, sale.tabName || "Walk-in")
    .replace(/{{\s*paymentMethod\s*}}/gi, sale.paymentMethod || "Unknown");
}

function AppBrandMark({ size = "sm", className = "" }: { size?: "sm" | "md"; className?: string }) {
  const sizes = {
    sm: { box: "w-8 h-8 rounded-lg", text: "text-sm" },
    md: { box: "w-9 h-9 rounded-lg", text: "text-lg" },
  } as const;

  const cfg = sizes[size];

  return (
    <div className={`${cfg.box} bg-primary flex items-center justify-center ${className}`.trim()}>
      <span className={`text-primary-foreground font-black ${cfg.text}`} style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>M</span>
    </div>
  );
}

function TenantBrandMark({ businessInfo, size = "md", className = "" }: { businessInfo: BusinessInfo; size?: "sm" | "md" | "lg"; className?: string }) {
  const sizes = {
    sm: { box: "w-7 h-7 rounded-md", text: "text-xs" },
    md: { box: "w-12 h-12 rounded-xl", text: "text-xl" },
    lg: { box: "w-14 h-14 rounded-xl", text: "text-xl" },
  } as const;

  const cfg = sizes[size];
  const initials = businessInfo.name.slice(0, 2).toUpperCase() || "M";

  if (businessInfo.logo) {
    return (
      <div className={`${cfg.box} overflow-hidden border border-border bg-white/5 flex items-center justify-center ${className}`.trim()}>
        <img src={businessInfo.logo} alt={`${businessInfo.name || "Company"} logo`} className="w-full h-full object-contain" />
      </div>
    );
  }

  return (
    <div className={`${cfg.box} bg-primary/20 border border-primary/30 flex items-center justify-center ${className}`.trim()}>
      <span className={`text-primary font-black ${cfg.text}`} style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{initials}</span>
    </div>
  );
}

function asBool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.toLowerCase().trim();
    if (lower === "true") return true;
    if (lower === "false") return false;
  }
  if (typeof value === "number") return value === 1;
  return fallback;
}

export function makeTenantSavePatch(snapshot: Tenant) {
  const patch: {
    businessInfo: BusinessInfo;
    config: TenantConfig;
    menu: MenuItem[];
    staff: StaffMember[];
    customers: Customer[];
    updatedAt?: string;
  } = {
    businessInfo: snapshot.businessInfo,
    config: snapshot.config,
    menu: snapshot.menu,
    staff: snapshot.staff,
    customers: snapshot.customers,
  };
  if (snapshot.updatedAt) patch.updatedAt = snapshot.updatedAt;
  return patch;
}

function defaultPermissionsForRole(role: StaffMember["role"]): StaffPermissions {
  if (role === "owner") {
    return {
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
  }

  if (role === "manager") {
    return {
      adminAccess: false,
      editProducts: true,
      editCategories: true,
      editPayments: false,
      editCurrencies: false,
      editVat: false,
      editBusiness: false,
      manageStaff: false,
      manageCustomers: true,
      viewSales: true,
      manageSystem: false,
      openTabs: true,
      editOrders: true,
      chargeTabs: true,
      useClientDisplay: true,
    };
  }

  return {
    adminAccess: false,
    editProducts: false,
    editCategories: false,
    editPayments: false,
    editCurrencies: false,
    editVat: false,
    editBusiness: false,
    manageStaff: false,
    manageCustomers: false,
    viewSales: false,
    manageSystem: false,
    openTabs: true,
    editOrders: true,
    chargeTabs: true,
    useClientDisplay: true,
  };
}

function normalizePermissions(raw: unknown, role: StaffMember["role"]): StaffPermissions {
  const defaults = defaultPermissionsForRole(role);
  if (!raw || typeof raw !== "object") return defaults;
  const permissions = raw as Partial<StaffPermissions>;

  return {
    adminAccess: asBool(permissions.adminAccess, defaults.adminAccess),
    editProducts: asBool(permissions.editProducts, defaults.editProducts),
    editCategories: asBool(permissions.editCategories, defaults.editCategories),
    editPayments: asBool(permissions.editPayments, defaults.editPayments),
    editCurrencies: asBool(permissions.editCurrencies, defaults.editCurrencies),
    editVat: asBool(permissions.editVat, defaults.editVat),
    editBusiness: asBool(permissions.editBusiness, defaults.editBusiness),
    manageStaff: asBool(permissions.manageStaff, defaults.manageStaff),
    manageCustomers: asBool(permissions.manageCustomers, defaults.manageCustomers),
    viewSales: asBool(permissions.viewSales, defaults.viewSales),
    manageSystem: asBool(permissions.manageSystem, defaults.manageSystem),
    openTabs: asBool(permissions.openTabs, defaults.openTabs),
    editOrders: asBool(permissions.editOrders, defaults.editOrders),
    chargeTabs: asBool(permissions.chargeTabs, defaults.chargeTabs),
    useClientDisplay: asBool(permissions.useClientDisplay, defaults.useClientDisplay),
  };
}

function serializeTabs(tabs: Tab[]): PersistedPosTab[] {
  return tabs.map((tab) => ({
    id: tab.id,
    name: tab.name,
    orders: tab.orders,
    opened: tab.opened.toISOString(),
    customerId: tab.customerId,
    prepaid: tab.prepaid,
  }));
}

function hydrateTabs(rawTabs: unknown): Tab[] {
  if (!Array.isArray(rawTabs)) return [];

  return rawTabs
    .map((raw) => {
      const tab = raw as Partial<PersistedPosTab>;
      if (!tab.id || !tab.name || !Array.isArray(tab.orders)) return null;
      const openedDate = tab.opened ? new Date(tab.opened) : new Date();
      const opened = Number.isNaN(openedDate.getTime()) ? new Date() : openedDate;

      return {
        id: tab.id,
        name: tab.name,
        orders: tab.orders,
        opened,
        customerId: tab.customerId,
        prepaid: typeof tab.prepaid === "number" ? tab.prepaid : undefined,
      } as Tab;
    })
    .filter((tab): tab is Tab => tab !== null);
}

// Convert API row → Tenant
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToTenant(row: any): Tenant {
  const rawConfig = row.config ?? {};
  const rawReceiptTemplate = rawConfig.receiptTemplate && typeof rawConfig.receiptTemplate === "object"
    ? rawConfig.receiptTemplate
    : {};
  const mergedConfig = makeConfig({
    ...rawConfig,
    receiptTemplate: { ...defaultReceiptTemplate(), ...rawReceiptTemplate },
    currencies: Array.isArray(rawConfig.currencies) ? rawConfig.currencies : makeConfig().currencies,
    paymentMethods: Array.isArray(rawConfig.paymentMethods) ? rawConfig.paymentMethods : makeConfig().paymentMethods,
    categories: Array.isArray(rawConfig.categories) ? rawConfig.categories : makeConfig().categories,
    printers: Array.isArray(rawConfig.printers) ? rawConfig.printers : makeConfig().printers,
    scanners: Array.isArray(rawConfig.scanners) ? rawConfig.scanners : makeConfig().scanners,
    stockMovements: Array.isArray(rawConfig.stockMovements) ? rawConfig.stockMovements : makeConfig().stockMovements,
  });

  const defaultCurrencies = makeConfig().currencies;
  const normalizedCurrencies = mergedConfig.currencies.map((c) => {
    const parsedRate = Number(c.rate);
    return {
      ...c,
      rate: Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 1,
      enabled: asBool(c.enabled, true),
    };
  });
  const missingCurrencies = defaultCurrencies.filter(
    (base) => !normalizedCurrencies.some((c) => c.code === base.code),
  );

  const normalizedConfig: TenantConfig = {
    ...mergedConfig,
    receiptTemplate: {
      headerLine1: String(mergedConfig.receiptTemplate?.headerLine1 ?? ""),
      headerLine2: String(mergedConfig.receiptTemplate?.headerLine2 ?? ""),
      footerLine: String(mergedConfig.receiptTemplate?.footerLine ?? defaultReceiptTemplate().footerLine),
      showLogo: asBool(mergedConfig.receiptTemplate?.showLogo, true),
      showAddress: asBool(mergedConfig.receiptTemplate?.showAddress, true),
      showPhone: asBool(mergedConfig.receiptTemplate?.showPhone, true),
      showVatNumber: asBool(mergedConfig.receiptTemplate?.showVatNumber, true),
      showTabName: asBool(mergedConfig.receiptTemplate?.showTabName, true),
      showPaymentMethod: asBool(mergedConfig.receiptTemplate?.showPaymentMethod, true),
    },
    allowZeroSales: asBool(mergedConfig.allowZeroSales, false),
    allowCredits: asBool(mergedConfig.allowCredits, true),
    vatPricesIncludeVat: asBool(mergedConfig.vatPricesIncludeVat, false),
    currencies: [...normalizedCurrencies, ...missingCurrencies],
    paymentMethods: mergedConfig.paymentMethods.map((m) => ({
      ...m,
      enabled: asBool(m.enabled, true),
      custom: asBool(m.custom, false),
    })),
    categories: mergedConfig.categories.map((cat) => ({
      ...cat,
      enabled: asBool(cat.enabled, true),
    })),
    printers: (mergedConfig.printers ?? []).map((d) => ({
      id: String(d.id ?? uid()),
      name: String(d.name ?? "Printer"),
      connection: (d.connection === "network" || d.connection === "bluetooth" ? d.connection : "usb") as HardwareDevice["connection"],
      target: String(d.target ?? ""),
      enabled: asBool(d.enabled, true),
    })),
    scanners: (mergedConfig.scanners ?? []).map((d) => ({
      id: String(d.id ?? uid()),
      name: String(d.name ?? "Scanner"),
      connection: (d.connection === "network" || d.connection === "bluetooth" ? d.connection : "usb") as HardwareDevice["connection"],
      target: String(d.target ?? ""),
      enabled: asBool(d.enabled, true),
    })),
    defaultPrinterId: mergedConfig.defaultPrinterId,
    defaultScannerId: mergedConfig.defaultScannerId,
    stockMovements: (mergedConfig.stockMovements ?? [])
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const rawEntry = entry as Partial<StockMovementRecord>;
        const lines = Array.isArray(rawEntry.lines)
          ? rawEntry.lines
            .map((line) => {
              if (!line || typeof line !== "object") return null;
              const rawLine = line as Partial<StockMovementLine>;
              if (!rawLine.itemId || !rawLine.itemName) return null;
              return {
                itemId: String(rawLine.itemId),
                itemName: String(rawLine.itemName),
                previousStock: Number(rawLine.previousStock ?? 0),
                received: Number(rawLine.received ?? 0),
                damaged: Number(rawLine.damaged ?? 0),
                net: Number(rawLine.net ?? 0),
                nextStock: Number(rawLine.nextStock ?? 0),
                newPrice: rawLine.newPrice !== undefined ? Number(rawLine.newPrice) : undefined,
                currencyCode: rawLine.currencyCode !== undefined ? String(rawLine.currencyCode) : undefined,
                batchNo: rawLine.batchNo !== undefined ? String(rawLine.batchNo) : undefined,
                expiryDate: rawLine.expiryDate !== undefined ? String(rawLine.expiryDate) : undefined,
                unitCost: rawLine.unitCost !== undefined ? Number(rawLine.unitCost) : undefined,
                lineCost: rawLine.lineCost !== undefined ? Number(rawLine.lineCost) : undefined,
                sellingPrice: rawLine.sellingPrice !== undefined ? Number(rawLine.sellingPrice) : undefined,
                purchaseUnit: "unit",
              } as StockMovementLine;
            })
            .filter((line): line is StockMovementLine => line !== null)
          : [];

        return {
          id: String(rawEntry.id ?? uid()),
          timestamp: String(rawEntry.timestamp ?? new Date().toISOString()),
          staffId: String(rawEntry.staffId ?? "unknown"),
          staffName: String(rawEntry.staffName ?? "Unknown"),
          lines,
          totals: {
            received: Number(rawEntry.totals?.received ?? 0),
            damaged: Number(rawEntry.totals?.damaged ?? 0),
            net: Number(rawEntry.totals?.net ?? 0),
            cost: rawEntry.totals?.cost !== undefined ? Number(rawEntry.totals.cost) : undefined,
          },
          supplier: rawEntry.supplier !== undefined ? String(rawEntry.supplier) : undefined,
          reference: rawEntry.reference !== undefined ? String(rawEntry.reference) : undefined,
          location: rawEntry.location !== undefined ? String(rawEntry.location) : "Bar",
          status: "posted",
        } as StockMovementRecord;
      })
      .filter((entry): entry is StockMovementRecord => entry !== null),
    cashUps: Array.isArray(rawConfig.cashUps) ? rawConfig.cashUps as CashUpRecord[] : [],
    auditLog: normalizeAuditLog(rawConfig.auditLog),
  };

  return {
    id: row.id,
    email: row.email,
    password: "",
    tenantToken: row.tenantToken,
    plan: row.plan ?? "starter",
    businessInfo: row.businessInfo ?? row.business_info ?? { name: "", logo: null, address: "", phone: "", email: row.email, website: "", regNumber: "", vatNumber: "" },
    config: normalizedConfig,
    menu: (row.menu ?? []).map((m: any) => ({ ...m })),
    sales: (row.sales ?? []).map((s: any) => ({ ...s, timestamp: new Date(s.timestamp ?? s.savedAt ?? Date.now()) })),
    customers: (row.customers ?? []).map((c: any) => ({
      id: c.id,
      name: c.name,
      email: c.email ?? "",
      phone: c.phone ?? "",
      totalSpent: c.total_spent ?? c.totalSpent ?? 0,
      visits: c.visits ?? 0,
      notes: c.notes ?? "",
      creditBalance: c.credit_balance ?? c.creditBalance ?? 0,
      creditAllowed: c.credit_allowed ?? c.creditAllowed ?? true,
    })),
    staff: (row.staff ?? []).map((s: any) => {
      const role = (s.role === "owner" || s.role === "manager" || s.role === "bartender") ? s.role : "bartender";
      return {
        id: s.id,
        name: s.name,
        pin: typeof s.pin === "string" ? s.pin : undefined,
        pinMustChange: Boolean(s.pinMustChange),
        role,
        permissions: normalizePermissions(s.permissions, role),
      };
    }),
    createdAt: new Date(row.createdAt ?? row.created_at ?? Date.now()),
    updatedAt: row.updatedAt ?? row.updated_at ?? undefined,
  };
}


// ─────────────────────────────────────────────────────────────────────────────
// SEED DATA
// ─────────────────────────────────────────────────────────────────────────────

function makeConfig(overrides: Partial<TenantConfig> = {}): TenantConfig {
  return {
    defaultCurrencyCode: "ZAR", allowZeroSales: false, allowCredits: true, vatEnabled: true, vatRate: 15, vatPricesIncludeVat: false,
    currencies: [
      { code: "ZAR", symbol: "R", name: "South African Rand", rate: 1, enabled: true },
      { code: "USD", symbol: "$", name: "US Dollar", rate: 0.054, enabled: true },
      { code: "EUR", symbol: "€", name: "Euro", rate: 0.050, enabled: false },
      { code: "GBP", symbol: "£", name: "British Pound", rate: 0.043, enabled: false },
      { code: "ZIG", symbol: "ZiG", name: "Zimbabwe Gold", rate: 1, enabled: false },
      { code: "NAD", symbol: "N$", name: "Namibian Dollar", rate: 1.0, enabled: false },
      { code: "BWP", symbol: "P", name: "Botswana Pula", rate: 0.073, enabled: false },
      { code: "ZMW", symbol: "K", name: "Zambian Kwacha", rate: 1.42, enabled: false },
    ],
    paymentMethods: [
      { id: "cash", name: "Cash", icon: "cash", enabled: true },
      { id: "card", name: "Card", icon: "card", enabled: true },
      { id: "snapscan", name: "SnapScan", icon: "qr", enabled: true },
      { id: "zapper", name: "Zapper", icon: "qr", enabled: false },
      { id: "eft", name: "EFT", icon: "bank", enabled: false },
      { id: "applepay", name: "Apple Pay", icon: "mobile", enabled: false },
    ],
    categories: [
      { name: "Cocktails", enabled: true }, { name: "Beer", enabled: true },
      { name: "Spirits", enabled: true }, { name: "Wine", enabled: true },
      { name: "N/A", enabled: true }, { name: "Food", enabled: true },
    ],
    receiptTemplate: defaultReceiptTemplate(),
    printers: [],
    scanners: [],
    defaultPrinterId: undefined,
    defaultScannerId: undefined,
    stockMovements: [],
    ...overrides,
  };
}

const NOIR_MENU: MenuItem[] = [
  { id: "c1", name: "Negroni", category: "Cocktails", price: 145, description: "Gin · Campari · Sweet Vermouth", stock: -1, popular: true },
  { id: "c2", name: "Old Fashioned", category: "Cocktails", price: 155, description: "Bourbon · Angostura · Orange", stock: -1, popular: true },
  { id: "c3", name: "Aperol Spritz", category: "Cocktails", price: 130, description: "Aperol · Prosecco · Soda", stock: -1 },
  { id: "c4", name: "Espresso Martini", category: "Cocktails", price: 165, description: "Vodka · Kahlúa · Espresso", stock: -1, popular: true },
  { id: "c5", name: "Paper Plane", category: "Cocktails", price: 155, description: "Bourbon · Aperol · Amaro · Lemon", stock: -1 },
  { id: "b1", name: "Modelo Especial", category: "Beer", price: 65, description: "Mexican Lager · 4.4%", stock: 24 },
  { id: "b2", name: "Guinness Draught", category: "Beer", price: 75, description: "Irish Stout · 4.2%", stock: -1, popular: true },
  { id: "b3", name: "Lagunitas IPA", category: "Beer", price: 80, description: "West Coast IPA · 6.2%", stock: 12 },
  { id: "b4", name: "Stella Artois", category: "Beer", price: 65, description: "Belgian Lager · 5.0%", stock: -1 },
  { id: "b5", name: "Pacifico", category: "Beer", price: 60, description: "Mexican Lager · 4.5%", stock: 0 },
  { id: "s1", name: "Don Julio Blanco", category: "Spirits", price: 120, description: "Tequila · 25ml", stock: -1 },
  { id: "s2", name: "Macallan 12", category: "Spirits", price: 195, description: "Single Malt Scotch · 25ml", stock: -1, popular: true },
  { id: "s3", name: "Hendrick's Gin", category: "Spirits", price: 110, description: "Scottish Gin · 25ml", stock: -1 },
  { id: "s4", name: "Woodford Reserve", category: "Spirits", price: 120, description: "Kentucky Bourbon · 25ml", stock: -1 },
  { id: "w1", name: "Whispering Angel", category: "Wine", price: 145, description: "Provence Rosé · Glass", stock: 8 },
  { id: "w2", name: "Meiomi Pinot Noir", category: "Wine", price: 130, description: "California Red · Glass", stock: 0 },
  { id: "w3", name: "Sauvignon Blanc", category: "Wine", price: 110, description: "New Zealand White · Glass", stock: 14 },
  { id: "n1", name: "San Pellegrino", category: "N/A", price: 45, description: "Sparkling Water · 500ml", stock: -1 },
  { id: "n2", name: "House Lemonade", category: "N/A", price: 50, description: "Fresh-Squeezed · Mint", stock: -1 },
  { id: "f1", name: "Cheese Board", category: "Food", price: 185, description: "3 cheeses · crackers · grapes", stock: 5 },
  { id: "f2", name: "Marinated Olives", category: "Food", price: 75, description: "Citrus · herbs · olive oil", stock: -1 },
];

const ROASTERY_MENU: MenuItem[] = [
  { id: "r1", name: "Flat White", category: "Coffee", price: 52, description: "Double ristretto · steamed milk", stock: -1, popular: true },
  { id: "r2", name: "Cappuccino", category: "Coffee", price: 48, description: "Espresso · foam · cinnamon", stock: -1 },
  { id: "r3", name: "Cold Brew", category: "Coffee", price: 65, description: "12-hour steep · over ice", stock: -1 },
  { id: "r4", name: "Matcha Latte", category: "Tea", price: 58, description: "Ceremonial grade · oat milk", stock: 10 },
  { id: "r5", name: "Chai Latte", category: "Tea", price: 52, description: "House spice blend · steamed milk", stock: -1 },
  { id: "r6", name: "Croissant", category: "Food", price: 45, description: "Butter · almond", stock: 8 },
  { id: "r7", name: "Banana Bread", category: "Food", price: 38, description: "Homemade · chocolate chips", stock: 4 },
  { id: "r8", name: "Sparkling Water", category: "Drinks", price: 35, description: "500ml", stock: -1 },
];

const TAPROOM_MENU: MenuItem[] = [
  { id: "t1", name: "Saggy Stone Pale Ale", category: "Craft Beer", price: 85, description: "American Pale · 5.0% ABV", stock: 48, popular: true },
  { id: "t2", name: "Jack Black Lager", category: "Craft Beer", price: 75, description: "German Lager · 4.5% ABV", stock: 36 },
  { id: "t3", name: "Darling Brew IPA", category: "Craft Beer", price: 90, description: "IPA · 6.5% ABV", stock: 24 },
  { id: "t4", name: "CBC Amber Weiss", category: "Craft Beer", price: 80, description: "Wheat Beer · 4.8% ABV", stock: 0 },
  { id: "t5", name: "Nachos", category: "Snacks", price: 95, description: "Cheese · jalapeños · guac", stock: -1 },
  { id: "t6", name: "Beer Battered Wings", category: "Snacks", price: 115, description: "6 wings · peri sauce", stock: -1, popular: true },
];

// ─────────────────────────────────────────────────────────────────────────────
// LANDING (no public sign-in — admin-only onboarding)
// ─────────────────────────────────────────────────────────────────────────────

function LandingPage({ onVenueLogin, onSuperAdmin }: { onVenueLogin: () => void; onSuperAdmin: () => void }) {
  const features = [
    { icon: Store, title: "Multi-Venue Ready", desc: "Each business gets isolated POS, sales data, and users." },
    { icon: Users, title: "User PIN Login", desc: "Role-based access for owners, managers, and bartenders." },
    { icon: Globe, title: "Multi-Currency", desc: "Accept ZAR, USD, EUR and more. Exchange rates you control." },
    { icon: BarChart2, title: "Sales Analytics", desc: "Daily reports, top items, payment breakdowns by date." },
    { icon: UserCheck, title: "Customer Accounts", desc: "Track visits, total spend, and notes for regulars." },
    { icon: Printer, title: "Receipt Printing", desc: "Print receipts with your logo and business details." },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col" style={{ fontFamily: "'Barlow', sans-serif" }}>
      {/* Nav */}
      <nav className="flex items-center justify-between gap-3 px-4 sm:px-8 py-4 border-b border-border sticky top-0 bg-background/90 backdrop-blur-sm z-20">
        <div className="flex items-center gap-2.5">
          <AppBrandMark size="sm" />
          <span className="text-lg font-black tracking-tight" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>MISTYPOS</span>
        </div>
        <button onClick={onVenueLogin} className="rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-white/5 px-4 py-2 transition-colors">
          Venue Access
        </button>
      </nav>

      {/* Hero */}
      <section className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-16 sm:py-24 text-center max-w-3xl mx-auto">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs text-primary font-semibold mb-6">
          <Zap size={11} /> Cloud POS Platform
        </div>
        <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-foreground mb-5 leading-tight" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>
          MISTYPOS BUILT FOR<br /><span className="text-primary">BARS & VENUES</span>
        </h1>
        <button onClick={onVenueLogin} className="mb-2 rounded-xl bg-primary px-8 py-3 text-sm font-bold tracking-wide text-primary-foreground hover:opacity-90" style={{ fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: "0.06em" }}>SIGN IN</button>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full max-w-4xl text-left mt-4">
          {features.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="rounded-xl border border-border bg-card/30 p-5">
              <div className="w-9 h-9 rounded-lg bg-primary/15 flex items-center justify-center mb-3"><Icon size={17} className="text-primary" /></div>
              <h3 className="text-sm font-bold text-foreground mb-1">{title}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Footer — superadmin link (subtle) */}
      <footer className="border-t border-border px-4 sm:px-8 py-4 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-muted-foreground/40">© 2026 MISTYPOS. All rights reserved.</p>
        <button
          onClick={onSuperAdmin}
          className="text-[10px] text-muted-foreground/25 hover:text-muted-foreground transition-colors"
          style={{ fontFamily: "'DM Mono', monospace" }}
        >
          ● admin
        </button>
      </footer>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPERADMIN LOGIN
// ─────────────────────────────────────────────────────────────────────────────

function SuperAdminLogin({ onSuccess, onBack }: { onSuccess: (token: string) => void; onBack: () => void }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!email.trim() || !password) { setError("Enter credentials."); return; }
    setLoading(true); setError("");
    try {
      const data = await apiAdminLogin(email.trim(), password);
      onSuccess(data.token);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Invalid credentials");
    } finally { setLoading(false); }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <button onClick={onBack} className="absolute top-6 left-6 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft size={14} /> Back</button>
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-8 justify-center">
          <div className="w-9 h-9 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center"><Shield size={16} className="text-primary" /></div>
          <span className="text-xl font-black tracking-tight" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>SUPERADMIN</span>
        </div>
        <div className="rounded-2xl border border-border bg-card/40 p-7">
          <h2 className="text-lg font-bold mb-1" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Admin Portal</h2>
          <p className="text-sm text-muted-foreground mb-5">Restricted access. Authorised personnel only.</p>
          {error && <div className="flex items-center gap-2 rounded-lg bg-red-900/20 border border-red-900/30 px-3 py-2.5 text-xs text-red-400 mb-4"><AlertCircle size={13} />{error}</div>}
          <div className="mb-3">
            <label className="text-xs text-muted-foreground mb-1 block">Email</label>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} placeholder="admin@yourcompany.com" className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-sm text-foreground focus:outline-none focus:border-primary/50" />
          </div>
          <div className="mb-5">
            <label className="text-xs text-muted-foreground mb-1 block">Password</label>
            <div className="relative">
              <input type={showPw ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} onKeyDown={(e) => e.key === "Enter" && handleLogin()} placeholder="••••••••" className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 pr-10 text-sm text-foreground focus:outline-none focus:border-primary/50" />
              <button onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{showPw ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </div>
          <button onClick={handleLogin} disabled={loading} className="w-full rounded-xl bg-primary text-primary-foreground py-3.5 font-bold text-sm tracking-wide hover:opacity-90 transition-opacity disabled:opacity-60" style={{ fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: "0.06em" }}>
            {loading ? "Authenticating…" : "ACCESS PORTAL"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPERADMIN DASHBOARD
// ─────────────────────────────────────────────────────────────────────────────

function SuperAdminDashboard({ token, onBack }: { token: string; onBack: () => void }) {
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ email: "", password: "", businessName: "" });
  const [formError, setFormError] = useState(""); const [formLoading, setFormLoading] = useState(false); const [formSuccess, setFormSuccess] = useState("");
  const [deletingEmail, setDeletingEmail] = useState<string | null>(null);
  const [pausingEmail, setPausingEmail] = useState<string | null>(null);
  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editPw, setEditPw] = useState(""); const [editLoading, setEditLoading] = useState(false);
  const [receiptDrafts, setReceiptDrafts] = useState<Record<string, ReceiptTemplate>>({});
  const [receiptSavingEmail, setReceiptSavingEmail] = useState<string | null>(null);

  useEffect(() => {
    loadTenants();
  }, []);

  async function loadTenants() {
    setLoading(true);
    try {
      const loaded = await apiAdminListTenants(token);
      setTenants(loaded);
      setReceiptDrafts((prev) => {
        const next = { ...prev };
        loaded.forEach((tenant) => {
          next[tenant.email] = {
            ...defaultReceiptTemplate(),
            ...(tenant.receiptTemplate ?? {}),
          };
        });
        return next;
      });
    }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "Failed to load"); }
    finally { setLoading(false); }
  }

  async function handleCreate() {
    if (!form.email.trim() || !form.password || !form.businessName.trim()) { setFormError("All fields are required."); return; }
    if (form.password.length < 6) { setFormError("Password must be at least 6 characters."); return; }
    setFormLoading(true); setFormError(""); setFormSuccess("");
    try {
      await apiAdminCreateTenant(token, { ...form });
      setFormSuccess(`Business "${form.businessName}" created. Billing is managed manually by superadmin. Default owner PIN: 1234`);
      setForm({ email: "", password: "", businessName: "" });
      loadTenants();
    } catch (e: unknown) { setFormError(e instanceof Error ? e.message : "Failed to register"); }
    finally { setFormLoading(false); }
  }

  async function handleDelete(email: string) {
    if (!window.confirm(`Delete company "${email}"? This is permanent.`)) return;
    setDeletingEmail(email);
    try {
      await apiAdminDeleteTenant(token, email); loadTenants();
    }
    catch (e: unknown) { alert(e instanceof Error ? e.message : "Failed to delete"); }
    finally { setDeletingEmail(null); }
  }

  async function handleEdit(email: string) {
    setEditLoading(true);
    try {
      const patch: { password?: string } = {};
      if (editPw.trim().length >= 6) patch.password = editPw.trim();
      await apiAdminUpdateTenant(token, email, patch);
      setEditingEmail(null); setEditPw(""); loadTenants();
    } catch (e: unknown) { alert(e instanceof Error ? e.message : "Failed to update"); }
    finally { setEditLoading(false); }
  }

  async function handlePauseToggle(email: string, paused: boolean) {
    const action = paused ? "pause" : "resume";
    if (!window.confirm(`${paused ? "Pause" : "Resume"} business \"${email}\"?`)) return;
    setPausingEmail(email);
    try {
      await apiAdminUpdateTenant(token, email, { paused });
      setFormSuccess(`Business ${email} is now ${action}d.`);
      loadTenants();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to update business status");
    } finally {
      setPausingEmail(null);
    }
  }

  function updateReceiptDraft(email: string, patch: Partial<ReceiptTemplate>) {
    setReceiptDrafts((prev) => ({
      ...prev,
      [email]: {
        ...(prev[email] ?? defaultReceiptTemplate()),
        ...patch,
      },
    }));
  }

  async function handleSaveReceiptTemplate(email: string) {
    const draft = receiptDrafts[email] ?? defaultReceiptTemplate();
    setReceiptSavingEmail(email);
    try {
      await apiAdminUpdateTenant(token, email, { receiptTemplate: draft });
      setFormSuccess(`Receipt template updated for ${email}.`);
      await loadTenants();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : "Failed to save receipt template");
    } finally {
      setReceiptSavingEmail(null);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: "'Barlow', sans-serif" }}>
      {/* Header */}
      <header className="flex items-center justify-between gap-3 flex-wrap px-4 sm:px-6 py-4 border-b border-border bg-card/60 backdrop-blur-sm sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center"><Shield size={15} className="text-primary" /></div>
          <div>
            <span className="text-base font-black tracking-wide text-foreground" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>SUPERADMIN PORTAL</span>
            <span className="ml-3 text-xs text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>MISTYPOS</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground hidden sm:block">{tenants.length} businesses managed</span>
          <button onClick={onBack} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">
            <LogOut size={13} /> Sign Out
          </button>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Register new company */}
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6">
          <div className="flex items-center gap-2 mb-5">
            <Plus size={16} className="text-primary" />
            <h2 className="text-lg font-bold text-foreground" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Create New Business</h2>
          </div>
          {formError && <div className="flex items-center gap-2 rounded-lg bg-red-900/20 border border-red-900/30 px-3 py-2.5 text-xs text-red-400 mb-4"><AlertCircle size={13} />{formError}</div>}
          {formSuccess && <div className="flex items-center gap-2 rounded-lg bg-green-900/20 border border-green-900/30 px-3 py-2.5 text-xs text-green-400 mb-4"><CheckCircle size={13} />{formSuccess}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Business Name *</label>
              <input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} placeholder="Noir & Vine" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Email *</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="owner@venue.co.za" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Password *</label>
              <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Min 6 characters" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
            </div>
          </div>
          <button onClick={handleCreate} disabled={formLoading} className="flex items-center gap-2 rounded-xl bg-primary text-primary-foreground px-6 py-3 text-sm font-bold hover:opacity-90 disabled:opacity-50 transition-opacity" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>
            <Plus size={14} /> {formLoading ? "Creating…" : "CREATE BUSINESS"}
          </button>
          <p className="text-xs text-muted-foreground mt-3">Billing is handled manually by superadmin. Business owners create additional users from the company admin panel.</p>
        </div>

        {/* Companies list */}
        <div>
          <h2 className="text-lg font-bold mb-4" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Managed Businesses</h2>
          {loading ? (
            <div className="rounded-xl border border-border bg-card/20 p-12 text-center">
              <p className="text-sm text-muted-foreground">Loading companies…</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-900/30 bg-red-900/10 p-6 text-center text-sm text-red-400">{error}</div>
          ) : tenants.length === 0 ? (
            <div className="rounded-xl border border-border bg-card/20 p-12 text-center">
              <Store size={32} className="text-muted-foreground/20 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No companies registered yet.</p>
              <p className="text-xs text-muted-foreground mt-1">Use the form above to add your first venue.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {tenants.map((t) => (
                <div key={t.email} className="rounded-xl border border-border bg-card/30 overflow-hidden">
                  <div className="flex items-center gap-4 px-5 py-4">
                    <TenantBrandMark
                      businessInfo={{ name: t.name ?? "", logo: t.logo ?? null, address: "", phone: "", email: t.email, website: "", regNumber: "", vatNumber: "" }}
                      size="md"
                      className="shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-foreground">{t.name}</p>
                        {t.paused && <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">PAUSED</span>}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5" style={{ fontFamily: "'DM Mono', monospace" }}>{t.email}</p>
                    </div>
                    <p className="text-xs text-muted-foreground shrink-0 hidden sm:block" style={{ fontFamily: "'DM Mono', monospace" }}>
                      {t.createdAt ? new Date(t.createdAt).toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" }) : "—"}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handlePauseToggle(t.email, !t.paused)}
                        disabled={pausingEmail === t.email}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${t.paused ? "text-green-300 bg-green-500/10 hover:bg-green-500/20" : "text-amber-300 bg-amber-500/10 hover:bg-amber-500/20"} disabled:opacity-40`}
                      >
                        {pausingEmail === t.email ? "Saving..." : t.paused ? "Resume" : "Pause"}
                      </button>
                      <button
                        onClick={() => { setEditingEmail(editingEmail === t.email ? null : t.email); setEditPw(""); }}
                        className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                      ><Edit2 size={14} /></button>
                      <button
                        onClick={() => handleDelete(t.email)}
                        disabled={deletingEmail === t.email}
                        className="p-2 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-400/10 transition-colors disabled:opacity-40"
                      ><Trash2 size={14} /></button>
                    </div>
                  </div>
                  {/* Edit row */}
                  {editingEmail === t.email && (
                    <div className="border-t border-border bg-white/2 px-5 py-4">
                      <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Edit {t.name}</p>
                      <div className="flex flex-wrap gap-3 items-end">
                        <div>
                          <label className="text-xs text-muted-foreground mb-1 block">Reset Owner Password</label>
                          <input type="password" value={editPw} onChange={(e) => setEditPw(e.target.value)} placeholder="New password…" className="rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50 w-48" />
                        </div>
                        <button onClick={() => handleEdit(t.email)} disabled={editLoading} className="flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-50">
                          <Save size={13} /> {editLoading ? "Saving…" : "Update Access"}
                        </button>
                        <button onClick={() => setEditingEmail(null)} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
                      </div>

                      <div className="mt-5 border-t border-border pt-4">
                        <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Receipt Template</p>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
                          <div>
                            <label className="text-xs text-muted-foreground mb-1 block">Header line 1</label>
                            <input
                              value={(receiptDrafts[t.email] ?? defaultReceiptTemplate()).headerLine1}
                              onChange={(e) => updateReceiptDraft(t.email, { headerLine1: e.target.value })}
                              placeholder="Welcome to {{businessName}}"
                              className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-muted-foreground mb-1 block">Header line 2</label>
                            <input
                              value={(receiptDrafts[t.email] ?? defaultReceiptTemplate()).headerLine2}
                              onChange={(e) => updateReceiptDraft(t.email, { headerLine2: e.target.value })}
                              placeholder="Tagline or branch"
                              className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-muted-foreground mb-1 block">Footer line</label>
                            <input
                              value={(receiptDrafts[t.email] ?? defaultReceiptTemplate()).footerLine}
                              onChange={(e) => updateReceiptDraft(t.email, { footerLine: e.target.value })}
                              placeholder="Thank you for visiting {{businessName}}!"
                              className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 mb-4">
                          {[
                            { key: "showLogo", label: "Show logo" },
                            { key: "showAddress", label: "Show address" },
                            { key: "showPhone", label: "Show phone" },
                            { key: "showVatNumber", label: "Show VAT" },
                            { key: "showTabName", label: "Show tab name" },
                            { key: "showPaymentMethod", label: "Show payment method" },
                          ].map((option) => {
                            const draft = receiptDrafts[t.email] ?? defaultReceiptTemplate();
                            const checked = draft[option.key as keyof ReceiptTemplate] as boolean;
                            return (
                              <label key={option.key} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => updateReceiptDraft(t.email, { [option.key]: e.target.checked } as Partial<ReceiptTemplate>)}
                                  className="accent-primary"
                                />
                                {option.label}
                              </label>
                            );
                          })}
                        </div>

                        <p className="text-[11px] text-muted-foreground mb-3">Available placeholders: {"{{businessName}}"}, {"{{tabName}}"}, {"{{paymentMethod}}"}</p>

                        <button
                          onClick={() => handleSaveReceiptTemplate(t.email)}
                          disabled={receiptSavingEmail === t.email}
                          className="flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          <Save size={13} /> {receiptSavingEmail === t.email ? "Saving…" : "Save Receipt Template"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VENUE LOGIN (for companies provisioned by superadmin)
// ─────────────────────────────────────────────────────────────────────────────

export function VenueLogin({ onLogin, onBack }: { onLogin: (t: Tenant, tenantToken?: string) => void; onBack: () => void; }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState(""); const [loading, setLoading] = useState(false);

  async function handleLogin() {
    if (!email.trim() || !password) { setError("Enter your email and password."); return; }
    setLoading(true); setError("");
    try {
      const data = await apiLogin(email.trim(), password);
      onLogin(rowToTenant(data), data.tenantToken);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Invalid email or password");
    } finally { setLoading(false); }
  }

  return (
    <div className="relative min-h-screen bg-background flex flex-col items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <button onClick={onBack} className="absolute top-6 left-6 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft size={14} /> Back</button>
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-2.5 mb-8 justify-center">
          <AppBrandMark size="md" />
          <span className="text-xl font-black tracking-tight" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>MISTYPOS</span>
        </div>
        <div className="rounded-2xl border border-border bg-card/40 p-7">
          <h2 className="text-xl font-bold mb-1 text-center" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Venue Access</h2>
          <p className="text-sm text-muted-foreground mb-5 text-center">Sign in with the credentials provided by your administrator.</p>
          {error && <div className="flex items-center gap-2 rounded-lg bg-red-900/20 border border-red-900/30 px-3 py-2.5 text-xs text-red-400 mb-4"><AlertCircle size={13} />{error}</div>}
          <div className="mb-3">
            <label className="text-xs text-muted-foreground mb-1 block">Email</label>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(""); }} onKeyDown={(e) => e.key === "Enter" && handleLogin()} placeholder="owner@yourvenue.co.za" className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-sm text-foreground focus:outline-none focus:border-primary/50" />
          </div>
          <div className="mb-5">
            <label className="text-xs text-muted-foreground mb-1 block">Password</label>
            <div className="relative">
              <input type={showPw ? "text" : "password"} value={password} onChange={(e) => { setPassword(e.target.value); setError(""); }} onKeyDown={(e) => e.key === "Enter" && handleLogin()} placeholder="••••••••" className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 pr-10 text-sm text-foreground focus:outline-none focus:border-primary/50" />
              <button onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">{showPw ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </div>
          <button onClick={handleLogin} disabled={loading} className="w-full rounded-xl bg-primary text-primary-foreground py-3.5 font-bold text-sm tracking-wide hover:opacity-90 transition-opacity disabled:opacity-60" style={{ fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: "0.06em" }}>
            {loading ? "Signing in…" : "ACCESS MY POS"}
          </button>
          <div className="mt-4 text-center text-xs text-muted-foreground">
            <p>Need access? Ask your superadmin to create your business and owner account.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// STAFF PIN SELECTOR
// ─────────────────────────────────────────────────────────────────────────────

export function StaffSelector({ tenant, onSelect, onBack }: { tenant: Tenant; onSelect: (staffId: string, staffToken?: string, refreshed?: Tenant) => void; onBack: () => void; }) {
  const [selected, setSelected] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState(""); const [error, setError] = useState(false);
  const [replacement, setReplacement] = useState<{ staffId: string; staffToken: string } | null>(null);
  const [nextPin, setNextPin] = useState("");
  const [changeError, setChangeError] = useState("");
  const [changing, setChanging] = useState(false);

  function failPin() {
    setError(true); setPin(""); setTimeout(() => setError(false), 1200);
  }

  async function tryPin(p: string) {
    if (!selected) return;
    if (typeof selected.pin === "string") {
      if (selected.pin === p) onSelect(selected.id);
      else failPin();
      return;
    }
    try {
      const result = await apiStartStaffSession(tenant.email, selected.id, p, tenant.tenantToken ?? "");
      if (result.pinIsDefault || selected.pinMustChange) {
        setReplacement({ staffId: selected.id, staffToken: result.staffToken });
        setNextPin("");
        setChangeError("");
        return;
      }
      onSelect(selected.id, result.staffToken, {
        ...tenant,
        config: { ...tenant.config, auditLog: Array.isArray(result.auditLog) ? normalizeAuditLog(result.auditLog) : [] },
      });
    } catch {
      failPin();
    }
  }

  async function saveReplacementPin() {
    if (!replacement || changing) return;
    if (!/^\d{4}$/.test(nextPin) || nextPin === "1234") {
      setChangeError("Choose a 4-digit PIN other than 1234.");
      return;
    }
    setChanging(true);
    setChangeError("");
    try {
      const response = await apiUpdateTenantCredentials(tenant.email, { staffId: replacement.staffId, pin: nextPin }, replacement.staffToken);
      const refreshed = rowToTenant(response);
      const returnedSales = Array.isArray(response?.sales) ? response.sales : [];
      onSelect(replacement.staffId, response.tenantToken ?? replacement.staffToken, {
        ...refreshed,
        sales: returnedSales.length > 0 ? refreshed.sales : tenant.sales,
      });
    } catch (e: unknown) {
      setChangeError(e instanceof Error ? e.message : "The new PIN was not saved.");
      setChanging(false);
    }
  }

  function pressDigit(d: string) {
    const np = pin + d;
    setPin(np);
    if (np.length === 4) setTimeout(() => tryPin(np), 100);
  }

  if (replacement && selected) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <div className="w-full max-w-sm text-center">
          <TenantBrandMark businessInfo={tenant.businessInfo} size="md" className="mx-auto mb-3" />
          <p className="text-lg font-bold mb-1">{selected.name}</p>
          <p className="text-sm text-muted-foreground mb-4">1234 cannot open the owner tools. Choose a new PIN before this shift continues.</p>
          <input value={nextPin} onChange={(e) => setNextPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" maxLength={4} placeholder="New 4-digit PIN" className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-center text-lg tracking-[0.4em] text-foreground focus:outline-none focus:border-primary/50" style={{ fontFamily: "'DM Mono', monospace" }} />
          {changeError && <p className="mt-3 text-xs text-red-300">{changeError}</p>}
          <button onClick={saveReplacementPin} disabled={changing || nextPin.length !== 4} className="mt-4 w-full rounded-xl bg-primary text-primary-foreground py-3 text-sm font-bold disabled:opacity-40">Save new PIN</button>
          <button onClick={() => { setReplacement(null); setSelected(null); setPin(""); }} className="mt-3 text-xs text-muted-foreground">Use a different staff member</button>
        </div>
      </div>
    );
  }

  if (selected) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <div className="w-full max-w-xs text-center">
          <button onClick={() => { setSelected(null); setPin(""); }} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-8 mx-auto transition-colors"><ArrowLeft size={14} /> Back</button>
          <TenantBrandMark businessInfo={tenant.businessInfo} size="md" className="mx-auto mb-3" />
          <div className="w-14 h-14 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center mx-auto mb-3"><span className="text-primary text-xl font-bold">{selected.name[0]}</span></div>
          <p className="text-lg font-bold mb-1">{selected.name}</p>
          <p className="text-xs text-muted-foreground mb-6 capitalize">{selected.role}</p>
          {selected.pinMustChange && <p className="text-xs text-amber-300 mb-4">This PIN is still the default. Change it after you sign in.</p>}
          <div className={`flex justify-center gap-3 mb-6 ${error ? "animate-pulse" : ""}`}>
            {[0,1,2,3].map((i) => <div key={i} className={`w-4 h-4 rounded-full transition-all ${i < pin.length ? error ? "bg-red-500" : "bg-primary" : "bg-white/15"}`} />)}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1","2","3","4","5","6","7","8","9","","0","⌫"].map((d, i) => (
              <button key={i} onClick={() => d === "⌫" ? setPin((p) => p.slice(0,-1)) : d && pressDigit(d)} disabled={!d && d !== "0"}
                className={`rounded-xl py-4 text-lg font-bold transition-all active:scale-95 ${d ? "bg-white/8 hover:bg-white/15 text-foreground" : "opacity-0 pointer-events-none"}`}
                style={{ fontFamily: "'DM Mono', monospace" }}>{d}</button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <TenantBrandMark businessInfo={tenant.businessInfo} size="md" className="mx-auto mb-3" />
          <h2 className="text-2xl font-black" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tenant.businessInfo.name.toUpperCase()}</h2>
          <p className="text-sm text-muted-foreground mt-1">Who is working today?</p>
        </div>
        <div className="space-y-2">
          {tenant.staff.map((s) => (
            <button key={s.id} onClick={() => { setSelected(s); setPin(""); }} className="w-full flex items-center gap-3 rounded-xl border border-border bg-card/30 hover:bg-card/60 hover:border-primary/25 px-4 py-3.5 transition-all">
              <div className="w-9 h-9 rounded-full bg-primary/15 flex items-center justify-center shrink-0"><span className="text-primary font-bold text-sm">{s.name[0]}</span></div>
              <div className="text-left flex-1"><p className="text-sm font-semibold">{s.name}</p><p className="text-xs text-muted-foreground capitalize">{s.role}</p></div>
              <ChevronRight size={15} className="text-muted-foreground" />
            </button>
          ))}
        </div>
        <button onClick={onBack} className="w-full mt-4 text-xs text-muted-foreground hover:text-foreground transition-colors py-2">Not your venue? Sign out</button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RECEIPT MODAL
// ─────────────────────────────────────────────────────────────────────────────

function ReceiptModal({ sale, businessInfo, receiptTemplate, staffName, printers, defaultPrinterId, onClose }: { sale: SaleRecord; businessInfo: BusinessInfo; receiptTemplate: ReceiptTemplate; staffName: string; printers: HardwareDevice[]; defaultPrinterId?: string; onClose: () => void; }) {
  const printRef = useRef<HTMLDivElement>(null);
  const [printError, setPrintError] = useState("");
  const [printing, setPrinting] = useState(false);
  const printer = printers.find((device) => device.id === defaultPrinterId && device.enabled);
  const fx = sale.total > 0 ? sale.totalConverted / sale.total : (sale.rateSnapshot ?? 1);
  const tenderText = (base: number) => `${sale.currencySymbol}${(base * fx).toFixed(2)}`;

  function handlePrint() {
    if (printing) return;
    setPrinting(true);
    setPrintError("");
    window.setTimeout(() => setPrinting(false), 600);
    const logo = receiptTemplate.showLogo && businessInfo.logo
      ? `<img src="${businessInfo.logo}" style="height:40px;display:block;margin:0 auto 8px;" />`
      : "";
    const printHtml = `
      <html>
        <head>
          <title>Receipt${printer ? ` - ${printer.name}` : ""}</title>
          <style>
            @page { size: 80mm auto; margin: 6mm; }
            html, body { margin: 0; padding: 0; }
            body { font-family: 'Courier New', monospace; font-size: 12px; width: 300px; margin: 0 auto; padding: 16px; color: #000; }
            h2 { font-size: 14px; text-align: center; margin: 0; }
            p { margin: 2px 0; }
            .c { text-align: center; }
            .s { font-size: 10px; color: #555; }
            .line { border-top: 1px dashed #000; margin: 8px 0; }
            .row { display: flex; justify-content: space-between; gap: 8px; }
            .bold { font-weight: bold; }
            .item { margin-bottom: 6px; }
            .desc { font-size: 9px; color: #777; margin: 1px 0 2px; }
            @media print { body { width: auto; padding: 0; } }
          </style>
        </head>
        <body>${logo}${printRef.current?.innerHTML ?? ""}</body>
      </html>
    `;

    if (printer) {
      const iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.position = "fixed";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
      const frameDoc = iframe.contentDocument;
      if (frameDoc) {
        frameDoc.open();
        frameDoc.write(printHtml);
        frameDoc.close();
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            setPrintError("Unable to open print dialog. Please print from your browser manually.");
          }
          setTimeout(() => iframe.remove(), 1000);
        }, 120);
        return;
      }
      iframe.remove();
    }

    const w = window.open("", "_blank", "width=420,height=640");
    if (!w) {
      setPrintError("Popup blocked. Allow popups for this site and try again.");
      return;
    }

    w.document.write(printHtml);
    w.document.close();

    const safeClose = () => {
      setTimeout(() => {
        try { w.close(); } catch { /* no-op */ }
      }, 300);
    };

    w.addEventListener("afterprint", safeClose);
    setTimeout(() => {
      try {
        w.focus();
        w.print();
      } catch {
        setPrintError("Unable to open print dialog. Please print from your browser manually.");
      }
    }, 120);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-[360px] max-h-[90vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0"><h2 className="font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Receipt</h2><button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 transition-colors"><X size={16} /></button></div>
        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">
          <div ref={printRef}>
            <h2>{businessInfo.name}</h2>
            {receiptTemplate.headerLine1 && <p className="c s">{fillReceiptPlaceholders(receiptTemplate.headerLine1, sale, businessInfo)}</p>}
            {receiptTemplate.headerLine2 && <p className="c s">{fillReceiptPlaceholders(receiptTemplate.headerLine2, sale, businessInfo)}</p>}
            {receiptTemplate.showAddress && businessInfo.address && <p className="c s">{businessInfo.address}</p>}
            {receiptTemplate.showPhone && businessInfo.phone && <p className="c s">{businessInfo.phone}</p>}
            <p className="c s">{fmtDate(sale.timestamp)} · {fmtTime(sale.timestamp)}</p>
            {receiptTemplate.showTabName && <p className="c s">Tab: {sale.tabName}</p>}
            <div className="line" />
            {sale.items.map((o, i) => {
              const base = o.menuItem.basePrice ?? o.menuItem.price;
              return (
              <div key={i} className="item">
                <div className="row"><span className="bold">{o.menuItem.name}</span><span>{tenderText(base * o.qty)}</span></div>
                {o.menuItem.description && <p className="desc">{o.menuItem.description}</p>}
                {o.qty > 1 && <div className="row"><span className="s">{o.qty} × {tenderText(base)}</span><span>{tenderText(base * o.qty)}</span></div>}
              </div>
              );
            })}
            <div className="line" />
            <div className="row"><span>Subtotal</span><span>{tenderText(sale.subtotal)}</span></div>
            {sale.tax > 0 && <div className="row"><span>VAT</span><span>{tenderText(sale.tax)}</span></div>}
            <div className="line" />
            <div className="row bold"><span>TOTAL</span><span>{sale.currencySymbol}{sale.totalConverted.toFixed(2)}</span></div>
            {sale.prepaid && <><div className="row"><span>Prepaid</span><span>{sale.currencySymbol}{sale.prepaid.toFixed(2)}</span></div></>}
            {sale.change != null && <div className="row bold"><span>Change</span><span>{sale.currencySymbol}{sale.change.toFixed(2)}</span></div>}
            <div className="line" />
            {sale.cashTendered != null && <div className="row"><span>Cash Tendered</span><span>{sale.currencySymbol}{sale.cashTendered.toFixed(2)}</span></div>}
            {receiptTemplate.showPaymentMethod && <p className="c s">Paid via {sale.paymentMethod}</p>}
            {staffName && <p className="c s">Cashier: {staffName}</p>}
            {receiptTemplate.showVatNumber && businessInfo.vatNumber && <p className="c s">VAT No: {businessInfo.vatNumber}</p>}
            <p className="c s">{fillReceiptPlaceholders(receiptTemplate.footerLine || defaultReceiptTemplate().footerLine, sale, businessInfo)}</p>
          </div>
          {printError && <p className="mt-3 text-xs text-amber-300">{printError}</p>}
        </div>
        <div className="px-5 pb-5 pt-3 border-t border-border flex gap-2 shrink-0">
          <button onClick={handlePrint} disabled={printing} aria-busy={printing} className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground py-3 text-sm font-bold hover:opacity-90 active:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}><Printer size={14} /> {printing ? "Opening print…" : printer ? `PRINT ${printer.name}` : "PRINT RECEIPT"}</button>
          <button onClick={onClose} className="flex-1 rounded-xl border border-border text-muted-foreground py-3 text-sm hover:text-foreground hover:bg-white/5 transition-colors">Skip</button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// PAYMENT MODAL
// ─────────────────────────────────────────────────────────────────────────────

export function PaymentModal({ tab, tenant, staffId, onClose, onComplete }: { tab: Tab; tenant: Tenant; staffId: string; onClose: () => void; onComplete: (s: SaleRecord) => void | Promise<void>; }) {
  const { config } = tenant;
  const enabledMethods = config.paymentMethods.filter((m) => m.enabled);
  const [method, setMethod] = useState(enabledMethods[0]?.id ?? "");
  const [cashInput, setCashInput] = useState(tab.prepaid ? String(tab.prepaid) : "");
  const [accountMode, setAccountMode] = useState<"purchase" | "on-account" | "settlement" | "deposit">("purchase");
  const [accountAmountInput, setAccountAmountInput] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState(tab.customerId ?? "");
  const [charging, setCharging] = useState(false);
  const [chargeError, setChargeError] = useState("");
  const saleAttempt = useRef<{ id: string; key: string } | null>(null);
  const chargeLock = useRef(createClickLock());
  const accountAmountInputId = "payment-account-amount";
  const cashTenderedInputId = "payment-cash-tendered";
  const checkoutCreditorId = "checkout-creditor-select";

  useEffect(() => {
    if (!enabledMethods.length) {
      setMethod("");
      return;
    }
    if (!enabledMethods.some((m) => m.id === method)) {
      setMethod(enabledMethods[0].id);
    }
  }, [enabledMethods, method]);

  const currency = defaultCurrency(config);
  const parts = splitVat(calcSubtotal(tab.orders, config.currencies), config);
  const subtotal = parts.subtotal;
  const tax = parts.tax;
  const total = parts.total;
  const totalConverted = fromBase(total, currency.code, config.currencies);
  const customer = tenant.customers.find((c) => c.id === selectedCustomerId) ?? null;
  const accountAmount = Math.max(0, parseFloat(accountAmountInput) || 0);
  const settlementLeft = customer
    ? roundMoney((customer.creditBalance ?? 0) + customerCreditDelta("settlement", 0, toBase(accountAmount, currency.code, config.currencies)))
    : 0;
  const cashAmount = parseFloat(cashInput) || 0;
  const isSettlement = accountMode === "settlement";
  const isDeposit = accountMode === "deposit";
  const isOnAccount = accountMode === "on-account";
  const hasLinkedCreditor = !!selectedCustomerId;
  const saleAmount = isSettlement || isDeposit ? accountAmount : totalConverted;
  const change = cashAmount - saleAmount;
  const isCash = method === "cash";
  const hasChargeableTotal = config.allowZeroSales || total > 0 || !!selectedCustomerId;
  const hasValidModeAmount = isSettlement || isDeposit ? accountAmount > 0 : hasChargeableTotal;
  const methodAllowed = isOnAccount ? true : enabledMethods.length > 0;
  const needsCreditor = isOnAccount || isSettlement || isDeposit;
  const canCharge = methodAllowed && hasValidModeAmount && (!needsCreditor || hasLinkedCreditor) && (!isCash || isOnAccount || cashAmount >= saleAmount);

  async function handleCharge() {
    if (charging || (needsCreditor && !hasLinkedCreditor) || !chargeLock.current.claim()) return;
    const paymentLabel = isOnAccount
      ? "On Account"
      : enabledMethods.find((m) => m.id === method)?.name ?? method;
    const accountAction: SaleRecord["accountAction"] = isOnAccount
      ? "on-account"
      : isSettlement
        ? "settlement"
        : isDeposit
          ? "deposit"
          : "purchase";
    const chargeKey = [paymentLabel, accountAction, String(saleAmount), selectedCustomerId, isCash ? String(cashAmount) : ""].join("|");
    if (chargeKeyChanged(saleAttempt.current, chargeKey)) {
      chargeLock.current.release();
      setChargeError("The last attempt may already be saved. Close this window and check today's sales before charging a different tender.");
      return;
    }
    const saleId = reuseSaleId(saleAttempt.current, crypto.randomUUID(), chargeKey);
    saleAttempt.current = { id: saleId, key: chargeKey };
    const sale: SaleRecord = {
      id: saleId,
      tabName: tab.name,
      items: isSettlement || isDeposit ? [] : tab.orders.map((order) => ({
        ...order,
        menuItem: {
          ...order.menuItem,
          basePrice: roundMoney(toBase(order.menuItem.price, order.menuItem.currencyCode, config.currencies)),
        },
      })),
      subtotal: isSettlement || isDeposit ? 0 : subtotal,
      tax: isSettlement || isDeposit ? 0 : tax,
      total: isSettlement || isDeposit ? 0 : total,
      totalConverted: saleAmount,
      paymentMethod: paymentLabel,
      currencyCode: currency.code, currencySymbol: currency.symbol,
      timestamp: new Date(), staffId, prepaid: tab.prepaid, customerId: selectedCustomerId || undefined,
      change: isCash && cashAmount > saleAmount ? parseFloat((cashAmount - saleAmount).toFixed(2)) : undefined,
      cashTendered: isCash && cashAmount > 0 ? cashAmount : undefined,
      accountAction,
      accountAmount: saleAmount,
      rateSnapshot: currency.rate,
    };
    setCharging(true);
    setChargeError("");
    try {
      await onComplete(sale);
    } catch (error: unknown) {
      chargeLock.current.release();
      setChargeError(publicError(error, "The sale was not saved.", navigator.onLine));
      setCharging(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-[480px] max-h-[90vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <div><p className="text-[10px] tracking-widest text-muted-foreground uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>{tab.prepaid ? "Pre-Paid Tab" : "Checkout"}</p><h2 className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tab.name}</h2></div>
          <button onClick={onClose} className="p-2 text-muted-foreground hover:text-foreground transition-colors"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto">
          <div className="px-6 pt-4 pb-2 max-h-28 overflow-y-auto space-y-1">
            {tab.orders.map((o) => <div key={o.menuItem.id} className="flex justify-between text-sm"><span className="text-muted-foreground">{o.qty}× {o.menuItem.name}</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(toBase(o.menuItem.price, o.menuItem.currencyCode, config.currencies) * o.qty, currency)}</span></div>)}
          </div>
          <div className="mx-6 mt-2 mb-4 rounded-xl bg-white/3 border border-border px-4 py-3 space-y-1">
            <div className="flex justify-between text-sm text-muted-foreground"><span>Subtotal</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(subtotal, currency)}</span></div>
            {tax > 0 && <div className="flex justify-between text-sm text-muted-foreground"><span>VAT ({config.vatRate}%)</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(tax, currency)}</span></div>}
            {!config.vatEnabled && <p className="text-xs text-muted-foreground flex items-center gap-1"><Info size={11} /> VAT disabled</p>}
            <div className="flex justify-between font-bold border-t border-border pt-1.5 mt-1"><span className="text-foreground">Total</span><span className="text-primary text-lg" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(total, currency)}</span></div>
            {tab.prepaid && tab.prepaid > 0 && (
              <div className={`flex justify-between text-sm font-bold pt-1 border-t border-border ${tab.prepaid >= totalConverted ? "text-green-400" : "text-red-400"}`}>
                <span>{tab.prepaid >= totalConverted ? "Change Due" : "Balance Owed"}</span>
                <span style={{ fontFamily: "'DM Mono', monospace" }}>{currency.symbol}{Math.abs(tab.prepaid - totalConverted).toFixed(2)}</span>
              </div>
            )}
            {customer && (
              <div className="flex justify-between text-sm pt-1 border-t border-border">
                <span className="text-muted-foreground">Customer Credit</span>
                <span className={(customer.creditBalance ?? 0) < 0 ? "text-red-400" : (customer.creditBalance ?? 0) > 0 ? "text-green-400" : "text-muted-foreground"} style={{ fontFamily: "'DM Mono', monospace" }}>
                  {currency.symbol}{Math.abs(customer.creditBalance ?? 0).toFixed(2)} {(customer.creditBalance ?? 0) < 0 ? "(negative)" : (customer.creditBalance ?? 0) > 0 ? "(positive)" : "(clear)"}
                </span>
              </div>
            )}
          </div>
          {config.allowCredits !== false && (
          <div className="px-6 mb-4">
              <p className="text-[10px] tracking-widest text-muted-foreground uppercase mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>Account Handling</p>
              <div className="grid grid-cols-2 gap-1.5">
                {[{ id: "purchase", label: "Purchase" }, { id: "on-account", label: "On Account" }, { id: "settlement", label: "Settlement" }, { id: "deposit", label: "Deposit Top-up" }].map((opt) => (
                  (() => {
                    const isLocked = opt.id !== "purchase" && !hasLinkedCreditor;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isLocked}
                        title={isLocked ? "Link a creditor before using this account action." : undefined}
                        onClick={() => setAccountMode(opt.id as "purchase" | "on-account" | "settlement" | "deposit")}
                        className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all ${accountMode === opt.id ? "bg-primary text-primary-foreground" : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-foreground"} ${isLocked ? "opacity-40 cursor-not-allowed hover:bg-white/5 hover:text-muted-foreground" : ""}`}
                      >
                        {opt.label}
                      </button>
                    );
                  })()
                ))}
              </div>
              {!hasLinkedCreditor && (
                <p className="mt-2 text-[10px] text-amber-300" style={{ fontFamily: "'DM Mono', monospace" }}>
                  Link a creditor before posting to an account, settling, or topping up.
                </p>
              )}
              {!hasLinkedCreditor && tenant.customers.length > 0 && (
                <div className="mt-2">
                  <label htmlFor={checkoutCreditorId} className="text-[10px] tracking-widest text-muted-foreground uppercase mb-2 block" style={{ fontFamily: "'DM Mono', monospace" }}>
                    Link Creditor For This Checkout
                  </label>
                  <select
                    id={checkoutCreditorId}
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50"
                  >
                    <option value="">Select creditor</option>
                    {tenant.customers.filter((c) => c.creditAllowed !== false).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              {(isSettlement || isDeposit) && (
                <div className="mt-2">
                  <label htmlFor={accountAmountInputId} className="text-[10px] tracking-widest text-muted-foreground uppercase mb-2 block" style={{ fontFamily: "'DM Mono', monospace" }}>
                    {isSettlement ? "Settlement Amount" : "Deposit Amount"} ({currency.symbol})
                  </label>
                  <input
                    id={accountAmountInputId}
                    type="number"
                    min="0"
                    value={accountAmountInput}
                    onChange={(e) => setAccountAmountInput(e.target.value)}
                    placeholder={`${currency.symbol}0.00`}
                    className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-foreground text-lg font-semibold focus:outline-none focus:border-primary/50 transition-colors"
                    style={{ fontFamily: "'DM Mono', monospace" }}
                  />
                  {isSettlement && customer && (
                    <p className="mt-2 text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>
                      Left {currency.symbol}{Math.abs(settlementLeft).toFixed(2)} {settlementLeft < 0 ? "(still owed)" : settlementLeft > 0 ? "(credit left)" : "(clear)"}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="px-6 mb-4">
            <p className="text-[10px] tracking-widest text-muted-foreground uppercase mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>Payment Method</p>
            {enabledMethods.length === 0 && !isOnAccount ? (
              <div className="rounded-lg border border-red-900/30 bg-red-900/10 px-3 py-2 text-xs text-red-300">
                No payment methods are enabled. Ask admin to enable at least one in Admin - Payments.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {enabledMethods.map((m) => { const Icon = PAYMENT_ICONS[m.icon] ?? CreditCard; return <button key={m.id} onClick={() => setMethod(m.id)} className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-all ${method === m.id ? "bg-primary text-primary-foreground" : "bg-white/5 text-muted-foreground hover:bg-white/10 hover:text-foreground"}`}><Icon size={14} /><span className="truncate">{m.name}</span></button>; })}
              </div>
            )}
          </div>
          {isCash && !isOnAccount && (
            <div className="px-6 mb-4">
              <label htmlFor={cashTenderedInputId} className="text-[10px] tracking-widest text-muted-foreground uppercase mb-2 block" style={{ fontFamily: "'DM Mono', monospace" }}>Cash Tendered ({currency.symbol})</label>
              <input id={cashTenderedInputId} type="number" value={cashInput} onChange={(e) => setCashInput(e.target.value)} placeholder={`${currency.symbol}0.00`} className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-foreground text-lg font-semibold focus:outline-none focus:border-primary/50 transition-colors" style={{ fontFamily: "'DM Mono', monospace" }} />
              {cashAmount >= saleAmount && cashInput && <div className="flex justify-between text-sm mt-2"><span className="text-muted-foreground">Change due</span><span className="text-green-400 font-bold" style={{ fontFamily: "'DM Mono', monospace" }}>{currency.symbol}{change.toFixed(2)}</span></div>}
              {cashInput && cashAmount < saleAmount && <div className="flex items-center gap-1 text-xs text-red-400 mt-2"><AlertCircle size={12} /> Short by {currency.symbol}{(saleAmount - cashAmount).toFixed(2)}</div>}
            </div>
          )}
          {!config.allowZeroSales && total <= 0 && (
            <div className="px-6 mb-4">
              <div className="rounded-lg border border-red-900/30 bg-red-900/10 px-3 py-2 text-xs text-red-300">
                Zero-value sales are disabled in settings. Enable them in Admin - System to complete this checkout.
              </div>
            </div>
          )}
        </div>
        <div className="px-6 pb-6 pt-2 shrink-0">
          {chargeError && <p className="text-xs text-red-300">{chargeError}</p>}
          <button onClick={handleCharge} disabled={!canCharge || charging} aria-busy={charging} className="w-full rounded-xl bg-primary text-primary-foreground py-4 font-bold tracking-widest transition-colors hover:opacity-90 active:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-30 disabled:cursor-not-allowed" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>
            {charging ? "CHARGING…" : isOnAccount
              ? `POST ${fmt(total, currency)} TO ACCOUNT`
              : isSettlement
                ? `SETTLE ${currency.symbol}${accountAmount.toFixed(2)}`
                : isDeposit
                  ? `TOP-UP ${currency.symbol}${accountAmount.toFixed(2)}`
                  : isCash
                    ? "COMPLETE CASH PAYMENT"
                    : `CHARGE ${fmt(total, currency)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// NEW TAB MODAL (with pre-pay option)
// ─────────────────────────────────────────────────────────────────────────────

export function NewTabModal({ tenant, onClose, onCreate }: { tenant: Tenant; onClose: () => void; onCreate: (name: string, prepaid?: number, customerId?: string) => void; }) {
  const [name, setName] = useState(""); const [payFirst, setPayFirst] = useState(false);
  const [tabType, setTabType] = useState<"table" | "guest" | "walk-in">("walk-in");
  const [prepaidInput, setPrepaidInput] = useState(""); const [customerId, setCustomerId] = useState("");
  const [creditorQuery, setCreditorQuery] = useState("");
  const [creditorSearch, setCreditorSearch] = useState("");
  const defaultCurrencySymbol = defaultCurrency(tenant.config).symbol;
  const nameInputId = "new-tab-name";
  const customerSelectId = "new-tab-customer";
  const prepaidInputId = "new-tab-prepaid";
  const requiresName = tabType !== "walk-in";
  const creditCustomers = tenant.customers.filter((c) => c.creditAllowed !== false);
  const visibleCreditors = creditCustomers.filter((customer) => {
    const query = creditorSearch.trim().toLowerCase();
    if (!query) return true;
    return [customer.name, customer.email, customer.phone].some((value) => (value ?? "").toLowerCase().includes(query));
  });
  const selectedCreditor = tenant.customers.find((c) => c.id === customerId);

  const inputLabel = tabType === "table"
    ? "Table *"
    : tabType === "guest"
      ? "Guest Name *"
      : "Walk-In Name";

  const inputPlaceholder = tabType === "table"
    ? "Table number or label"
    : tabType === "guest"
      ? "Guest name"
      : "Optional customer name";

  function submit() {
    if (requiresName && !name.trim()) return;
    const prepaid = payFirst ? Math.max(0, parseFloat(prepaidInput) || 0) : undefined;
    const displayName = name.trim() || "Walk-in";
    onCreate(displayName, prepaid, customerId || undefined);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl p-6" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <h2 className="text-lg font-bold mb-4" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Open New Tab</h2>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Tab Type</label>
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-white/5 p-1">
              {([
                { id: "table", label: "Table" },
                { id: "guest", label: "Guest" },
                { id: "walk-in", label: "Walk-In" },
              ] as const).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setTabType(option.id)}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${tabType === option.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-white/10 hover:text-foreground"}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div><label htmlFor={nameInputId} className="text-xs text-muted-foreground mb-1 block">{inputLabel}</label><input id={nameInputId} autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder={inputPlaceholder} className="w-full rounded-lg bg-white/5 border border-border px-4 py-3 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
          {tenant.config.allowCredits !== false && tenant.customers.length > 0 && (
            <div className="rounded-xl border border-border bg-white/3 p-3">
              <p className="text-sm font-semibold mb-2">Creditors</p>
              <div className="flex gap-2 mb-2">
                <input value={creditorQuery} onChange={(e) => setCreditorQuery(e.target.value)} placeholder="Search customer by name, email, or phone" className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                <button type="button" onClick={() => setCreditorSearch(creditorQuery)} className="rounded-lg border border-border px-3 py-2 text-sm">Search</button>
              </div>
              <p className="text-[10px] text-muted-foreground mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>
                Only customers with credit allowed can be linked.
              </p>
              <label htmlFor={customerSelectId} className="text-xs text-muted-foreground mb-1 block">Link Creditor (optional)</label>
              <select id={customerSelectId} value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50">
                <option value="">— No Creditor Linked —</option>
                {visibleCreditors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {selectedCreditor && (
                <div className="mt-2 text-xs text-muted-foreground">
                  <p className="truncate">{selectedCreditor.email || "No email"}{selectedCreditor.phone ? ` · ${selectedCreditor.phone}` : ""}</p>
                  <p className={customerCreditState(selectedCreditor.creditBalance ?? 0).style} style={{ fontFamily: "'DM Mono', monospace" }}>
                    Credit {defaultCurrencySymbol}{Math.abs(selectedCreditor.creditBalance ?? 0).toFixed(2)} · {customerCreditState(selectedCreditor.creditBalance ?? 0).label}
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="rounded-xl border border-border bg-white/3 p-3">
            <div className="flex items-center justify-between">
              <div><p className="text-sm font-semibold">Pre-Pay / Deposit</p><p className="text-xs text-muted-foreground">Customer pays upfront; track balance as items are added</p></div>
              <button onClick={() => setPayFirst((v) => !v)} className={`w-11 h-6 rounded-full relative shrink-0 ${payFirst ? "bg-primary" : "bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${payFirst ? "left-[22px]" : "left-0.5"}`} /></button>
            </div>
            {payFirst && <div className="mt-3"><label htmlFor={prepaidInputId} className="text-xs text-muted-foreground mb-1 block">Amount ({defaultCurrencySymbol})</label><input id={prepaidInputId} type="number" value={prepaidInput} onChange={(e) => setPrepaidInput(e.target.value)} placeholder={`${defaultCurrencySymbol}0.00`} className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" style={{ fontFamily: "'DM Mono', monospace" }} /></div>}
          </div>
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 rounded-lg border border-border py-2.5 text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
          <button onClick={submit} disabled={requiresName && !name.trim()} className="flex-1 rounded-lg bg-primary text-primary-foreground py-2.5 text-sm font-semibold disabled:opacity-30 hover:opacity-90">Open Tab</button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SALES SECTION
// ─────────────────────────────────────────────────────────────────────────────

export function SalesSection({ sales, currency: displayCurrency, staff = [], menu = [] }: { sales: SaleRecord[]; currency: Currency; staff?: StaffMember[]; menu?: MenuItem[] }) {
  const currency: Currency = { ...displayCurrency, code: "ZAR", symbol: displayCurrency.code === "ZAR" ? displayCurrency.symbol : "R", rate: 1, name: "South African Rand" };
  const dayMs = 86400000;
  const allDates = Array.from(new Set(sales.map((s) => dateKey(s.timestamp)))).sort((a, b) => b.localeCompare(a));
  const allMonths = Array.from(new Set(sales.map((s) => businessMonthKey(s.timestamp)))).sort((a, b) => b.localeCompare(a));
  const staffNameById = new Map(staff.map((s) => [s.id, s.name] as const));
  const cashierOptions = staff.map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name));
  const [filterMode, setFilterMode] = useState<"daily" | "monthly">("daily");
  const [selectedDate, setSelectedDate] = useState("all");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedCashier, setSelectedCashier] = useState("all");
  const [salesScope, setSalesScope] = useState<"all" | "negative-only">("all");
  const [quickFilter, setQuickFilter] = useState<"none" | "this-month" | "this-year" | "last-7" | "last-30" | "last-90" | "this-week" | "previous-week">("none");
  const [trendMetric, setTrendMetric] = useState<"gross-profit" | "net-sales" | "cogs">("gross-profit");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [tableSearch, setTableSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const hasRangeSelection = rangeFrom !== "" && rangeTo !== "";
  const rangeStartKey = hasRangeSelection ? (rangeFrom <= rangeTo ? rangeFrom : rangeTo) : "";
  const rangeEndKey = hasRangeSelection ? (rangeFrom <= rangeTo ? rangeTo : rangeFrom) : "";
  const rangeStartDay = rangeStartKey ? new Date(`${rangeStartKey}T00:00:00`) : null;
  const rangeEndDay = rangeEndKey ? new Date(`${rangeEndKey}T00:00:00`) : null;
  const rangeStart = rangeStartDay;
  const rangeEnd = rangeEndDay ? new Date(rangeEndDay.getTime() + dayMs - 1) : null;
  const rangeActive = !!(rangeStart && rangeEnd);
  const now = new Date();
  const todayKey = dateKey(now);
  const currentMonth = businessMonthKey(now);
  const currentYear = now.getFullYear();
  const mondayOffset = (now.getDay() + 6) % 7;
  const thisWeekStart = new Date(now.getTime() - (mondayOffset * dayMs));
  const previousWeekStart = new Date(thisWeekStart.getTime() - (7 * dayMs));
  const previousWeekEnd = new Date(thisWeekStart.getTime() - dayMs);
  const quickRange = (() => {
    if (quickFilter === "none") return null;
    if (quickFilter === "this-month") {
      const firstDay = `${currentMonth}-01`;
      return { fromKey: firstDay, toKey: todayKey };
    }
    if (quickFilter === "this-year") {
      return { fromKey: `${currentYear}-01-01`, toKey: todayKey };
    }
    if (quickFilter === "this-week") {
      return { fromKey: dateKey(thisWeekStart), toKey: todayKey };
    }
    if (quickFilter === "previous-week") {
      return { fromKey: dateKey(previousWeekStart), toKey: dateKey(previousWeekEnd) };
    }
    const days = quickFilter === "last-7" ? 7 : quickFilter === "last-30" ? 30 : 90;
    const fromDay = new Date(now.getTime() - ((days - 1) * dayMs));
    return { fromKey: dateKey(fromDay), toKey: todayKey };
  })();
  const quickRangeStart = quickRange ? new Date(`${quickRange.fromKey}T00:00:00`) : null;
  const quickRangeEnd = quickRange ? new Date(`${quickRange.toKey}T23:59:59.999`) : null;
  const quickRangeActive = !!(quickRangeStart && quickRangeEnd);
  const effectiveRangeStart = rangeActive ? rangeStart : (quickRangeActive ? quickRangeStart : null);
  const effectiveRangeEnd = rangeActive ? rangeEnd : (quickRangeActive ? quickRangeEnd : null);
  const effectiveRangeActive = !!(effectiveRangeStart && effectiveRangeEnd);
  const effectiveStartKey = rangeActive ? rangeStartKey : (quickRange?.fromKey ?? "");
  const effectiveEndKey = rangeActive ? rangeEndKey : (quickRange?.toKey ?? "");

  const periodFiltered = effectiveRangeActive
    ? sales.filter((s) => {
        const key = dateKey(s.timestamp);
        return key >= effectiveStartKey && key <= effectiveEndKey;
      })
    : filterMode === "daily"
      ? (selectedDate === "all" ? sales : sales.filter((s) => dateKey(s.timestamp) === selectedDate))
      : (selectedMonth === "all" ? sales : sales.filter((s) => businessMonthKey(s.timestamp) === selectedMonth));
  const cashierFiltered = selectedCashier === "all"
    ? periodFiltered
    : periodFiltered.filter((s) => s.staffId === selectedCashier);
  const searchNeedle = tableSearch.trim().toLowerCase();
  const searchFiltered = searchNeedle
    ? cashierFiltered.filter((s) => s.tabName.toLowerCase().includes(searchNeedle))
    : cashierFiltered;
  const negativeItemIds = new Set(menu.filter((item) => item.stock !== -1 && item.stock < 0).map((item) => item.id));
  const isNegativeSale = (sale: SaleRecord) => Boolean(sale.soldPastZero) || sale.items.some((line) => negativeItemIds.has(line.menuItem.id) || ((line.menuItem.stock ?? 0) < 0 && line.menuItem.stock !== -1));
  const negativeSalesCount = searchFiltered.filter(isNegativeSale).length;
  const filtered = salesScope === "negative-only"
    ? searchFiltered.filter(isNegativeSale)
    : searchFiltered;
  const sorted = [...filtered].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  const totalRevenue = filtered.reduce((s, r) => s + r.total, 0);
  const totalItems = filtered.reduce((s, r) => s + r.items.reduce((q, i) => q + i.qty, 0), 0);
  const totalTax = filtered.reduce((s, r) => s + r.tax, 0);
  const totalNetSales = totalRevenue - totalTax;
  const totalCogs = filtered.reduce((sum, sale) => sum + sale.items.reduce((saleCogs, line) => saleCogs + ((line.menuItem.cost ?? 0) * line.qty), 0), 0);
  const grossProfit = totalNetSales - totalCogs;
  const grossMargin = totalNetSales > 0 ? (grossProfit / totalNetSales) * 100 : 0;
  const avgTicket = filtered.length > 0 ? totalRevenue / filtered.length : 0;

  const itemMap: Record<string, { name: string; qty: number; revenue: number }> = {};
  filtered.forEach((sale) => sale.items.forEach((o) => { if (!itemMap[o.menuItem.id]) itemMap[o.menuItem.id] = { name: o.menuItem.name, qty: 0, revenue: 0 }; itemMap[o.menuItem.id].qty += o.qty; itemMap[o.menuItem.id].revenue += (o.menuItem.basePrice ?? o.menuItem.price) * o.qty; }));
  const topItems = Object.values(itemMap).sort((a, b) => b.qty - a.qty).slice(0, 5);
  const maxTopItemQty = topItems[0]?.qty ?? 1;
  const payBreak: Record<string, number> = {};
  filtered.forEach((s) => { payBreak[s.paymentMethod] = (payBreak[s.paymentMethod] ?? 0) + s.total; });
  const trendLabel = trendMetric === "gross-profit" ? "Gross Profit" : trendMetric === "net-sales" ? "Net Sales" : "COGS";
  const trendValue = (sale: SaleRecord) => {
    const saleNet = sale.total - sale.tax;
    const saleCogs = sale.items.reduce((sum, line) => sum + ((line.menuItem.cost ?? 0) * line.qty), 0);
    if (trendMetric === "net-sales") return saleNet;
    if (trendMetric === "cogs") return saleCogs;
    return saleNet - saleCogs;
  };
  const dailyMetricMap: Record<string, { value: number; tx: number }> = {};
  filtered.forEach((sale) => {
    const day = dateKey(sale.timestamp);
    const current = dailyMetricMap[day] ?? { value: 0, tx: 0 };
    dailyMetricMap[day] = { value: current.value + trendValue(sale), tx: current.tx + 1 };
  });
  const dailyMetricTrend = Object.entries(dailyMetricMap)
    .map(([day, values]) => ({ day, value: values.value, tx: values.tx }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const trendMax = dailyMetricTrend.length ? Math.max(...dailyMetricTrend.map((point) => point.value), 0) : 0;
  const trendMin = dailyMetricTrend.length ? Math.min(...dailyMetricTrend.map((point) => point.value), 0) : 0;
  const trendSpan = Math.max(trendMax - trendMin, 1);
  const trendTop = 10;
  const trendBottom = 130;
  const trendHeight = trendBottom - trendTop;
  const trendY = (value: number) => trendTop + ((trendMax - value) / trendSpan) * trendHeight;
  const trendBaselineY = trendY(0);
  const trendUsableWidth = 620;
  const trendStep = dailyMetricTrend.length > 0 ? trendUsableWidth / dailyMetricTrend.length : trendUsableWidth;

  function labelDate(k: string) {
    if (k === "all") return "All Time";
    const today = dateKey(new Date()); const yesterday = dateKey(new Date(Date.now() - 86400000));
    if (k === today) return "Today"; if (k === yesterday) return "Yesterday";
    return fmtDate(new Date(k + "T12:00:00"));
  }

  function labelMonth(k: string) {
    if (k === "all") return "All Months";
    const [year, month] = k.split("-");
    return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString("en-ZA", { month: "short", year: "numeric" });
  }

  function labelRange(fromKey: string, toKey: string) {
    if (!fromKey || !toKey) return "Custom Range";
    if (fromKey === toKey) return fmtDate(new Date(`${fromKey}T12:00:00`));
    return `${fmtDate(new Date(`${fromKey}T12:00:00`))} - ${fmtDate(new Date(`${toKey}T12:00:00`))}`;
  }

  const periodLabel = effectiveRangeActive ? labelRange(effectiveStartKey, effectiveEndKey) : (filterMode === "daily" ? labelDate(selectedDate) : labelMonth(selectedMonth));
  const comparisonBase = selectedCashier === "all" ? sales : sales.filter((s) => s.staffId === selectedCashier);
  const effectiveStartDay = effectiveRangeActive ? new Date(`${effectiveStartKey}T00:00:00`) : null;
  const effectiveEndDay = effectiveRangeActive ? new Date(`${effectiveEndKey}T00:00:00`) : null;
  const rangeDays = effectiveStartDay && effectiveEndDay ? Math.max(1, Math.floor((effectiveEndDay.getTime() - effectiveStartDay.getTime()) / dayMs) + 1) : 0;
  const previousRangeLabel = effectiveStartKey && rangeDays > 0 ? labelRange(shiftKey(effectiveStartKey, -rangeDays), shiftKey(effectiveStartKey, -1)) : "";
  const currentWindowSales = effectiveRangeActive
    ? comparisonBase.filter((s) => {
        const key = dateKey(s.timestamp);
        return key >= effectiveStartKey && key <= effectiveEndKey;
      })
    : [];
  const previousWindowSales = effectiveStartKey && rangeDays > 0
    ? comparisonBase.filter((s) => {
        const key = dateKey(s.timestamp);
        return key >= shiftKey(effectiveStartKey, -rangeDays) && key <= shiftKey(effectiveStartKey, -1);
      })
    : [];
  const currentWindowRevenue = currentWindowSales.reduce((sum, sale) => sum + sale.total, 0);
  const previousWindowRevenue = previousWindowSales.reduce((sum, sale) => sum + sale.total, 0);
  const revenueDeltaPercent = previousWindowRevenue > 0
    ? ((currentWindowRevenue - previousWindowRevenue) / previousWindowRevenue) * 100
    : null;

  function escapeHtml(value: string) {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function printReport() {
    const reportLabel = periodLabel;
    const cashierLabel = selectedCashier === "all" ? "All Cashiers" : (staffNameById.get(selectedCashier) ?? selectedCashier);
    const popup = window.open("", "_blank", "noopener,noreferrer,width=960,height=760");
    if (!popup) {
      toast.error("The report window was blocked. Allow popups and try again.");
      return;
    }

    const rows = sorted.map((sale) => {
      const items = sale.items.map((item) => `${item.qty}x ${escapeHtml(item.menuItem.name)}`).join(", ");
      return `
        <tr>
          <td>${escapeHtml(fmtDate(sale.timestamp))} ${escapeHtml(fmtTime(sale.timestamp))}</td>
          <td>${escapeHtml(sale.tabName)}</td>
          <td>${escapeHtml(staffNameById.get(sale.staffId) ?? sale.staffId)}</td>
          <td>${escapeHtml(sale.paymentMethod)}</td>
          <td>${escapeHtml(items)}</td>
          <td style="text-align:right">${escapeHtml(fmt(sale.total, currency))}</td>
        </tr>
      `;
    }).join("");

    popup.document.write(`
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Sales Report</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            h1 { margin: 0 0 6px; }
            .meta { color: #444; margin-bottom: 18px; font-size: 14px; }
            .summary { display: flex; gap: 18px; margin-bottom: 18px; font-size: 14px; }
            .card { border: 1px solid #ddd; border-radius: 8px; padding: 10px 12px; min-width: 140px; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #ddd; padding: 8px; font-size: 12px; vertical-align: top; }
            th { background: #f7f7f7; text-align: left; }
          </style>
        </head>
        <body>
          <h1>Sales Report</h1>
          <p class="meta">Period: ${escapeHtml(reportLabel)} | Cashier: ${escapeHtml(cashierLabel)} | Generated: ${escapeHtml(fmtDate(new Date()))} ${escapeHtml(fmtTime(new Date()))}</p>
          <div class="summary">
            <div class="card"><strong>Revenue</strong><br/>${escapeHtml(fmt(totalRevenue, currency))}</div>
            <div class="card"><strong>Transactions</strong><br/>${filtered.length}</div>
            <div class="card"><strong>Items Sold</strong><br/>${totalItems}</div>
            <div class="card"><strong>VAT</strong><br/>${escapeHtml(fmt(totalTax, currency))}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Tab</th>
                <th>Cashier</th>
                <th>Method</th>
                <th>Items</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${rows || '<tr><td colspan="6" style="text-align:center">No transactions in this period.</td></tr>'}
            </tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    popup.document.close();
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div><h2 className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Sales</h2><p className="text-xs text-muted-foreground">{filtered.length} transactions · {periodLabel}</p></div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-popover px-1 py-1">
            <button onClick={() => setFilterMode("daily")} className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${filterMode === "daily" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/10"}`}>Daily</button>
            <button onClick={() => setFilterMode("monthly")} className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${filterMode === "monthly" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/10"}`}>Monthly</button>
          </div>
          <div className="relative">
            <select
              aria-label="Report period"
              value={filterMode === "daily" ? selectedDate : selectedMonth}
              onChange={(e) => {
                const next = e.target.value;
                if (filterMode === "daily") setSelectedDate(next);
                else setSelectedMonth(next);
              }}
              className="appearance-none rounded-lg bg-popover border border-border pl-3 pr-8 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50 cursor-pointer"
            >
              {filterMode === "daily"
                ? <>
                    <option value="all">All Days</option>
                    {allDates.map((d) => <option key={d} value={d}>{labelDate(d)}</option>)}
                  </>
                : <>
                    <option value="all">All Months</option>
                    {allMonths.map((m) => <option key={m} value={m}>{labelMonth(m)}</option>)}
                  </>}
            </select>
            <ChevronDown size={13} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          </div>
          <div className="relative">
            <select
              aria-label="Cashier filter"
              value={selectedCashier}
              onChange={(e) => setSelectedCashier(e.target.value)}
              className="appearance-none rounded-lg bg-popover border border-border pl-3 pr-8 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50 cursor-pointer"
            >
              <option value="all">All Users</option>
              {cashierOptions.map((cashier) => <option key={cashier.id} value={cashier.id}>{cashier.name}</option>)}
            </select>
            <ChevronDown size={13} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          </div>
          <button onClick={printReport} className="rounded-lg border border-border px-3 py-2 text-xs text-foreground hover:bg-white/5 flex items-center gap-1.5">
            <Printer size={12} />
            Print Report
          </button>
        </div>
      </div>
      <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <label className="text-xs text-muted-foreground">Report granularity
          <select aria-label="Report granularity" value={filterMode} onChange={(e) => setFilterMode(e.target.value as "daily" | "monthly")} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground">
            <option value="daily">Daily</option>
            <option value="monthly">Monthly</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Range from
          <input aria-label="Range from" type="date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground" />
        </label>
        <label className="text-xs text-muted-foreground">Range to
          <input aria-label="Range to" type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground" />
        </label>
        <label className="text-xs text-muted-foreground">Search table name
          <input aria-label="Search table name" value={tableSearch} onChange={(e) => setTableSearch(e.target.value)} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground" />
        </label>
        <label className="text-xs text-muted-foreground">Sales scope filter
          <select aria-label="Sales scope filter" value={salesScope} onChange={(e) => setSalesScope(e.target.value as "all" | "negative-only")} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground">
            <option value="all">All sales</option>
            <option value="negative-only">Negative only</option>
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Quick profit filter
          <select aria-label="Quick profit filter" value={quickFilter} onChange={(e) => setQuickFilter(e.target.value as typeof quickFilter)} className="mt-1 w-full rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground">
            <option value="none">None</option>
            <option value="this-month">This month</option>
            <option value="this-year">This year</option>
            <option value="last-7">Last 7 days</option>
            <option value="last-30">Last 30 days</option>
            <option value="last-90">Last 90 days</option>
            <option value="this-week">This week</option>
            <option value="previous-week">Previous week</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-1">
          <button type="button" onClick={() => setQuickFilter("last-7")} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">Preset Last 7 Days</button>
          <button type="button" onClick={() => setQuickFilter("this-week")} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">Preset This Week</button>
          <button type="button" onClick={() => setQuickFilter("previous-week")} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">Preset Previous Week</button>
          <button type="button" onClick={() => { setQuickFilter("none"); setRangeFrom(""); setRangeTo(""); }} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">Clear preset filter</button>
        </div>
        <div className="flex items-end justify-between gap-2">
          <p className="text-xs text-muted-foreground">Negative: {negativeSalesCount}</p>
          <button type="button" onClick={() => setSalesScope("negative-only")} className="rounded-lg border border-border px-2.5 py-2 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors">Switch to Negative Sales Only</button>
        </div>
      </div>
      {effectiveRangeActive && (
        <div className="mb-5 rounded-xl border border-border bg-card/30 p-4">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>
            Window Comparison ({selectedCashier === "all" ? "All Cashiers" : (staffNameById.get(selectedCashier) ?? selectedCashier)})
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg bg-white/5 border border-border/60 px-3 py-2">
              <p className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Current</p>
              <p className="font-semibold" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(currentWindowRevenue, currency)}</p>
              <p className="text-xs text-muted-foreground">{periodLabel} · {currentWindowSales.length} tx</p>
            </div>
            <div className="rounded-lg bg-white/5 border border-border/60 px-3 py-2">
              <p className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Previous</p>
              <p className="font-semibold" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(previousWindowRevenue, currency)}</p>
              <p className="text-xs text-muted-foreground">{previousRangeLabel || "No previous window"} · {previousWindowSales.length} tx</p>
            </div>
            <div className="rounded-lg bg-white/5 border border-border/60 px-3 py-2">
              <p className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Revenue Delta</p>
              <p className={`font-semibold ${revenueDeltaPercent === null ? "text-muted-foreground" : revenueDeltaPercent >= 0 ? "text-green-400" : "text-red-400"}`} style={{ fontFamily: "'DM Mono', monospace" }}>
                {revenueDeltaPercent === null ? "N/A" : `${revenueDeltaPercent >= 0 ? "+" : ""}${revenueDeltaPercent.toFixed(1)}%`}
              </p>
              <p className="text-xs text-muted-foreground">Current vs previous equal window</p>
            </div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-5">
        {[
          { label: "Gross Sales", value: fmt(totalRevenue, currency), icon: TrendingUp, color: "text-primary" },
          { label: "Net Sales", value: fmt(totalNetSales, currency), icon: BarChart2, color: "text-blue-400" },
          { label: "COGS", value: fmt(totalCogs, currency), icon: Package, color: "text-amber-400" },
          { label: "Gross Profit", value: fmt(grossProfit, currency), icon: Wallet, color: grossProfit >= 0 ? "text-green-400" : "text-red-400" },
          { label: "Gross Margin", value: `${grossMargin.toFixed(1)}%`, icon: Percent, color: grossMargin >= 0 ? "text-green-400" : "text-red-400" },
          { label: "Avg Ticket", value: fmt(avgTicket, currency), icon: Receipt, color: "text-cyan-400" },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} className="rounded-xl border border-border bg-card/40 px-4 py-3"><div className="flex items-center gap-1.5 mb-1"><Icon size={12} className={color} /><span className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>{label}</span></div><p className={`text-lg sm:text-xl font-bold tabular-nums leading-tight ${color}`} style={{ fontFamily: "'DM Mono', monospace" }}>{value}</p></div>
        ))}
      </div>
      <div className="rounded-xl border border-border bg-card/30 p-4 mb-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>{trendLabel} Trend (Daily)</p>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-popover px-1 py-1">
              {[{ id: "gross-profit", label: "Gross Profit" }, { id: "net-sales", label: "Net Sales" }, { id: "cogs", label: "COGS" }].map((metric) => (
                <button
                  key={metric.id}
                  type="button"
                  aria-label={`Trend metric ${metric.label}`}
                  onClick={() => setTrendMetric(metric.id as "gross-profit" | "net-sales" | "cogs")}
                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-all ${trendMetric === metric.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-white/10"}`}
                  style={{ fontFamily: "'DM Mono', monospace" }}
                >
                  {metric.label}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Days plotted: {dailyMetricTrend.length}</p>
        </div>
        {dailyMetricTrend.length === 0 ? <p className="text-xs text-muted-foreground">No daily trend data in this filter.</p> : (
          <div className="space-y-2">
            <svg viewBox="0 0 660 160" role="img" aria-label={`${trendLabel} trend chart`} className="w-full h-44 rounded-lg bg-white/3 border border-border/60 p-2">
              <line x1={20} y1={trendBaselineY} x2={640} y2={trendBaselineY} stroke="rgba(255,255,255,0.25)" strokeWidth="1" />
              {dailyMetricTrend.map((point, index) => {
                const x = 24 + (index * trendStep) + (trendStep * 0.15);
                const barWidth = Math.max(8, trendStep * 0.7);
                const y = Math.min(trendY(point.value), trendBaselineY);
                const barHeight = Math.max(2, Math.abs(trendY(point.value) - trendBaselineY));
                return (
                  <g key={point.day}>
                    <rect x={x} y={y} width={barWidth} height={barHeight} rx={3} fill={point.value >= 0 ? "rgba(74, 222, 128, 0.85)" : "rgba(248, 113, 113, 0.85)"} />
                    <text x={x + (barWidth / 2)} y={145} textAnchor="middle" fill="rgba(255,255,255,0.65)" fontSize="9">{point.day.slice(5)}</text>
                  </g>
                );
              })}
            </svg>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
              {dailyMetricTrend.slice(-6).map((point) => (
                <div key={`trend-${point.day}`} className="flex items-center justify-between rounded-md border border-border/60 bg-white/3 px-2 py-1">
                  <span className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{point.day}</span>
                  <span className={`text-[10px] font-semibold ${point.value >= 0 ? "text-green-400" : "text-red-400"}`} style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(point.value, currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-5">
        <div className="lg:col-span-3 rounded-xl border border-border bg-card/30 p-4 min-w-0">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Fast-Moving Products</p>
          {topItems.length === 0 ? <p className="text-xs text-muted-foreground">No data.</p> : (
            <div className="space-y-2">
              <svg viewBox="0 0 340 170" role="img" aria-label="Fast moving products graph" className="w-full h-44 rounded-lg bg-white/3 border border-border/60 p-2">
                {topItems.map((item, i) => {
                  const barHeight = (item.qty / maxTopItemQty) * 120;
                  const x = 14 + (i * 64);
                  const y = 145 - barHeight;
                  return (
                    <g key={`${item.name}-${i}`}>
                      <rect x={x} y={y} width={44} height={barHeight} rx={4} fill="rgba(240,230,211,0.85)" />
                      <text x={x + 22} y={160} textAnchor="middle" fill="#f0e6d3" fontSize="9">{item.name.slice(0, 8)}</text>
                      <text x={x + 22} y={Math.max(14, y - 4)} textAnchor="middle" fill="rgba(255,255,255,0.85)" fontSize="9">{item.qty}</text>
                    </g>
                  );
                })}
              </svg>
              {topItems.map((item, i) => (
                <div key={`${item.name}-${i}`} className="flex items-center gap-2"><span className="text-xs text-muted-foreground w-4 text-right" style={{ fontFamily: "'DM Mono', monospace" }}>{i + 1}</span><div className="flex-1"><div className="flex justify-between mb-0.5"><span className="text-xs font-medium">{item.name}</span><span className="text-xs text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{item.qty}×</span></div><div className="h-1 rounded-full bg-white/5"><div className="h-full rounded-full bg-primary/60" style={{ width: `${(item.qty / maxTopItemQty) * 100}%` }} /></div></div></div>
              ))}
            </div>
          )}
        </div>
        <div className="lg:col-span-2 rounded-xl border border-border bg-card/30 p-4 min-w-0">
          <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>By Method</p>
          {Object.entries(payBreak).length === 0 ? <p className="text-xs text-muted-foreground">No data.</p> : Object.entries(payBreak).sort(([,a],[,b]) => b-a).map(([m, amount]) => <div key={m} className="flex justify-between items-center mb-1.5"><span className="text-xs text-muted-foreground truncate">{m}</span><span className="text-xs font-semibold" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(amount, currency)}</span></div>)}
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>Transactions</p>
      {sorted.length === 0 ? <div className="rounded-xl border border-border bg-card/20 p-8 text-center"><BarChart2 size={28} className="text-muted-foreground/20 mx-auto mb-2" /><p className="text-sm text-muted-foreground">No transactions.</p></div> : (
        <div className="space-y-1.5">
          {sorted.map((sale, index) => {
            const saleKey = `${sale.id}-${sale.timestamp.toISOString()}-${index}`;

            return (
            <div key={saleKey} className="rounded-xl border border-border bg-card/30 overflow-hidden">
              <button onClick={() => setExpandedKey(expandedKey === saleKey ? null : saleKey)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-white/3 transition-colors text-left">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap"><p className="text-sm font-semibold">{sale.tabName}</p><span className="text-[10px] text-muted-foreground bg-white/5 rounded px-1.5 py-0.5">{sale.paymentMethod}</span>{sale.prepaid && <span className="text-[10px] text-green-400 bg-green-400/10 rounded px-1.5 py-0.5">Pre-paid</span>}</div>
                  <p className="text-xs text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{fmtDate(sale.timestamp)} · {fmtTime(sale.timestamp)} · {staffNameById.get(sale.staffId) ?? sale.staffId}</p>
                </div>
                <div className="text-right shrink-0"><p className="text-sm font-bold" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(sale.total, currency)}</p><p className="text-[10px] text-muted-foreground">{sale.items.reduce((q,i)=>q+i.qty,0)} items</p></div>
                <ChevronDown size={14} className={`text-muted-foreground transition-transform shrink-0 ${expandedKey === saleKey ? "rotate-180" : ""}`} />
              </button>
              {expandedKey === saleKey && <div className="px-4 pb-3 border-t border-border/50 pt-2 space-y-1">{sale.items.map((o,i) => <div key={i} className="flex justify-between text-xs text-muted-foreground"><span>{o.qty}× {o.menuItem.name}</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(o.menuItem.price*o.qty, currency)}</span></div>)}{sale.tax > 0 && <div className="flex justify-between text-xs text-muted-foreground border-t border-border/30 pt-1"><span>VAT</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(sale.tax, currency)}</span></div>}{sale.change != null && <div className="flex justify-between text-xs text-green-400 pt-0.5"><span>Change given</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{currency.symbol}{sale.change.toFixed(2)}</span></div>}</div>}
            </div>
          );})}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN PANEL
// ─────────────────────────────────────────────────────────────────────────────

export function AdminPanel({ tenant, currentStaffId, onTenantChange, onCredentialsUpdate, onBack }: { tenant: Tenant; currentStaffId: string; onTenantChange: (t: Tenant) => void; onCredentialsUpdate: (patch: { loginEmail?: string; password?: string; staffId: string; pin?: string; }) => Promise<void>; onBack: () => void; }) {
  const [section, setSection] = useState<AdminSection>("products");
  const [editingProduct, setEditingProduct] = useState<MenuItem | null>(null);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [showReceiveStock, setShowReceiveStock] = useState(false);
  const [expandedStockMovementId, setExpandedStockMovementId] = useState<string | null>(null);
  const [stockHistoryRange, setStockHistoryRange] = useState<"today" | "7d" | "all">("all");
  const [stockHistoryQuery, setStockHistoryQuery] = useState("");
  const [stockSearch, setStockSearch] = useState("");
  const [stockSession, setStockSession] = useState<Record<string, { received: number; damaged: number; newPrice?: number; unitCost?: number; currencyCode?: string; batchNo?: string; expiryDate?: string }>>({});
  const [receiptId, setReceiptId] = useState("");
  const [receiptSupplier, setReceiptSupplier] = useState("");
  const [receiptReference, setReceiptReference] = useState("");
  const [receiveError, setReceiveError] = useState("");
  const [bizSaved, setBizSaved] = useState(false);
  const [productSaving, setProductSaving] = useState(false);
  const [productSaved, setProductSaved] = useState(false);
  const [stockSaving, setStockSaving] = useState(false);
  const [stockSaved, setStockSaved] = useState(false);
  const [newCatName, setNewCatName] = useState(""); const [newPayName, setNewPayName] = useState(""); const [newPayIcon, setNewPayIcon] = useState("card");
  const [newStaffName, setNewStaffName] = useState(""); const [newStaffPin, setNewStaffPin] = useState(""); const [newStaffRole, setNewStaffRole] = useState<StaffMember["role"]>("bartender");
  const [pinEditId, setPinEditId] = useState<string | null>(null); const [pinEditValue, setPinEditValue] = useState("");
  const [newCustName, setNewCustName] = useState(""); const [newCustEmail, setNewCustEmail] = useState(""); const [newCustPhone, setNewCustPhone] = useState(""); const [editingCust, setEditingCust] = useState<Customer | null>(null);
  const [editingBalanceCustomerId, setEditingBalanceCustomerId] = useState<string | null>(null);
  const [editingBalanceInput, setEditingBalanceInput] = useState("");
  const [clearingCreditId, setClearingCreditId] = useState<string | null>(null);
  const [clearCreditInput, setClearCreditInput] = useState("");
  const [newPrinterName, setNewPrinterName] = useState("");
  const [newPrinterConnection, setNewPrinterConnection] = useState<HardwareDevice["connection"]>("usb");
  const [newPrinterTarget, setNewPrinterTarget] = useState("");
  const [newScannerName, setNewScannerName] = useState("");
  const [newScannerConnection, setNewScannerConnection] = useState<HardwareDevice["connection"]>("usb");
  const [newScannerTarget, setNewScannerTarget] = useState("");
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [printerMessage, setPrinterMessage] = useState("");
  const [loginEmailForm, setLoginEmailForm] = useState(tenant.email);
  const [newLoginPassword, setNewLoginPassword] = useState("");
  const [confirmLoginPassword, setConfirmLoginPassword] = useState("");
  const [myPinForm, setMyPinForm] = useState("");
  const [credentialsSaving, setCredentialsSaving] = useState(false);
  const [credentialsError, setCredentialsError] = useState("");
  const [credentialsSaved, setCredentialsSaved] = useState("");
  const logoRef = useRef<HTMLInputElement>(null);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [pictureNote, setPictureNote] = useState("");
  const [pictureSource, setPictureSource] = useState<string | null>(null);
  const [pictureCut, setPictureCut] = useState(false);

  const { config, businessInfo, menu } = tenant;
  const currentStaff = tenant.staff.find((s) => s.id === currentStaffId) ?? null;
  const currentPermissions = currentStaff?.permissions ?? defaultPermissionsForRole(currentStaff?.role ?? "bartender");
  const emptyProduct = (): MenuItem => ({ id: uid(), name: "", category: config.categories.find((c) => c.enabled)?.name ?? "Cocktails", price: 0, cost: 0, description: "", stock: -1, currencyCode: config.defaultCurrencyCode, image: null });
  const [productForm, setProductForm] = useState<MenuItem>(emptyProduct());
  const [bizForm, setBizForm] = useState<BusinessInfo>({ ...businessInfo });

  const update = useCallback((patch: Partial<Tenant>) => onTenantChange({ ...tenant, ...patch }), [tenant, onTenantChange]);
  const updateConfig = useCallback((cfg: Partial<TenantConfig>) => update({ config: { ...config, ...cfg } }), [config, update]);

  useEffect(() => {
    setBizForm({ ...businessInfo });
  }, [businessInfo]);

  useEffect(() => {
    setLoginEmailForm(tenant.email);
  }, [tenant.email]);

  useEffect(() => {
    setMyPinForm(currentStaff?.pin ?? "");
  }, [currentStaff?.pin]);

  function resetPicture() {
    setPictureBusy(false);
    setPictureNote("");
    setPictureSource(null);
    setPictureCut(false);
  }

  async function importProductPicture(file: File) {
    setPictureBusy(true);
    setPictureNote("");
    try {
      const result = await prepareProductImage(file);
      setPictureSource(result.original);
      setPictureCut(result.cut);
      setProductForm((current) => ({ ...current, image: result.image }));
      setPictureNote(result.note);
    } catch (error: unknown) {
      setPictureNote(error instanceof Error ? error.message : "That picture could not be used.");
    } finally {
      setPictureBusy(false);
    }
  }

  async function removeProductBackground() {
    const source = pictureSource ?? productForm.image;
    if (!source || pictureBusy) return;
    setPictureBusy(true);
    setPictureNote("");
    try {
      const result = await prepareProductImage(source, { cut: true });
      setPictureSource(result.original);
      setPictureCut(result.cut);
      setProductForm((current) => ({ ...current, image: result.image }));
      setPictureNote(result.note);
    } catch (error: unknown) {
      setPictureNote(error instanceof Error ? error.message : "The background could not be removed.");
    } finally {
      setPictureBusy(false);
    }
  }

  function keepProductBackground() {
    if (!pictureSource) return;
    setProductForm((current) => ({ ...current, image: pictureSource }));
    setPictureCut(false);
    setPictureNote("Background kept.");
  }

  function clearProductPicture() {
    setProductForm((current) => ({ ...current, image: null }));
    resetPicture();
  }

  function saveProduct() {
    if (!productForm.name.trim() || productForm.price <= 0) return;
    if (productSaving) return;
    setProductSaving(true);
    setTimeout(() => {
      const newMenu = editingProduct ? menu.map((m) => m.id === editingProduct.id ? productForm : m) : [...menu, { ...productForm, id: uid() }];
      update({ menu: newMenu }); setEditingProduct(null); setProductForm(emptyProduct()); setShowAddProductModal(false); resetPicture();
      setProductSaving(false);
      setProductSaved(true);
      setTimeout(() => setProductSaved(false), 2000);
    }, 350);
  }

  function startBalanceEdit(customerId: string) {
    const customer = tenant.customers.find((c) => c.id === customerId);
    if (!customer) return;
    setClearingCreditId(null);
    setClearCreditInput("");
    setEditingBalanceCustomerId(customerId);
    setEditingBalanceInput((customer.creditBalance ?? 0).toFixed(2));
  }

  function startCreditClear(customerId: string) {
    setEditingBalanceCustomerId(null);
    setEditingBalanceInput("");
    setClearingCreditId(customerId);
    setClearCreditInput("");
  }

  function applyCreditClear(customerId: string) {
    const customer = tenant.customers.find((c) => c.id === customerId);
    const amount = Number.parseFloat(clearCreditInput.trim());
    if (!customer || !Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) return;
    const next = creditAfterClear(customer.creditBalance ?? 0, amount);
    update({ customers: tenant.customers.map((c) => c.id === customerId ? { ...c, creditBalance: next } : c) });
    setClearingCreditId(null);
    setClearCreditInput("");
  }

  function cancelBalanceEdit() {
    setEditingBalanceCustomerId(null);
    setEditingBalanceInput("");
  }

  function saveBalanceEdit(customerId: string) {
    const nextBalance = Number.parseFloat(editingBalanceInput.trim());
    if (!Number.isFinite(nextBalance)) return;
    update({ customers: tenant.customers.map((c) => c.id === customerId ? { ...c, creditBalance: roundMoney(nextBalance) } : c) });
    cancelBalanceEdit();
  }

  function openReceiveStockSession() {
    const sessionRows: Record<string, { received: number; damaged: number; newPrice?: number; unitCost?: number; currencyCode?: string; batchNo?: string; expiryDate?: string }> = {};
    menu.forEach((item) => {
      if (item.stock !== -1) {
        sessionRows[item.id] = { received: 0, damaged: 0, unitCost: item.cost ?? 0, newPrice: item.price, currencyCode: item.currencyCode ?? config.defaultCurrencyCode, batchNo: "", expiryDate: "" };
      }
    });
    setReceiptId(uid());
    setReceiptSupplier("");
    setReceiptReference("");
    setReceiveError("");
    setStockSession(sessionRows);
    setShowReceiveStock(true);
  }

  function applyReceiveStockSession() {
    if (stockSaving) return;
    setStockSaving(true);
    setTimeout(() => {
      const posted = postReceipt(
        menu.map((item) => ({ id: item.id, name: item.name, stock: item.stock, price: item.price, cost: item.cost, currencyCode: item.currencyCode })),
        {
          id: receiptId || uid(),
          timestamp: new Date().toISOString(),
          staffId: currentStaffId,
          staffName: currentStaff?.name ?? "Unknown",
          supplier: receiptSupplier,
          reference: receiptReference,
          lines: menu.filter((item) => item.stock !== -1).map((item) => {
            const row = stockSession[item.id] ?? { received: 0, damaged: 0 };
            return { itemId: item.id, received: row.received, damaged: row.damaged, unitCost: row.unitCost, sellingPrice: row.newPrice, currencyCode: row.currencyCode, batchNo: row.batchNo, expiryDate: row.expiryDate };
          }),
        },
        (config.stockMovements ?? []) as never,
      );
      if ("error" in posted) {
        setReceiveError(posted.error);
        setStockSaving(false);
        return;
      }
      if (posted.duplicate) {
        setShowReceiveStock(false);
        setStockSession({});
        setStockSaving(false);
        return;
      }
      const postedMenu = new Map(posted.menu.map((item) => [item.id, item]));
      const nextMenu = menu.map((item) => {
        const next = postedMenu.get(item.id);
        if (!next) return item;
        return { ...item, stock: next.stock, price: next.price, cost: next.cost, currencyCode: next.currencyCode };
      });

      update({
        menu: nextMenu,
        config: {
          ...config,
          stockMovements: posted.history as StockMovementRecord[],
        },
      });
      setShowReceiveStock(false);
      setStockSession({});
      setStockSaving(false);
      setStockSaved(true);
      setTimeout(() => setStockSaved(false), 2000);
    }, 350);
  }

  function exportStockSessionCsv() {
    const rows = menu
      .filter((item) => item.stock !== -1)
      .map((item) => {
        const row = stockSession[item.id] ?? { received: 0, damaged: 0 };
        const received = Number.isFinite(row.received) ? Math.max(0, row.received) : 0;
        const damaged = Number.isFinite(row.damaged) ? Math.max(0, row.damaged) : 0;
        const net = received - damaged;
        if (net === 0) return null;
        return {
          product: item.name,
          currentStock: item.stock,
          received,
          damaged,
          net,
          nextStock: item.stock + net,
        };
      })
      .filter((row): row is { product: string; currentStock: number; received: number; damaged: number; net: number; nextStock: number } => row !== null);

    if (rows.length === 0) return;

    const escapeCsvValue = (value: string | number) => {
      const str = String(value);
      if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
      return str;
    };

    const lines = [
      ["Date", new Date().toISOString()],
      ["Staff", currentStaff?.name ?? "Unknown"],
      ["Total Received", stockSessionTotals.received],
      ["Total Damaged", stockSessionTotals.damaged],
      ["Net", stockSessionNet],
      [""],
      ["Product", "Current Stock", "Received", "Damaged", "Net", "Next Stock"],
      ...rows.map((row) => [row.product, row.currentStock, row.received, row.damaged, row.net, row.nextStock]),
    ]
      .map((line) => line.map((cell) => escapeCsvValue(cell as string | number)).join(","))
      .join("\n");

    const blob = new Blob([lines], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-session-${dateKey(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const logo = ev.target?.result as string;
      setBizForm((current) => {
        const next = { ...current, logo };
        update({ businessInfo: next });
        return next;
      });
      e.target.value = "";
    };
    reader.readAsDataURL(file);
  }

  function saveBusinessInfo() {
    const trimmedName = bizForm.name.trim();
    if (!trimmedName) return;
    const next = { ...bizForm, name: trimmedName };
    setBizForm(next);
    update({ businessInfo: next });
    setBizSaved(true);
    setTimeout(() => setBizSaved(false), 2000);
  }

  async function saveCredentials() {
    if (!currentStaff) return;
    const trimmedLoginEmail = loginEmailForm.trim().toLowerCase();
    const trimmedPassword = newLoginPassword.trim();
    const pinChanged = myPinForm !== currentStaff.pin;
    const loginEmailChanged = currentStaff.role === "owner" && trimmedLoginEmail !== tenant.email;
    const passwordChanged = currentStaff.role === "owner" && trimmedPassword.length > 0;

    setCredentialsError("");
    setCredentialsSaved("");

    if (!pinChanged && !loginEmailChanged && !passwordChanged) {
      setCredentialsError("No credential changes to save.");
      return;
    }

    if (pinChanged && !/^\d{4}$/.test(myPinForm)) {
      setCredentialsError("PIN must be exactly 4 digits.");
      return;
    }

    if (loginEmailChanged && !trimmedLoginEmail) {
      setCredentialsError("Login email is required.");
      return;
    }

    if (passwordChanged && trimmedPassword.length < 6) {
      setCredentialsError("Password must be at least 6 characters.");
      return;
    }

    if (passwordChanged && trimmedPassword !== confirmLoginPassword.trim()) {
      setCredentialsError("Password confirmation does not match.");
      return;
    }

    setCredentialsSaving(true);
    try {
      await onCredentialsUpdate({
        staffId: currentStaff.id,
        pin: pinChanged ? myPinForm : undefined,
        loginEmail: loginEmailChanged ? trimmedLoginEmail : undefined,
        password: passwordChanged ? trimmedPassword : undefined,
      });
      setNewLoginPassword("");
      setConfirmLoginPassword("");
      setCredentialsSaved("Access credentials updated.");
    } catch (e: unknown) {
      setCredentialsError(e instanceof Error ? e.message : "Failed to update credentials.");
    } finally {
      setCredentialsSaving(false);
    }
  }

  const printers = config.printers ?? [];
  const scanners = config.scanners ?? [];
  const enabledCats = config.categories.filter((c) => c.enabled).map((c) => c.name);
  const permissionLabels: Array<{ key: StaffPermissionKey; label: string }> = [
    { key: "adminAccess", label: "Admin Access" },
    { key: "editProducts", label: "Edit Products" },
    { key: "editCategories", label: "Edit Categories" },
    { key: "editPayments", label: "Edit Payments" },
    { key: "editCurrencies", label: "Edit Currencies" },
    { key: "editVat", label: "Edit VAT" },
    { key: "editBusiness", label: "Edit Business Info" },
    { key: "manageStaff", label: "Manage Staff" },
    { key: "manageCustomers", label: "Manage Customers" },
    { key: "viewSales", label: "View Sales" },
    { key: "manageSystem", label: "System Settings" },
    { key: "openTabs", label: "Open/Close Tabs" },
    { key: "editOrders", label: "Add/Edit Orders" },
    { key: "chargeTabs", label: "Charge Tabs" },
    { key: "useClientDisplay", label: "Client Display" },
  ];

  const navItems: { id: AdminSection; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
    { id: "products", label: "Products", icon: Package }, { id: "categories", label: "Categories", icon: Tag },
    { id: "payment-methods", label: "Payments", icon: CreditCard }, { id: "currencies", label: "Currencies", icon: Globe },
    { id: "vat", label: "VAT", icon: Percent }, { id: "business", label: "Business", icon: Store },
    { id: "staff", label: "Staff", icon: Shield }, { id: "customers", label: "Customers", icon: UserCheck },
    { id: "sales", label: "Sales", icon: BarChart2 }, { id: "system", label: "System", icon: Info },
  ];

  const sectionAllowed: Record<AdminSection, boolean> = {
    products: currentPermissions.editProducts,
    categories: currentPermissions.editCategories,
    "payment-methods": currentPermissions.editPayments,
    currencies: currentPermissions.editCurrencies,
    vat: currentPermissions.editVat,
    business: currentPermissions.editBusiness,
    staff: currentPermissions.manageStaff,
    customers: currentPermissions.manageCustomers,
    sales: currentPermissions.viewSales,
    system: currentPermissions.manageSystem,
  };

  const allowedNavItems = navItems.filter((item) => sectionAllowed[item.id]);
  const stockSessionTotals = menu
    .filter((item) => item.stock !== -1)
    .reduce(
      (totals, item) => {
        const row = stockSession[item.id] ?? { received: 0, damaged: 0 };
        return {
          received: totals.received + (Number.isFinite(row.received) ? row.received : 0),
          damaged: totals.damaged + (Number.isFinite(row.damaged) ? row.damaged : 0),
        };
      },
      { received: 0, damaged: 0 },
    );
  const stockSessionNet = stockSessionTotals.received - stockSessionTotals.damaged;
  const hasStockSessionChanges = stockSessionTotals.received > 0 || stockSessionTotals.damaged > 0;
  const stockMovements = config.stockMovements ?? [];
  const historyQuery = stockHistoryQuery.trim().toLowerCase();
  const filteredStockMovements = stockMovements.filter((entry) => {
    const entryTs = new Date(entry.timestamp).getTime();
    if (Number.isNaN(entryTs)) return stockHistoryRange === "all";
    const entryDay = businessDateKey(new Date(entry.timestamp));
    const todayKey = businessDateKey(new Date());
    if (stockHistoryRange === "today") return entryDay === todayKey;
    if (stockHistoryRange === "7d") return entryDay >= shiftKey(todayKey, -6) && entryDay <= todayKey;
    return true;
  }).filter((entry) => {
    if (!historyQuery) return true;
    if (entry.staffName.toLowerCase().includes(historyQuery)) return true;
    if ((entry.supplier ?? "").toLowerCase().includes(historyQuery)) return true;
    if ((entry.reference ?? "").toLowerCase().includes(historyQuery)) return true;
    return entry.lines.some((line) => line.itemName.toLowerCase().includes(historyQuery));
  }).sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));

  useEffect(() => {
    if (!sectionAllowed[section]) {
      setSection(allowedNavItems[0]?.id ?? "system");
    }
  }, [section, allowedNavItems, sectionAllowed]);

  if (!currentPermissions.adminAccess) {
    return (
      <div className="h-screen w-screen flex flex-col bg-background text-foreground" style={{ fontFamily: "'Barlow', sans-serif" }}>
        <header className="flex items-center justify-between px-6 py-3 border-b border-border bg-card/60 shrink-0">
          <div className="flex items-center gap-3">
            <TenantBrandMark businessInfo={tenant.businessInfo} size="sm" />
            <span className="hidden sm:block text-sm font-bold tracking-wide" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tenant.businessInfo.name.toUpperCase()}</span>
            <span className="text-muted-foreground/30 hidden sm:block">|</span>
            <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft size={15} /> POS</button>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded border text-muted-foreground border-border" style={{ fontFamily: "'DM Mono', monospace" }}>ACCESS CONTROL</span>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md rounded-xl border border-border bg-card/30 p-6 text-center">
            <Shield size={22} className="text-primary mx-auto mb-3" />
            <h2 className="text-lg font-bold mb-2" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Admin Access Restricted</h2>
            <p className="text-sm text-muted-foreground">Only staff with admin permission can open company settings.</p>
          </div>
        </div>
      </div>
    );
  }

  const pictureField = (
    <div className="sm:col-span-2">
      <label className="text-xs text-muted-foreground mb-1 block">Picture</label>
      <div className="flex items-center gap-3">
        <div className="h-28 w-28 shrink-0 rounded-xl border border-border overflow-hidden flex items-center justify-center" style={{ backgroundColor: "#1a1512", backgroundImage: "linear-gradient(45deg, rgba(255,255,255,0.07) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.07) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.07) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.07) 75%)", backgroundSize: "16px 16px", backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0" }}>
          {productForm.image ? <img src={productForm.image} alt="" className="h-full w-full object-contain drop-shadow-[0_8px_10px_rgba(0,0,0,0.45)]" /> : <Upload size={16} className="text-muted-foreground" />}
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <label className={`rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-white/5 ${pictureBusy ? "opacity-40 pointer-events-none" : "cursor-pointer"}`}>
            Import picture
            <input aria-label="Product picture" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={pictureBusy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importProductPicture(file); }} />
          </label>
          {productForm.image && pictureCut && <button type="button" onClick={keepProductBackground} disabled={pictureBusy} className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40">Keep background</button>}
          {productForm.image && !pictureCut && <button type="button" onClick={removeProductBackground} disabled={pictureBusy} className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40">Remove background</button>}
          {productForm.image && <button type="button" onClick={clearProductPicture} disabled={pictureBusy} className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-red-400 disabled:opacity-40">Remove picture</button>}
          <p className="text-[11px] text-muted-foreground">{pictureBusy ? "Preparing the picture…" : pictureNote}</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen flex flex-col bg-background text-foreground" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <header className="flex items-center justify-between px-6 py-3 border-b border-border bg-card/60 shrink-0">
        <div className="flex items-center gap-3">
          <TenantBrandMark businessInfo={tenant.businessInfo} size="sm" />
          <span className="hidden sm:block text-sm font-bold tracking-wide" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tenant.businessInfo.name.toUpperCase()}</span>
          <span className="text-muted-foreground/30 hidden sm:block">|</span>
          <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft size={15} /> POS</button>
          <span className="text-muted-foreground/30">|</span>
          <span className="text-primary text-sm font-bold tracking-widest" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>ADMIN</span>
        </div>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded border text-muted-foreground border-border" style={{ fontFamily: "'DM Mono', monospace" }}>MANAGED ACCOUNT</span>
      </header>
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden min-h-0">
        <aside className="w-full md:w-44 md:shrink-0 border-b md:border-b-0 md:border-r border-border bg-card/30 flex flex-row md:flex-col py-2 md:py-3 gap-1 px-2 overflow-x-auto md:overflow-y-auto">
          {allowedNavItems.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => { setSection(id); setEditingProduct(null); setProductForm(emptyProduct()); resetPicture(); }} className={`shrink-0 flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${section === id ? "bg-primary/15 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground hover:bg-white/5 border border-transparent"}`}><Icon size={14} /> {label}</button>
          ))}
        </aside>
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 min-w-0">

          {section === "products" && (
            <div className="max-w-4xl">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{editingProduct ? "Edit Product" : "Products"}</h2>
                {!editingProduct && (
                  <div className="flex items-center gap-2">
                    <button onClick={openReceiveStockSession} className="flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 text-primary px-4 py-2 text-sm font-semibold hover:bg-primary/15">
                      <Package size={14} /> Receive Stock
                    </button>
                    <button onClick={() => { setProductForm(emptyProduct()); setEditingProduct(null); resetPicture(); setShowAddProductModal(true); }} className="flex items-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90"><Plus size={14} /> Add Product</button>
                  </div>
                )}
              </div>

              <Dialog open={showReceiveStock && !editingProduct} onOpenChange={(open) => { if (!open) { setShowReceiveStock(false); setStockSession({}); } }}>
                <DialogContent className="sm:max-w-3xl">
                  <DialogHeader>
                    <DialogTitle>Receive Stock Session</DialogTitle>
                    <DialogDescription>Received units update stock once. Unit cost is the purchase cost. Selling price changes only when you edit it.</DialogDescription>
                  </DialogHeader>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                    <input aria-label="Supplier" value={receiptSupplier} onChange={(e) => setReceiptSupplier(e.target.value)} placeholder="Supplier" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                    <input aria-label="Receipt reference" value={receiptReference} onChange={(e) => setReceiptReference(e.target.value)} placeholder="Reference, or leave blank" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                  </div>
                  {receiveError && <p className="text-sm text-red-300 mb-3">{receiveError}</p>}

                  <div className="mb-3">
                    <input
                      value={stockSearch}
                      onChange={(e) => setStockSearch(e.target.value)}
                      placeholder="Search products by name or category…"
                      className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50"
                    />
                  </div>

                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {menu.filter((item) => item.stock !== -1).filter((item) => {
                      const q = stockSearch.trim().toLowerCase();
                      if (!q) return true;
                      return item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q) || (item.description ?? "").toLowerCase().includes(q);
                    }).map((item) => {
                      const row = stockSession[item.id] ?? { received: 0, damaged: 0, unitCost: item.cost ?? 0, newPrice: item.price, currencyCode: item.currencyCode ?? config.defaultCurrencyCode, batchNo: "", expiryDate: "" };
                      const net = row.received - row.damaged;
                      return (
                        <div key={item.id} className="rounded-lg border border-border bg-card/30 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">{item.name}</p>
                              <p className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Current: {item.stock} · Price: {fmt(item.price, config.currencies.find((c) => c.code === (item.currencyCode ?? config.defaultCurrencyCode)) ?? defaultCurrency(config))}</p>
                            </div>
                            <span className={`text-xs text-right shrink-0 ${net > 0 ? "text-green-400" : net < 0 ? "text-red-400" : "text-muted-foreground"}`} style={{ fontFamily: "'DM Mono', monospace" }}>
                              Net: {net > 0 ? `+${net}` : net}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Received</label>
                              <input
                                type="number"
                                min="0"
                                aria-label={`${item.name} received`}
                                value={row.received || ""}
                                onChange={(e) => {
                                  const received = Math.max(0, parseInt(e.target.value || "0", 10) || 0);
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), received } }));
                                }}
                                placeholder="0"
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Damaged</label>
                              <input
                                type="number"
                                min="0"
                                value={row.damaged || ""}
                                onChange={(e) => {
                                  const damaged = Math.max(0, parseInt(e.target.value || "0", 10) || 0);
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), damaged } }));
                                }}
                                placeholder="0"
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Unit cost</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                aria-label={`${item.name} unit cost`}
                                value={row.unitCost ?? ""}
                                onChange={(e) => {
                                  const unitCost = Math.max(0, parseFloat(e.target.value || "0") || 0);
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), unitCost } }));
                                }}
                                placeholder="0.00"
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Selling price</label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.newPrice ?? ""}
                                onChange={(e) => {
                                  const newPrice = Math.max(0, parseFloat(e.target.value || "0") || 0);
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), newPrice } }));
                                }}
                                placeholder="0.00"
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Currency</label>
                              <select
                                value={row.currencyCode ?? config.defaultCurrencyCode}
                                onChange={(e) => {
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), currencyCode: e.target.value } }));
                                }}
                                className="w-full rounded-lg bg-popover border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              >
                                {config.currencies.filter((c) => c.enabled).map((c) => <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Batch No</label>
                              <input
                                type="text"
                                value={row.batchNo ?? ""}
                                onChange={(e) => {
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), batchNo: e.target.value } }));
                                }}
                                placeholder="BATCH-001"
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] text-muted-foreground mb-0.5 block">Expiry Date</label>
                              <input
                                type="date"
                                value={row.expiryDate ?? ""}
                                onChange={(e) => {
                                  setStockSession((prev) => ({ ...prev, [item.id]: { ...(prev[item.id] ?? { received: 0, damaged: 0 }), expiryDate: e.target.value } }));
                                }}
                                className="w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary/50"
                              />
                            </div>
                            <div className="col-span-2 md:col-span-6 flex items-end justify-end">
                              <button
                                onClick={() => { setEditingProduct(item); setProductForm({ ...item }); setShowReceiveStock(false); }}
                                className="flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/10 text-primary px-3 py-1.5 text-xs font-semibold hover:bg-primary/15 transition-colors"
                              >
                                <Edit2 size={12} /> Update
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-lg border border-border bg-card/30 px-3 py-2">
                    <div className="flex items-center justify-between text-xs" style={{ fontFamily: "'DM Mono', monospace" }}>
                      <span className="text-green-400">Received: +{stockSessionTotals.received}</span>
                      <span className="text-red-400">Damaged: -{stockSessionTotals.damaged}</span>
                      <span className={stockSessionNet > 0 ? "text-green-400" : stockSessionNet < 0 ? "text-red-400" : "text-muted-foreground"}>
                        Net: {stockSessionNet > 0 ? `+${stockSessionNet}` : stockSessionNet}
                      </span>
                    </div>
                  </div>

                  <DialogFooter>
                    <button
                      onClick={exportStockSessionCsv}
                      disabled={!hasStockSessionChanges}
                      className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Export CSV
                    </button>
                    <button onClick={() => { setShowReceiveStock(false); setStockSession({}); }} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
                    <button
                      onClick={applyReceiveStockSession}
                      disabled={!hasStockSessionChanges || stockSaving}
                      className={`rounded-lg px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${stockSaved ? "bg-green-600 text-white" : "bg-primary text-primary-foreground hover:opacity-90"}`}
                    >
                      {stockSaving ? <><span className="inline-block w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin align-middle mr-1.5" />Applying…</> : stockSaved ? <><Check size={13} className="inline-block align-middle mr-1" />Complete</> : "Apply Session"}
                    </button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {!showReceiveStock && !editingProduct && (
                <div className="rounded-xl border border-border bg-card/30 p-4 mb-5">
                  <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                    <p className="text-xs text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Recent Stock Sessions</p>
                    <div className="flex items-center gap-1.5">
                      <button onClick={() => setStockHistoryRange("today")} className={`text-[10px] rounded px-2 py-1 border ${stockHistoryRange === "today" ? "text-primary border-primary/40 bg-primary/10" : "text-muted-foreground border-border hover:text-foreground"}`} style={{ fontFamily: "'DM Mono', monospace" }}>Today</button>
                      <button onClick={() => setStockHistoryRange("7d")} className={`text-[10px] rounded px-2 py-1 border ${stockHistoryRange === "7d" ? "text-primary border-primary/40 bg-primary/10" : "text-muted-foreground border-border hover:text-foreground"}`} style={{ fontFamily: "'DM Mono', monospace" }}>7 Days</button>
                      <button onClick={() => setStockHistoryRange("all")} className={`text-[10px] rounded px-2 py-1 border ${stockHistoryRange === "all" ? "text-primary border-primary/40 bg-primary/10" : "text-muted-foreground border-border hover:text-foreground"}`} style={{ fontFamily: "'DM Mono', monospace" }}>All</button>
                    </div>
                    <span className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{filteredStockMovements.length} shown · {stockMovements.length} total</span>
                  </div>
                  <div className="mb-3 flex items-center gap-2">
                    <input
                      value={stockHistoryQuery}
                      onChange={(e) => setStockHistoryQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setStockHistoryQuery("");
                        }
                      }}
                      placeholder="Search by staff or product"
                      className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary/50"
                    />
                    <button
                      onClick={() => setStockHistoryQuery("")}
                      disabled={!stockHistoryQuery.trim()}
                      className="rounded-lg border border-border px-3 py-2 text-[10px] text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ fontFamily: "'DM Mono', monospace" }}
                    >
                      Clear
                    </button>
                  </div>
                  {filteredStockMovements.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No stock sessions yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {filteredStockMovements.slice(0, 8).map((entry) => {
                        const expanded = expandedStockMovementId === entry.id;
                        const stamp = new Date(entry.timestamp);
                        const safeStamp = Number.isNaN(stamp.getTime()) ? new Date() : stamp;
                        return (
                          <div key={entry.id} className="rounded-lg border border-border bg-card/40 px-3 py-2">
                            <div className="flex items-center justify-between gap-3 mb-1">
                              <p className="text-xs font-semibold truncate">{entry.staffName}</p>
                              <div className="flex items-center gap-2">
                                <p className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{fmtDate(safeStamp)} {fmtTime(safeStamp)}{entry.reference ? ` · ${entry.reference}` : ""}{entry.supplier ? ` · ${entry.supplier}` : ""} · {entry.location || "Bar"}</p>
                                <button
                                  onClick={() => setExpandedStockMovementId(expanded ? null : entry.id)}
                                  className="text-[10px] text-muted-foreground hover:text-foreground border border-border rounded px-1.5 py-0.5 flex items-center gap-1"
                                  style={{ fontFamily: "'DM Mono', monospace" }}
                                >
                                  {expanded ? "Hide" : "View"}
                                  <ChevronDown size={10} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
                                </button>
                              </div>
                            </div>
                            <div className="flex items-center justify-between text-[10px]" style={{ fontFamily: "'DM Mono', monospace" }}>
                              <span className="text-green-400">+{entry.totals.received}</span>
                              <span className="text-red-400">-{entry.totals.damaged}</span>
                              <span className={entry.totals.net > 0 ? "text-green-400" : entry.totals.net < 0 ? "text-red-400" : "text-muted-foreground"}>{entry.totals.net > 0 ? `+${entry.totals.net}` : entry.totals.net}</span>
                              <span className="text-muted-foreground">{entry.lines.length} items</span>
                            </div>
                            {expanded && (
                              <div className="mt-2 border-t border-border/60 pt-2 space-y-1">
                                <div className="grid grid-cols-[1fr_50px_50px_45px_55px_55px] gap-1 text-[9px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>
                                  <span>Product</span><span className="text-right">Before</span><span className="text-right">In</span><span className="text-right">Dmg</span><span className="text-right">Net</span><span className="text-right">After</span>
                                </div>
                                {entry.lines.map((line) => (
                                  <div key={`${entry.id}-${line.itemId}`} className="grid grid-cols-[1fr_50px_50px_45px_55px_55px] gap-1 text-[10px]" style={{ fontFamily: "'DM Mono', monospace" }}>
                                    <span className="truncate text-foreground">{line.itemName}{line.unitCost !== undefined ? ` @ ${line.unitCost.toFixed(2)}` : ""}{line.lineCost !== undefined ? ` = ${line.lineCost.toFixed(2)}` : ""}</span>
                                    <span className="text-muted-foreground text-right">{line.previousStock}</span>
                                    <span className="text-green-400 text-right">+{line.received}</span>
                                    <span className="text-red-400 text-right">-{line.damaged}</span>
                                    <span className={`text-right ${line.net > 0 ? "text-green-400" : line.net < 0 ? "text-red-400" : "text-muted-foreground"}`}>{line.net > 0 ? `+${line.net}` : line.net}</span>
                                    <span className="text-foreground text-right">{line.nextStock}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {editingProduct && (
                <div className="rounded-xl border border-border bg-card/40 p-5 mb-5">
                  <p className="text-xs font-semibold text-muted-foreground mb-4 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Editing: {editingProduct.name}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {pictureField}
                    <div><label className="text-xs text-muted-foreground mb-1 block">Name *</label><input value={productForm.name} onChange={(e) => setProductForm({...productForm, name: e.target.value})} placeholder="Product name" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Category</label><select value={productForm.category} onChange={(e) => setProductForm({...productForm, category: e.target.value})} className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50">{enabledCats.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Currency</label><select value={productForm.currencyCode ?? config.defaultCurrencyCode} onChange={(e) => setProductForm({...productForm, currencyCode: e.target.value})} className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50">{config.currencies.filter((c) => c.enabled).map((c) => <option key={c.code} value={c.code}>{c.code} — {c.symbol} (1 ZAR = {c.rate})</option>)}</select></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Price ({config.currencies.find((c) => c.code === (productForm.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? defaultCurrency(config).symbol}) *</label><input type="number" min="0" value={productForm.price || ""} onChange={(e) => setProductForm({...productForm, price: parseFloat(e.target.value)||0})} placeholder="0.00" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Cost ({config.currencies.find((c) => c.code === (productForm.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? defaultCurrency(config).symbol})</label><input type="number" min="0" value={productForm.cost || ""} onChange={(e) => setProductForm({...productForm, cost: parseFloat(e.target.value)||0})} placeholder="0.00" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Stock (-1 = ∞)</label><input type="number" min="-1" value={productForm.stock} onChange={(e) => setProductForm({...productForm, stock: parseInt(e.target.value)??-1})} className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div className="sm:col-span-2"><label className="text-xs text-muted-foreground mb-1 block">Description</label><input value={productForm.description} onChange={(e) => setProductForm({...productForm, description: e.target.value})} placeholder="Ingredients or details" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div className="sm:col-span-2 flex items-center gap-2"><input type="checkbox" id="pop" checked={!!productForm.popular} onChange={(e) => setProductForm({...productForm, popular: e.target.checked})} className="accent-amber-500 w-4 h-4" /><label htmlFor="pop" className="text-sm text-muted-foreground">Popular</label></div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <button onClick={saveProduct} disabled={!productForm.name.trim()||productForm.price<=0||productSaving} className={`flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold transition-all disabled:opacity-30 ${productSaved ? "bg-green-600 text-white" : "bg-primary text-primary-foreground hover:opacity-90"}`}>{productSaving ? <><span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />Saving…</> : productSaved ? <><Check size={13} /> Saved</> : <><Save size={13} />Save</>}</button>
                    <button onClick={() => { setEditingProduct(null); setProductForm(emptyProduct()); resetPicture(); }} className="rounded-lg border border-border px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
                  </div>
                </div>
              )}

              <Dialog open={showAddProductModal} onOpenChange={setShowAddProductModal}>
                <DialogContent className="sm:max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Add New Product</DialogTitle>
                    <DialogDescription>Fill in the details below to add a new product to your menu.</DialogDescription>
                  </DialogHeader>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2">
                    {pictureField}
                    <div><label className="text-xs text-muted-foreground mb-1 block">Name *</label><input autoFocus value={productForm.name} onChange={(e) => setProductForm({...productForm, name: e.target.value})} placeholder="Product name" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Category</label><select value={productForm.category} onChange={(e) => setProductForm({...productForm, category: e.target.value})} className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50">{enabledCats.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Currency</label><select value={productForm.currencyCode ?? config.defaultCurrencyCode} onChange={(e) => setProductForm({...productForm, currencyCode: e.target.value})} className="w-full rounded-lg bg-popover border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50">{config.currencies.filter((c) => c.enabled).map((c) => <option key={c.code} value={c.code}>{c.code} — {c.symbol} (1 ZAR = {c.rate})</option>)}</select></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Price ({config.currencies.find((c) => c.code === (productForm.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? defaultCurrency(config).symbol}) *</label><input type="number" min="0" value={productForm.price || ""} onChange={(e) => setProductForm({...productForm, price: parseFloat(e.target.value)||0})} placeholder="0.00" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Cost ({config.currencies.find((c) => c.code === (productForm.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? defaultCurrency(config).symbol})</label><input type="number" min="0" value={productForm.cost || ""} onChange={(e) => setProductForm({...productForm, cost: parseFloat(e.target.value)||0})} placeholder="0.00" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div><label className="text-xs text-muted-foreground mb-1 block">Stock (-1 = ∞)</label><input type="number" min="-1" value={productForm.stock} onChange={(e) => setProductForm({...productForm, stock: parseInt(e.target.value)??-1})} className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div className="sm:col-span-2"><label className="text-xs text-muted-foreground mb-1 block">Description</label><input value={productForm.description} onChange={(e) => setProductForm({...productForm, description: e.target.value})} placeholder="Ingredients or details" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                    <div className="sm:col-span-2 flex items-center gap-2"><input type="checkbox" id="pop-modal" checked={!!productForm.popular} onChange={(e) => setProductForm({...productForm, popular: e.target.checked})} className="accent-amber-500 w-4 h-4" /><label htmlFor="pop-modal" className="text-sm text-muted-foreground">Popular</label></div>
                  </div>
                  <DialogFooter>
                    <button onClick={() => { setShowAddProductModal(false); setProductForm(emptyProduct()); resetPicture(); }} className="rounded-lg border border-border px-4 py-2.5 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
                    <button onClick={saveProduct} disabled={!productForm.name.trim()||productForm.price<=0||productSaving} className={`flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-sm font-semibold transition-all disabled:opacity-30 ${productSaved ? "bg-green-600 text-white" : "bg-primary text-primary-foreground hover:opacity-90"}`}>{productSaving ? <><span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />Saving…</> : productSaved ? <><Check size={13} />Added</> : <><Plus size={13} />Add Product</>}</button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <div className="rounded-xl border border-border bg-card/30 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-white/5 border-b border-border">
                      <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Product</th>
                      <th className="px-4 py-3 text-left text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Category</th>
                      <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Price</th>
                      <th className="px-4 py-3 text-center text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Currency</th>
                      <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Cost</th>
                      <th className="px-4 py-3 text-center text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Stock</th>
                      <th className="px-4 py-3 text-center text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Status</th>
                      <th className="px-4 py-3 text-right text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {menu.map((item) => (
                      <tr key={item.id} className="border-b border-border/50 hover:bg-white/3">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            {item.image && <img src={item.image} alt="" className="h-9 w-9 rounded-md object-contain bg-[radial-gradient(ellipse_at_center,rgba(240,230,211,0.16),transparent_70%)]" />}
                            <div className="min-w-0">
                              <p className="text-sm font-medium">{item.name}</p>
                              <p className="text-xs text-muted-foreground truncate max-w-[200px]">{item.description}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-muted-foreground">{item.category}</td>
                        <td className="px-4 py-2.5 text-right text-sm font-semibold tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{(config.currencies.find((currency) => currency.code === (item.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? "R")}{item.price.toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-center text-xs text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{item.currencyCode ?? config.defaultCurrencyCode}</td>
                        <td className="px-4 py-2.5 text-right text-xs text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{(config.currencies.find((currency) => currency.code === (item.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? "R")}{(item.cost ?? 0).toFixed(2)}</td>
                        <td className="px-4 py-2.5 text-center text-xs" style={{ fontFamily: "'DM Mono', monospace" }}>
                          <span className={item.stock===0?"text-red-400":item.stock===-1?"text-muted-foreground":"text-green-400"}>{item.stock===-1?"∞":`${item.stock}`}</span>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {item.stock===0 ? <span className="text-[10px] font-semibold text-red-400 bg-red-400/10 px-2 py-0.5 rounded-md">OUT</span> : item.popular ? <span className="text-[10px] text-primary font-bold">● HOT</span> : <span className="text-[10px] text-muted-foreground">—</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button onClick={() => { setEditingProduct(item); setProductForm({...item}); resetPicture(); }} className="p-1.5 text-muted-foreground hover:text-primary"><Edit2 size={13} /></button>
                          <button onClick={() => { if (window.confirm(`Delete ${item.name}?`)) update({ menu: menu.filter((m) => m.id!==item.id) }); }} className="p-1.5 text-muted-foreground hover:text-red-400"><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))}
                    {menu.length === 0 && (
                      <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">No products yet. Click "Add Product" to create one.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === "categories" && (
            <div className="max-w-md">
              <h2 className="text-xl font-bold mb-1" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Categories</h2>
              <p className="text-sm text-muted-foreground mb-4">"All" is always present.</p>
              <div className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 mb-2"><span className="flex-1 text-sm font-medium">All</span><span className="text-[10px] text-primary bg-primary/15 rounded px-2 py-0.5 font-bold">ALWAYS ON</span></div>
              {config.categories.map((cat) => (
                <div key={cat.name} className={`flex items-center gap-3 rounded-xl border px-4 py-3 mb-1.5 ${cat.enabled?"border-primary/20 bg-primary/5":"border-border bg-card/30"}`}>
                  <span className={`flex-1 text-sm font-medium ${cat.enabled?"text-foreground":"text-muted-foreground"}`}>{cat.name}</span>
                  <span className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{menu.filter((m)=>m.category===cat.name).length} items</span>
                  <button onClick={() => { const en = config.categories.filter((c)=>c.enabled).length; if (cat.enabled && en<=1) return; updateConfig({ categories: config.categories.map((c)=>c.name===cat.name?{...c,enabled:!c.enabled}:c) }); }} className={`w-11 h-6 rounded-full relative ${cat.enabled?"bg-primary":"bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${cat.enabled?"left-[22px]":"left-0.5"}`} /></button>
                  <button onClick={() => { if (!window.confirm(`Delete category ${cat.name} and its products?`)) return; update({ menu: menu.filter((m)=>m.category!==cat.name), config: { ...config, categories: config.categories.filter((c)=>c.name!==cat.name) } }); }} className="p-1 text-muted-foreground hover:text-red-400"><Trash2 size={12} /></button>
                </div>
              ))}
              <div className="rounded-xl border border-dashed border-border p-4 mt-4">
                <p className="text-xs text-muted-foreground mb-2 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Add Category</p>
                <div className="flex gap-2"><input value={newCatName} onChange={(e)=>setNewCatName(e.target.value)} onKeyDown={(e)=>{if(e.key==="Enter"&&newCatName.trim()){updateConfig({categories:[...config.categories,{name:newCatName.trim(),enabled:true}]});setNewCatName("");}}} placeholder="e.g. Mocktails" className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" /><button onClick={()=>{if(!newCatName.trim())return;updateConfig({categories:[...config.categories,{name:newCatName.trim(),enabled:true}]});setNewCatName("");}} className="rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90">Add</button></div>
              </div>
            </div>
          )}

          {section === "payment-methods" && (
            <div className="max-w-xl">
              <h2 className="text-xl font-bold mb-5" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Payment Methods</h2>
              <div className="space-y-2 mb-5">
                {config.paymentMethods.map((m) => { const Icon = PAYMENT_ICONS[m.icon] ?? CreditCard; return (
                  <div key={m.id} className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${m.enabled?"border-primary/25 bg-primary/5":"border-border bg-card/30"}`}>
                    <Icon size={15} className={m.enabled?"text-primary":"text-muted-foreground"} />
                    <span className={`flex-1 text-sm font-medium ${m.enabled?"text-foreground":"text-muted-foreground"}`}>{m.name}</span>
                    {m.custom && <button onClick={()=>updateConfig({paymentMethods:config.paymentMethods.filter((pm)=>pm.id!==m.id)})} className="p-1 text-muted-foreground hover:text-red-400"><Trash2 size={13} /></button>}
                    <button onClick={()=>updateConfig({paymentMethods:config.paymentMethods.map((pm)=>pm.id===m.id?{...pm,enabled:!pm.enabled}:pm)})} className={`w-11 h-6 rounded-full relative ${m.enabled?"bg-primary":"bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${m.enabled?"left-[22px]":"left-0.5"}`} /></button>
                  </div>
                ); })}
              </div>
              <div className="rounded-xl border border-dashed border-border p-4">
                <p className="text-xs text-muted-foreground mb-3 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Add Custom</p>
                <div className="flex gap-2 mb-2"><input value={newPayName} onChange={(e)=>setNewPayName(e.target.value)} placeholder="Method name" className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" /><select value={newPayIcon} onChange={(e)=>setNewPayIcon(e.target.value)} className="rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground focus:outline-none"><option value="card">💳 Card</option><option value="cash">💵 Cash</option><option value="qr">📱 QR</option><option value="bank">🏦 Bank</option><option value="mobile">📲 Mobile</option><option value="bitcoin">₿ Crypto</option><option value="zap">⚡ Other</option></select></div>
                <button onClick={()=>{if(!newPayName.trim())return;updateConfig({paymentMethods:[...config.paymentMethods,{id:uid(),name:newPayName.trim(),icon:newPayIcon,enabled:true,custom:true}]});setNewPayName("");}} disabled={!newPayName.trim()} className="w-full rounded-lg bg-primary/15 border border-primary/25 text-primary py-2 text-sm font-semibold hover:bg-primary/20 disabled:opacity-30">+ Add</button>
              </div>
            </div>
          )}

          {section === "currencies" && (
            <div className="max-w-xl">
              <h2 className="text-xl font-bold mb-1" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Currencies</h2>
              <p className="text-sm text-muted-foreground mb-5">Enable currencies and set exchange rates. Mark one as the checkout default.</p>
              <div className="space-y-2">
                {config.currencies.map((c) => { const isDefault = config.defaultCurrencyCode === c.code; return (
                  <div key={c.code} className={`rounded-xl border px-4 py-3 ${c.enabled?"border-primary/25 bg-primary/5":"border-border bg-card/30"}`}>
                    <div className="flex items-center gap-3">
                      <span className="text-base w-8 text-center" style={{ fontFamily: "'DM Mono', monospace" }}>{c.symbol}</span>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap"><p className={`text-sm font-semibold ${c.enabled?"text-foreground":"text-muted-foreground"}`}>{c.code} — {c.name}</p>{isDefault&&<span className="text-[10px] text-primary bg-primary/15 rounded px-1.5 py-0.5 font-bold flex items-center gap-0.5"><Star size={9} /> DEFAULT</span>}</div>
                        {c.code !== "ZAR" && c.enabled && (<div className="flex items-center gap-2 mt-1.5 flex-wrap"><span className="text-xs text-muted-foreground">1 ZAR =</span><input type="number" step="0.0001" value={c.rate} onChange={(e)=>updateConfig({currencies:config.currencies.map((cu)=>cu.code===c.code?{...cu,rate:parseFloat(e.target.value)||cu.rate}:cu)})} className="w-24 text-xs rounded bg-white/5 border border-border px-2 py-1 text-foreground focus:outline-none" style={{ fontFamily: "'DM Mono', monospace" }} /><span className="text-xs text-muted-foreground">{c.code}</span>{!isDefault&&<button onClick={()=>updateConfig({defaultCurrencyCode:c.code})} className="text-[10px] text-muted-foreground hover:text-primary border border-border rounded px-2 py-0.5">Set default</button>}</div>)}
                        {c.code === "ZAR" && !isDefault && <button onClick={()=>updateConfig({defaultCurrencyCode:"ZAR"})} className="mt-1 text-[10px] text-muted-foreground hover:text-primary border border-border rounded px-2 py-0.5">Set default</button>}
                      </div>
                      {c.code !== "ZAR" && <button onClick={()=>{const off=c.enabled;updateConfig({currencies:config.currencies.map((cu)=>cu.code===c.code?{...cu,enabled:!cu.enabled}:cu),defaultCurrencyCode:off&&config.defaultCurrencyCode===c.code?"ZAR":config.defaultCurrencyCode});}} className={`w-11 h-6 rounded-full relative shrink-0 ${c.enabled?"bg-primary":"bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${c.enabled?"left-[22px]":"left-0.5"}`} /></button>}
                    </div>
                  </div>
                ); })}
              </div>
            </div>
          )}

          {section === "vat" && (
            <div className="max-w-md">
              <h2 className="text-xl font-bold mb-5" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>VAT Settings</h2>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <div className="flex items-center justify-between"><div><p className="text-sm font-semibold">Apply VAT / Tax</p><p className="text-xs text-muted-foreground">Include VAT on all transactions</p></div><button onClick={()=>updateConfig({vatEnabled:!config.vatEnabled})} className={`w-12 h-6 rounded-full relative ${config.vatEnabled?"bg-primary":"bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${config.vatEnabled?"left-[26px]":"left-0.5"}`} /></button></div>
              </div>
              {config.vatEnabled && (
                <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                  <label className="text-xs text-muted-foreground uppercase tracking-widest mb-2 block" style={{ fontFamily: "'DM Mono', monospace" }}>VAT Rate</label>
                  <div className="flex items-center gap-3"><input type="number" min="0" max="100" step="0.5" value={config.vatRate} onChange={(e)=>updateConfig({vatRate:parseFloat(e.target.value)||0})} className="w-28 rounded-lg bg-white/5 border border-border px-4 py-3 text-foreground text-lg font-semibold focus:outline-none focus:border-primary/50" style={{ fontFamily: "'DM Mono', monospace" }} /><span className="text-2xl text-muted-foreground font-bold">%</span></div>
                  <p className="text-xs text-muted-foreground mt-2">South Africa standard rate: 15%</p>
                  <div className="flex items-center justify-between mt-4"><div><p className="text-sm font-semibold">Prices include VAT</p><p className="text-xs text-muted-foreground">Shelf prices already contain VAT. Leave this off to add VAT on top.</p></div><button onClick={()=>updateConfig({vatPricesIncludeVat:!config.vatPricesIncludeVat})} className={`w-12 h-6 rounded-full relative ${config.vatPricesIncludeVat?"bg-primary":"bg-white/10"}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${config.vatPricesIncludeVat?"left-[26px]":"left-0.5"}`} /></button></div>
                </div>
              )}
              <div className="rounded-xl border border-border bg-card/30 p-4">
                <p className="text-xs text-muted-foreground mb-2 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Preview on R100.00</p>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Item</span><span style={{ fontFamily: "'DM Mono', monospace" }}>R{splitVat(100, config).subtotal.toFixed(2)}</span></div>
                  {config.vatEnabled&&<div className="flex justify-between"><span className="text-muted-foreground">VAT ({config.vatRate}%)</span><span style={{ fontFamily: "'DM Mono', monospace" }}>R{splitVat(100, config).tax.toFixed(2)}</span></div>}
                  <div className="flex justify-between font-bold border-t border-border pt-1"><span>Total</span><span className="text-primary" style={{ fontFamily: "'DM Mono', monospace" }}>R{splitVat(100, config).total.toFixed(2)}</span></div>
                </div>
              </div>
            </div>
          )}

          {section === "business" && (
            <div className="max-w-lg">
              <h2 className="text-xl font-bold mb-5" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Business Info</h2>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Logo</p>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-xl border border-border bg-white/5 flex items-center justify-center overflow-hidden shrink-0">
                    {bizForm.logo ? <img src={bizForm.logo} alt="Logo" className="w-full h-full object-contain" /> : <span className="text-muted-foreground/40 text-2xl font-black" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{bizForm.name.slice(0,2).toUpperCase()}</span>}
                  </div>
                  <div className="space-y-2">
                    <button onClick={()=>logoRef.current?.click()} className="flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm text-foreground hover:bg-white/5"><Upload size={14} /> Upload Logo</button>
                    {bizForm.logo && <button onClick={()=>{setBizForm((current)=>{const next={...current,logo:null};update({businessInfo:next});return next;});}} className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300"><Trash2 size={12} /> Remove</button>}
                    <p className="text-xs text-muted-foreground">PNG, JPG, SVG</p>
                  </div>
                </div>
                <input ref={logoRef} type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 space-y-3">
                {([["Business Name","name",Store,"Noir & Vine"],["Address","address",MapPin,"12 Long St, Cape Town"],["Phone","phone",Phone,"+27 21 123 4567"],["Email","email",Mail,"hello@yourvenue.co.za"],["Website","website",Globe,"yourvenue.co.za"],["Reg. Number","regNumber",Building2,"2019/123456/07"],["VAT Number","vatNumber",Percent,"4130123456"]] as [string, keyof BusinessInfo, React.ComponentType<{size?:number}>, string][]).map(([label, key, Icon, ph]) => (
                  <div key={key}><label className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5"><Icon size={11} />{label}</label><input value={bizForm[key] ?? ""} onChange={(e)=>setBizForm((b)=>({...b,[key]:e.target.value}))} placeholder={ph} className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" /></div>
                ))}
                <button onClick={saveBusinessInfo} disabled={!bizForm.name.trim()} className={`w-full rounded-xl py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed ${bizSaved?"bg-green-600 text-white":"bg-primary text-primary-foreground hover:opacity-90"}`} style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{bizSaved?<><Check size={14}/> SAVED</>:<><Save size={14}/> SAVE CHANGES</>}</button>
              </div>
            </div>
          )}

          {section === "staff" && (
            <div className="max-w-lg">
              <h2 className="text-xl font-bold mb-1" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Business Users</h2>
              <p className="text-sm text-muted-foreground mb-5">Company admins manage the users who can access this business.</p>
              <div className="rounded-xl border border-dashed border-border p-4 mb-5">
                <p className="text-xs text-muted-foreground mb-3 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Add User</p>
                <div className="space-y-2">
                  <input value={newStaffName} onChange={(e)=>setNewStaffName(e.target.value)} placeholder="Full name" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                  <div className="flex gap-2"><input value={newStaffPin} onChange={(e)=>setNewStaffPin(e.target.value.replace(/\D/g,"").slice(0,4))} placeholder="4-digit PIN" maxLength={4} className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none" style={{ fontFamily: "'DM Mono', monospace" }} /><select value={newStaffRole} onChange={(e)=>setNewStaffRole(e.target.value as StaffMember["role"])} className="rounded-lg bg-popover border border-border px-3 py-2 text-sm text-foreground focus:outline-none"><option value="bartender">Bartender</option><option value="manager">Manager</option></select></div>
                  <button onClick={()=>{if(!newStaffName.trim()||newStaffPin.length!==4)return;update({staff:[...tenant.staff,{id:uid(),name:newStaffName.trim(),pin:newStaffPin,role:newStaffRole,permissions:defaultPermissionsForRole(newStaffRole)}]});setNewStaffName("");setNewStaffPin("");setNewStaffRole("bartender");}} disabled={!newStaffName.trim()||newStaffPin.length!==4} className="w-full rounded-lg bg-primary/15 border border-primary/25 text-primary py-2 text-sm font-semibold hover:bg-primary/20 disabled:opacity-30">+ Add Business User</button>
                </div>
              </div>
              <div className="space-y-2">{tenant.staff.map((s, si) => { const staffPermissions = s.permissions ?? defaultPermissionsForRole(s.role); const isPinEditing = pinEditId === s.id; return <div key={s.id} className="rounded-xl border border-border bg-card/30 px-4 py-3"><div className="flex items-center gap-3"><div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center shrink-0"><span className="text-primary text-sm font-bold">{s.name[0]}</span></div><div className="flex-1"><p className="text-sm font-semibold">{s.name}</p>{isPinEditing ? <div className="flex items-center gap-1.5 mt-1"><input value={pinEditValue} onChange={(e)=>setPinEditValue(e.target.value.replace(/\D/g,"").slice(0,4))} placeholder="New 4-digit PIN" maxLength={4} className="w-28 rounded border border-border bg-white/5 px-2 py-1 text-[10px] text-foreground focus:outline-none focus:border-primary/50" style={{ fontFamily: "'DM Mono', monospace" }} /><button onClick={()=>{if(/^\d{4}$/.test(pinEditValue)){update({staff:tenant.staff.map((st)=>st.id===s.id?{...st,pin:pinEditValue}:st)});}setPinEditId(null);setPinEditValue("");}} className="rounded border border-primary/40 px-2 py-1 text-[10px] text-primary hover:bg-primary/10">Save</button><button onClick={()=>{setPinEditId(null);setPinEditValue("");}} className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">Cancel</button></div> : <p className="text-xs text-muted-foreground capitalize">{s.role} · PIN: ••••</p>}</div><button onClick={()=>{setPinEditId(s.id);setPinEditValue(s.pin);}} className="p-1.5 text-muted-foreground hover:text-primary"><Edit2 size={13} /></button>{s.role!=="owner"&&<button onClick={()=>update({staff:tenant.staff.filter((st)=>st.id!==s.id)})} className="p-1.5 text-muted-foreground hover:text-red-400"><Trash2 size={13} /></button>}</div><div className="mt-3 grid grid-cols-2 gap-2">{permissionLabels.map(({ key, label }) => (<button key={key} disabled={s.role === "owner"} onClick={() => { if (s.role === "owner") return; update({ staff: tenant.staff.map((st) => { if (st.id !== s.id) return st; const nextPermissions = st.permissions ?? defaultPermissionsForRole(st.role); return { ...st, permissions: { ...nextPermissions, [key]: !nextPermissions[key] } }; }) }); }} className={`flex items-center justify-between rounded-lg border px-2 py-1.5 text-xs ${staffPermissions[key] ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground"} ${s.role === "owner" ? "opacity-60 cursor-not-allowed" : "hover:bg-white/5"}`}><span>{label}</span><span className={`w-8 h-4 rounded-full relative ${staffPermissions[key] ? "bg-primary" : "bg-white/10"}`}><span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${staffPermissions[key] ? "left-[18px]" : "left-0.5"}`} /></span></button>))}</div></div>; })}</div>
            </div>
          )}

          {section === "customers" && (
            <div className="max-w-2xl">
              <h2 className="text-xl font-bold mb-5" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Customers</h2>
              <div className="rounded-xl border border-border bg-card/40 p-4 mb-5">
                <p className="text-xs text-muted-foreground mb-3 uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>{editingCust ? "Edit Customer" : "Add Customer"}</p>
                <div className="grid grid-cols-3 gap-2 mb-2">
                  <input value={newCustName} onChange={(e)=>setNewCustName(e.target.value)} placeholder="Name *" className="rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                  <input value={newCustEmail} onChange={(e)=>setNewCustEmail(e.target.value)} placeholder="Email" className="rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                  <input value={newCustPhone} onChange={(e)=>setNewCustPhone(e.target.value)} placeholder="Phone" className="rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                </div>
                <div className="flex gap-2">
                  <button onClick={()=>{if(!newCustName.trim())return;if(editingCust){update({customers:tenant.customers.map((c)=>c.id===editingCust.id?{...c,name:newCustName.trim(),email:newCustEmail,phone:newCustPhone,creditBalance:c.creditBalance??0,creditAllowed:c.creditAllowed??true}:c)});setEditingCust(null);}else{update({customers:[...tenant.customers,{id:uid(),name:newCustName.trim(),email:newCustEmail,phone:newCustPhone,totalSpent:0,visits:0,notes:"",creditBalance:0,creditAllowed:true}]});}setNewCustName("");setNewCustEmail("");setNewCustPhone("");}} disabled={!newCustName.trim()} className="rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90 disabled:opacity-30">{editingCust?"Save":"Add"}</button>
                  {editingCust && <button onClick={()=>{setEditingCust(null);setNewCustName("");setNewCustEmail("");setNewCustPhone("");}} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>}
                </div>
              </div>
              {tenant.customers.length === 0 ? <div className="text-center py-12 text-muted-foreground"><UserCheck size={32} className="mx-auto mb-2 opacity-20" /><p className="text-sm">No customers yet.</p></div> : (
                <div className="space-y-1.5">
                  {tenant.customers.map((c) => {
                    const credit = c.creditBalance ?? 0;
                    const creditState = customerCreditState(credit);
                    const isEditingBalance = editingBalanceCustomerId === c.id;
                    const isClearingCredit = clearingCreditId === c.id;
                    const clearAmount = Number.parseFloat(clearCreditInput);
                    const creditLeft = isClearingCredit && Number.isFinite(clearAmount) ? creditAfterClear(credit, clearAmount) : credit;
                    return (
                      <div key={c.id} className="flex items-center gap-3 rounded-xl border border-border bg-card/30 px-4 py-3">
                        <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center shrink-0"><span className="text-primary text-sm font-bold">{c.name[0]}</span></div>
                        <div className="flex-1 min-w-0"><p className="text-sm font-semibold">{c.name}</p><p className="text-xs text-muted-foreground truncate">{c.email}{c.phone&&` · ${c.phone}`}</p></div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-semibold" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(c.totalSpent, defaultCurrency(config))}</p>
                          <p className={`text-[10px] ${creditState.style}`} style={{ fontFamily: "'DM Mono', monospace" }}>Credit {defaultCurrency(config).symbol}{Math.abs(credit).toFixed(2)} · {creditState.label}</p>
                          <p className="text-[10px] text-muted-foreground">{c.visits} visits</p>
                        </div>
                        {isEditingBalance ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              aria-label={`Balance for ${c.name}`}
                              type="number"
                              step="0.01"
                              value={editingBalanceInput}
                              onChange={(e) => setEditingBalanceInput(e.target.value)}
                              className="w-24 rounded border border-border bg-white/5 px-2 py-1 text-[10px] text-foreground focus:outline-none focus:border-primary/50"
                              style={{ fontFamily: "'DM Mono', monospace" }}
                            />
                            <button onClick={() => saveBalanceEdit(c.id)} disabled={!editingBalanceInput.trim()} className="rounded border border-primary/40 px-2 py-1 text-[10px] text-primary hover:bg-primary/10 disabled:opacity-40">Save</button>
                            <button onClick={cancelBalanceEdit} className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => startBalanceEdit(c.id)} className="rounded border border-primary/30 px-2 py-1 text-[10px] text-primary hover:bg-primary/10">Update Balance</button>
                        )}
                        {isClearingCredit ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              aria-label={`Clear amount for ${c.name}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={clearCreditInput}
                              onChange={(e) => setClearCreditInput(e.target.value)}
                              placeholder="Amount"
                              className="w-20 rounded border border-border bg-white/5 px-2 py-1 text-[10px] text-foreground focus:outline-none focus:border-primary/50"
                              style={{ fontFamily: "'DM Mono', monospace" }}
                            />
                            <span className="text-[10px] text-muted-foreground whitespace-nowrap" style={{ fontFamily: "'DM Mono', monospace" }}>Left {defaultCurrency(config).symbol}{Math.abs(creditLeft).toFixed(2)} · {customerCreditState(creditLeft).label}</span>
                            <button onClick={() => applyCreditClear(c.id)} disabled={!Number.isFinite(clearAmount) || clearAmount <= 0} className="rounded border border-primary/40 px-2 py-1 text-[10px] text-primary hover:bg-primary/10 disabled:opacity-40">Apply</button>
                            <button onClick={() => { setClearingCreditId(null); setClearCreditInput(""); }} className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => startCreditClear(c.id)} className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground hover:text-foreground">Clear</button>
                        )}
                        <button onClick={()=>update({customers:tenant.customers.map((cu)=>cu.id===c.id?{...cu,creditAllowed:!(cu.creditAllowed ?? true)}:cu)})} className={`rounded border px-2 py-1 text-[10px] ${(c.creditAllowed ?? true) ? "text-green-400 border-green-400/30 hover:bg-green-400/10" : "text-muted-foreground border-border hover:text-foreground"}`}>{(c.creditAllowed ?? true) ? "Credit ✓" : "No Credit"}</button>
                        <button onClick={()=>{setEditingCust(c);setNewCustName(c.name);setNewCustEmail(c.email);setNewCustPhone(c.phone);}} className="p-1.5 text-muted-foreground hover:text-primary"><Edit2 size={13} /></button>
                        <button onClick={()=>update({customers:tenant.customers.filter((cu)=>cu.id!==c.id)})} className="p-1.5 text-muted-foreground hover:text-red-400"><Trash2 size={13} /></button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {section === "sales" && <SalesSection sales={tenant.sales} currency={defaultCurrency(config)} staff={tenant.staff} menu={tenant.menu} />}

          {section === "system" && (
            <div className="max-w-xl">
              <h2 className="text-xl font-bold mb-5" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>System</h2>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Audit log</p>
                {(config.auditLog ?? []).length === 0 && <p className="text-sm text-muted-foreground">No audit entries yet.</p>}
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {(config.auditLog ?? []).slice(0, 50).map((entry) => {
                    const when = new Date(entry.at);
                    const stamp = Number.isNaN(when.getTime()) ? entry.at : `${fmtDate(when)} ${fmtTime(when)}`;
                    return (
                      <div key={entry.id} className="border-b border-border/60 pb-2">
                        <p className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{stamp} · {entry.staffName}</p>
                        <p className="text-sm">{entry.summary}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Receipt Printing</p>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block">Header line 1</label>
                      <input
                        value={config.receiptTemplate.headerLine1}
                        onChange={(e) => updateConfig({ receiptTemplate: { ...config.receiptTemplate, headerLine1: e.target.value } })}
                        placeholder="Welcome to {{businessName}}"
                        className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block">Header line 2</label>
                      <input
                        value={config.receiptTemplate.headerLine2}
                        onChange={(e) => updateConfig({ receiptTemplate: { ...config.receiptTemplate, headerLine2: e.target.value } })}
                        placeholder="Tagline or branch"
                        className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-muted-foreground mb-1 block">Footer line</label>
                      <input
                        value={config.receiptTemplate.footerLine}
                        onChange={(e) => updateConfig({ receiptTemplate: { ...config.receiptTemplate, footerLine: e.target.value } })}
                        placeholder="Thank you for visiting {{businessName}}!"
                        className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    {[
                      { key: "showLogo", label: "Show company logo" },
                      { key: "showAddress", label: "Show address" },
                      { key: "showPhone", label: "Show phone" },
                      { key: "showVatNumber", label: "Show VAT number" },
                      { key: "showTabName", label: "Show tab name" },
                      { key: "showPaymentMethod", label: "Show payment method" },
                    ].map((option) => {
                      const checked = config.receiptTemplate[option.key as keyof ReceiptTemplate] as boolean;
                      return (
                        <label key={option.key} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => updateConfig({ receiptTemplate: { ...config.receiptTemplate, [option.key]: e.target.checked } as Partial<ReceiptTemplate> })}
                            className="accent-primary"
                          />
                          {option.label}
                        </label>
                      );
                    })}
                  </div>

                  <div className="rounded-lg border border-border bg-white/2 px-4 py-3">
                    <p className="text-xs text-muted-foreground mb-2">Receipt preview placeholders:</p>
                    <div className="flex flex-wrap gap-2">
                      {["{{businessName}}", "{{tabName}}", "{{paymentMethod}}"].map((ph) => (
                        <code key={ph} className="text-[10px] bg-white/5 border border-border rounded px-2 py-1 text-primary" style={{ fontFamily: "'DM Mono', monospace" }}>{ph}</code>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Hardware Settings</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center gap-2 mb-2"><Printer size={13} className="text-primary" /><p className="text-sm font-semibold">Printers</p></div>
                    <div className="space-y-1.5 mb-3">
                      {printers.length === 0 && <p className="text-xs text-muted-foreground">No printers assigned yet.</p>}
                      {printers.map((p) => (
                        <div key={p.id} className="rounded-lg border border-border bg-white/3 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{p.name}</p>
                              <p className="text-[10px] text-muted-foreground truncate" style={{ fontFamily: "'DM Mono', monospace" }}>{p.connection.toUpperCase()} {p.target ? `• ${p.target}` : ""}</p>
                            </div>
                            <button onClick={() => updateConfig({ printers: printers.filter((d) => d.id !== p.id), defaultPrinterId: config.defaultPrinterId === p.id ? undefined : config.defaultPrinterId })} className="p-1 text-muted-foreground hover:text-red-400"><Trash2 size={12} /></button>
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <button onClick={() => updateConfig({ defaultPrinterId: p.id })} className={`text-[10px] px-2 py-0.5 rounded border ${config.defaultPrinterId === p.id ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>Default</button>
                            <button onClick={() => updateConfig({ printers: printers.map((d) => d.id === p.id ? { ...d, enabled: !d.enabled } : d), defaultPrinterId: p.enabled && config.defaultPrinterId === p.id ? undefined : config.defaultPrinterId })} className={`w-10 h-5 rounded-full relative ${p.enabled ? "bg-primary" : "bg-white/10"}`}><span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${p.enabled ? "left-[20px]" : "left-0.5"}`} /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <input value={newPrinterName} onChange={(e) => setNewPrinterName(e.target.value)} placeholder="Printer name" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                      <div className="flex gap-2">
                        <select value={newPrinterConnection} onChange={(e) => setNewPrinterConnection(e.target.value as HardwareDevice["connection"])} className="rounded-lg bg-popover border border-border px-2 py-2 text-xs text-foreground focus:outline-none">
                          <option value="usb">USB</option><option value="network">Network</option><option value="bluetooth">Bluetooth</option>
                        </select>
                        <input value={newPrinterTarget} onChange={(e) => setNewPrinterTarget(e.target.value)} placeholder="IP / Port / Device" className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary/50" />
                      </div>
                      <button onClick={() => { if (!newPrinterName.trim()) return; const n: HardwareDevice = { id: uid(), name: newPrinterName.trim(), connection: newPrinterConnection, target: newPrinterTarget.trim(), enabled: true }; updateConfig({ printers: [...printers, n], defaultPrinterId: config.defaultPrinterId ?? n.id }); setNewPrinterName(""); setNewPrinterTarget(""); setNewPrinterConnection("usb"); }} className="w-full rounded-lg bg-primary/15 border border-primary/25 text-primary py-2 text-xs font-semibold hover:bg-primary/20">+ Add Printer</button>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-2"><QrCode size={13} className="text-primary" /><p className="text-sm font-semibold">Scanners</p></div>
                    <div className="space-y-1.5 mb-3">
                      {scanners.length === 0 && <p className="text-xs text-muted-foreground">No scanners assigned yet.</p>}
                      {scanners.map((s) => (
                        <div key={s.id} className="rounded-lg border border-border bg-white/3 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{s.name}</p>
                              <p className="text-[10px] text-muted-foreground truncate" style={{ fontFamily: "'DM Mono', monospace" }}>{s.connection.toUpperCase()} {s.target ? `• ${s.target}` : ""}</p>
                            </div>
                            <button onClick={() => updateConfig({ scanners: scanners.filter((d) => d.id !== s.id), defaultScannerId: config.defaultScannerId === s.id ? undefined : config.defaultScannerId })} className="p-1 text-muted-foreground hover:text-red-400"><Trash2 size={12} /></button>
                          </div>
                          <div className="flex items-center justify-between mt-2">
                            <button onClick={() => updateConfig({ defaultScannerId: s.id })} className={`text-[10px] px-2 py-0.5 rounded border ${config.defaultScannerId === s.id ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>Default</button>
                            <button onClick={() => updateConfig({ scanners: scanners.map((d) => d.id === s.id ? { ...d, enabled: !d.enabled } : d), defaultScannerId: s.enabled && config.defaultScannerId === s.id ? undefined : config.defaultScannerId })} className={`w-10 h-5 rounded-full relative ${s.enabled ? "bg-primary" : "bg-white/10"}`}><span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${s.enabled ? "left-[20px]" : "left-0.5"}`} /></button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1.5">
                      <input value={newScannerName} onChange={(e) => setNewScannerName(e.target.value)} placeholder="Scanner name" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                      <div className="flex gap-2">
                        <select value={newScannerConnection} onChange={(e) => setNewScannerConnection(e.target.value as HardwareDevice["connection"])} className="rounded-lg bg-popover border border-border px-2 py-2 text-xs text-foreground focus:outline-none">
                          <option value="usb">USB</option><option value="network">Network</option><option value="bluetooth">Bluetooth</option>
                        </select>
                        <input value={newScannerTarget} onChange={(e) => setNewScannerTarget(e.target.value)} placeholder="IP / Port / Device" className="flex-1 rounded-lg bg-white/5 border border-border px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary/50" />
                      </div>
                      <button onClick={() => { if (!newScannerName.trim()) return; const n: HardwareDevice = { id: uid(), name: newScannerName.trim(), connection: newScannerConnection, target: newScannerTarget.trim(), enabled: true }; updateConfig({ scanners: [...scanners, n], defaultScannerId: config.defaultScannerId ?? n.id }); setNewScannerName(""); setNewScannerTarget(""); setNewScannerConnection("usb"); }} className="w-full rounded-lg bg-primary/15 border border-primary/25 text-primary py-2 text-xs font-semibold hover:bg-primary/20">+ Add Scanner</button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Management</p>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>Subscriptions and automated plans have been removed.</p>
                  <p>Billing is handled manually by superadmin outside the app.</p>
                  <p>Business users are created and managed from the company admin panel.</p>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Admin Access</p>
                {credentialsError && <div className="flex items-center gap-2 rounded-lg bg-red-900/20 border border-red-900/30 px-3 py-2.5 text-xs text-red-400 mb-3"><AlertCircle size={13} />{credentialsError}</div>}
                {credentialsSaved && <div className="flex items-center gap-2 rounded-lg bg-green-900/20 border border-green-900/30 px-3 py-2.5 text-xs text-green-400 mb-3"><CheckCircle size={13} />{credentialsSaved}</div>}
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div>
                        <p className="text-sm font-semibold">Your PIN</p>
                        <p className="text-xs text-muted-foreground">Change the 4-digit PIN used on the staff login screen.</p>
                      </div>
                      <span className="text-[10px] uppercase tracking-widest text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{currentStaff?.role ?? "staff"}</span>
                    </div>
                    <input value={myPinForm} onChange={(e) => { setMyPinForm(e.target.value.replace(/\D/g, "").slice(0, 4)); setCredentialsError(""); setCredentialsSaved(""); }} maxLength={4} placeholder="4-digit PIN" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" style={{ fontFamily: "'DM Mono', monospace" }} />
                  </div>
                  <div className="border-t border-border pt-4">
                    <p className="text-sm font-semibold mb-1">Venue Login</p>
                    <p className="text-xs text-muted-foreground mb-3">These credentials are used on the venue email/password sign-in screen.</p>
                    {currentStaff?.role === "owner" ? (
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs text-muted-foreground mb-1 block">Login Email</label>
                          <input type="email" value={loginEmailForm} onChange={(e) => { setLoginEmailForm(e.target.value); setCredentialsError(""); setCredentialsSaved(""); }} placeholder="owner@yourvenue.co.za" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs text-muted-foreground mb-1 block">New Password</label>
                            <input type="password" value={newLoginPassword} onChange={(e) => { setNewLoginPassword(e.target.value); setCredentialsError(""); setCredentialsSaved(""); }} placeholder="Minimum 6 characters" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                          </div>
                          <div>
                            <label className="text-xs text-muted-foreground mb-1 block">Confirm Password</label>
                            <input type="password" value={confirmLoginPassword} onChange={(e) => { setConfirmLoginPassword(e.target.value); setCredentialsError(""); setCredentialsSaved(""); }} placeholder="Repeat password" className="w-full rounded-lg bg-white/5 border border-border px-3 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary/50" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-border bg-white/5 px-3 py-2.5 text-xs text-muted-foreground">
                        Only the owner account can change the venue login email and password. Managers can still update their own PIN above.
                      </div>
                    )}
                  </div>
                  <button onClick={saveCredentials} disabled={credentialsSaving || !currentStaff} className="w-full rounded-xl bg-primary text-primary-foreground py-3 text-sm font-bold tracking-widest transition-all hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>
                    {credentialsSaving ? "SAVING ACCESS..." : "SAVE ACCESS CREDENTIALS"}
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Credit Settings</p>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold">Allow Credits</p>
                    <p className="text-xs text-muted-foreground">When disabled, all credit options (on-account, settlement, deposit, creditors) are hidden from checkout and new tabs.</p>
                  </div>
                  <button onClick={() => updateConfig({ allowCredits: !config.allowCredits })} className={`w-12 h-6 rounded-full relative shrink-0 ${config.allowCredits ? "bg-primary" : "bg-white/10"}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${config.allowCredits ? "left-[26px]" : "left-0.5"}`} />
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Sales Rules</p>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold">Allow Zero Sales</p>
                    <p className="text-xs text-muted-foreground">Permit checkout when the sale total is {defaultCurrency(config).symbol}0.00. Turn this off to block zero-value sales.</p>
                  </div>
                  <button onClick={() => updateConfig({ allowZeroSales: !config.allowZeroSales })} className={`w-12 h-6 rounded-full relative shrink-0 ${config.allowZeroSales ? "bg-primary" : "bg-white/10"}`}>
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${config.allowZeroSales ? "left-[26px]" : "left-0.5"}`} />
                  </button>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5 mb-4">
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-3" style={{ fontFamily: "'DM Mono', monospace" }}>Account</p>
                <div className="space-y-1.5 text-sm">{[["Email",tenant.email],["Member Since",fmtDate(tenant.createdAt)],["Tenant ID",tenant.id]].map(([l,v])=><div key={l} className="flex justify-between"><span className="text-muted-foreground">{l}</span><span style={{ fontFamily: "'DM Mono', monospace" }} className="text-foreground truncate max-w-[60%] text-right">{v}</span></div>)}</div>
              </div>
              <div className="rounded-xl border border-border bg-card/30 p-5">
                <div className="flex items-center gap-2 mb-3"><Bell size={13} className="text-primary" /><p className="text-xs text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Changelog</p></div>
                <div className="space-y-4">{CHANGELOG.map((r) => <div key={r.version}><div className="flex items-center justify-between mb-1.5"><span className="text-sm font-bold text-primary" style={{ fontFamily: "'DM Mono', monospace" }}>v{r.version}</span><span className="text-[10px] text-muted-foreground">{r.date}</span></div><ul className="space-y-0.5">{r.notes.map((n)=><li key={n} className="flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle size={10} className="text-primary shrink-0" />{n}</li>)}</ul></div>)}</div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT DISPLAY
// ─────────────────────────────────────────────────────────────────────────────

function ClientDisplay({ activeTab, tenant, onBack }: { activeTab: Tab | null; tenant: Tenant; onBack: () => void; }) {
  const configuredCurrency = defaultCurrency(tenant.config);
  const parts = splitVat(activeTab ? calcSubtotal(activeTab.orders, tenant.config.currencies) : 0, tenant.config);
  const sub = parts.subtotal;
  const tax = parts.tax;
  const total = parts.total;
  const totalConverted = fromBase(total, configuredCurrency.code, tenant.config.currencies);
  const prepaid = activeTab?.prepaid ?? 0;
  const balance = prepaid - totalConverted;
  const [now, setNow] = useState(new Date());
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(id); }, []);

  return (
    <div className="h-screen w-screen bg-background flex flex-col items-center justify-center relative overflow-hidden" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <button onClick={onBack} className="absolute top-4 left-4 flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft size={14} /> Back to POS</button>
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ backgroundImage: "radial-gradient(circle at 2px 2px, #f0e6d3 1px, transparent 0)", backgroundSize: "40px 40px" }} />
      <div className="text-center mb-10">
        <TenantBrandMark businessInfo={tenant.businessInfo} size="lg" className="mx-auto mb-3" />
        <h1 className="text-4xl font-black tracking-wider" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tenant.businessInfo.name.toUpperCase()}</h1>
        <p className="text-muted-foreground text-sm mt-1" style={{ fontFamily: "'DM Mono', monospace" }}>{fmtTime(now)}</p>
      </div>
      {activeTab ? (
        <div className="w-full max-w-md px-6">
          <div className="rounded-2xl border border-border bg-card/60 backdrop-blur-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex justify-between items-center">
              <div><p className="text-xs text-muted-foreground tracking-widest uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>Order</p><p className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{activeTab.name}</p></div>
              {prepaid > 0 && <div className="text-right"><p className="text-[10px] text-muted-foreground uppercase tracking-widest" style={{ fontFamily: "'DM Mono', monospace" }}>Prepaid</p><p className="text-lg font-bold text-green-400" style={{ fontFamily: "'DM Mono', monospace" }}>{configuredCurrency.symbol}{prepaid.toFixed(2)}</p></div>}
            </div>
            <div className="px-6 py-3 max-h-56 overflow-y-auto space-y-2">
              {activeTab.orders.length === 0 ? <p className="text-sm text-muted-foreground text-center py-6">Your order will appear here…</p> : activeTab.orders.map((o) => {
                const shot = tenant.menu.find((item) => item.id === o.menuItem.id)?.image;
                return <div key={o.menuItem.id} className="flex items-center justify-between gap-3"><p className="text-sm font-medium flex items-center gap-2 min-w-0">{shot && <img src={shot} alt="" className="h-8 w-8 object-contain shrink-0" />}<span className="truncate">{o.qty}× {o.menuItem.name}</span></p><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(toBase(o.menuItem.price, o.menuItem.currencyCode, tenant.config.currencies) * o.qty, configuredCurrency)}</span></div>;
              })}
            </div>
            {activeTab.orders.length > 0 && (
              <div className="px-6 py-4 border-t border-border space-y-1 bg-white/2">
                <div className="flex justify-between text-sm text-muted-foreground"><span>Subtotal</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(sub, configuredCurrency)}</span></div>
                {tax > 0 && <div className="flex justify-between text-sm text-muted-foreground"><span>VAT</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(tax, configuredCurrency)}</span></div>}
                <div className="flex justify-between text-lg font-bold text-primary"><span>TOTAL</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(total, configuredCurrency)}</span></div>
                {prepaid > 0 && <div className={`flex justify-between text-sm font-bold ${balance >= 0 ? "text-green-400" : "text-red-400"}`}><span>{balance >= 0 ? "Change Due" : "Balance Owed"}</span><span style={{ fontFamily: "'DM Mono', monospace" }}>{configuredCurrency.symbol}{Math.abs(balance).toFixed(2)}</span></div>}
              </div>
            )}
          </div>
        </div>
      ) : <p className="text-muted-foreground text-lg">Welcome! Your bartender will be right with you.</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// POS VIEW
// ─────────────────────────────────────────────────────────────────────────────

let _tabSeq = 10;

function openWalkInTab(): Tab {
  _tabSeq++;
  return { id: `t${_tabSeq}`, name: "Walk-in", orders: [], opened: new Date() };
}

function staffCanOpenTabs(tenant: Tenant, staffId: string) {
  const staff = tenant.staff.find((member) => member.id === staffId);
  return (staff?.permissions ?? defaultPermissionsForRole(staff?.role ?? "bartender")).openTabs;
}

function openingTabs(tenant: Tenant, staffId: string): { tabs: Tab[]; activeTabId: string | null } {
  const restoredTabs = hydrateTabs(tenant.config.posState?.tabs);
  if (restoredTabs.length > 0) {
    const restoredActive = tenant.config.posState?.activeTabId ?? null;
    return {
      tabs: restoredTabs,
      activeTabId: restoredActive && restoredTabs.some((tab) => tab.id === restoredActive) ? restoredActive : restoredTabs[0]?.id ?? null,
    };
  }
  if (!staffCanOpenTabs(tenant, staffId)) return { tabs: [], activeTabId: null };
  const tab = openWalkInTab();
  return { tabs: [tab], activeTabId: tab.id };
}

export function POSView({ tenant, staffId, onTenantChange, onSalePersisted, onAdmin, onClient, onLogout }: { tenant: Tenant; staffId: string; onTenantChange: (t: Tenant) => void; onSalePersisted: (sale: SaleRecord, updated: Tenant) => void | Promise<void>; onAdmin: () => void; onClient: () => void; onLogout: () => void; }) {
  const [opening] = useState(() => openingTabs(tenant, staffId));
  const [tabs, setTabs] = useState<Tab[]>(opening.tabs);
  const tabsRef = useRef(tabs);
  const [activeTabId, setActiveTabId] = useState<string | null>(opening.activeTabId);
  const [activeCategory, setActiveCategory] = useState("All");
  const [payingTab, setPayingTab] = useState<Tab | null>(null);
  const [showNewTab, setShowNewTab] = useState(false);
  const [showCashUp, setShowCashUp] = useState(false);
  const [cashDate, setCashDate] = useState(() => businessDateKey(new Date()));
  const [cashStaffId, setCashStaffId] = useState(staffId);
  const [cashCounts, setCashCounts] = useState<Record<string, { openingFloat: string; expenses: string; removals: string; actualClosing: string }>>({});
  const [cashError, setCashError] = useState("");
  const [cashClosing, setCashClosing] = useState(false);
  const cashLock = useRef(createClickLock());
  const online = useOnline();
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [pendingSale, setPendingSale] = useState<SaleRecord | null>(null);
  const [scanValue, setScanValue] = useState("");
  const [now, setNow] = useState(new Date());
  const tenantRef = useRef(tenant);
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(id); }, []);
  useEffect(() => {
    if (!showCashUp) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [showCashUp]);

  useEffect(() => {
    tenantRef.current = tenant;
  }, [tenant]);

  const openedFor = useRef(`${tenant.id}:${staffId}`);
  useEffect(() => {
    const key = `${tenant.id}:${staffId}`;
    if (openedFor.current === key) return;
    openedFor.current = key;
    const restored = openingTabs(tenant, staffId);
    tabsRef.current = restored.tabs;
    setTabs(restored.tabs);
    setActiveTabId(restored.activeTabId);
  }, [tenant.id, staffId]);

  useEffect(() => {
    const maxTabSeq = tabs.reduce((max, tab) => {
      const match = /^t(\d+)$/.exec(tab.id);
      const seq = match ? Number(match[1]) : 0;
      return Math.max(max, seq);
    }, 0);
    if (maxTabSeq > _tabSeq) _tabSeq = maxTabSeq;
  }, [tabs]);

  useEffect(() => {
    const normalizedActiveTabId = activeTabId && tabs.some((tab) => tab.id === activeTabId) ? activeTabId : null;
    const nextPosState: PersistedPosState = { tabs: serializeTabs(tabs), activeTabId: normalizedActiveTabId };
    const currentPosState = tenantRef.current.config.posState ?? { tabs: [], activeTabId: null };

    if (JSON.stringify(currentPosState) === JSON.stringify(nextPosState)) return;

    onTenantChange({
      ...tenantRef.current,
      config: {
        ...tenantRef.current.config,
        posState: nextPosState,
      },
    });
  }, [tabs, activeTabId, onTenantChange]);

  const { config, menu } = tenant;
  const staff = tenant.staff.find((s) => s.id === staffId);
  const permissions = staff?.permissions ?? defaultPermissionsForRole(staff?.role ?? "bartender");
  useEffect(() => {
    if (!cashClosing || adjustingId) return;
    const cashierId = permissions.viewSales ? cashStaffId : staffId;
    const present = (tenant.config.cashUps ?? []).some((entry) => entry.status === "completed" && entry.businessDate === cashDate && entry.staffId === cashierId);
    if (present) return;
    cashLock.current.release();
    setCashClosing(false);
  }, [cashClosing, adjustingId, cashDate, cashStaffId, staffId, permissions.viewSales, tenant]);
  const configuredCurrency = defaultCurrency(config);
  const enabledCats = ["All", ...config.categories.filter((c) => c.enabled).map((c) => c.name)];
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  useEffect(() => { if (!enabledCats.includes(activeCategory)) setActiveCategory("All"); }, [config.categories]);

  const filtered = activeCategory === "All" ? menu.filter((m) => enabledCats.includes(m.category)) : menu.filter((m) => m.category === activeCategory);

  function getReservedQty(itemId: string, tabsState: Tab[]) {
    return tabsState.reduce((sum, tab) => sum + tab.orders.reduce((tabSum, order) => order.menuItem.id === itemId ? tabSum + order.qty : tabSum, 0), 0);
  }

  function getRemainingStock(item: MenuItem, tabsState: Tab[]) {
    if (item.stock === -1) return -1;
    return item.stock - getReservedQty(item.id, tabsState);
  }

  function notifyAdded(name: string, qty: number) {
    toast.success(cartAddedMessage(name, qty), { duration: 2500, className: "pos-toast" });
  }

  function notifyAddFailed(message: string) {
    toast.error(message, { duration: 2500, className: "pos-toast" });
  }

  function reportAdd(result: "blocked" | "no-tab" | "stock" | "added", name: string) {
    if (result === "no-tab") notifyAddFailed("Open a tab before adding a product.");
    if (result === "stock") notifyAddFailed(`${name.trim() || "Product"} could not be added. Not enough stock.`);
  }

  function addToOrder(item: MenuItem, qty = 1) {
    if (!permissions.editOrders || qty < 1) return "blocked" as const;
    if (!activeTabId) return "no-tab" as const;
    const prev = tabsRef.current;
    if (item.stock !== -1 && getRemainingStock(item, prev) < qty) return "stock" as const;
    const next = prev.map((tab) => {
      if (tab.id !== activeTabId) return tab;
      const existing = tab.orders.find((o) => o.menuItem.id === item.id);
      if (existing) return { ...tab, orders: tab.orders.map((o) => o.menuItem.id === item.id ? { ...o, qty: o.qty + qty } : o) };
      const ordered = item.image ? { ...item, image: null } : item;
      return { ...tab, orders: [...tab.orders, { menuItem: ordered, qty }] };
    });
    tabsRef.current = next;
    setTabs(next);
    notifyAdded(item.name, qty);
    return "added" as const;
  }

  function applyScan() {
    const needle = scanValue.trim().toLowerCase();
    if (!needle) return;
    setScanValue("");
    const item = menu.find((entry) => entry.id.toLowerCase() === needle || entry.name.toLowerCase() === needle);
    if (!item) {
      notifyAddFailed("No product matches that scan.");
      return;
    }
    reportAdd(addToOrder(item), item.name);
  }

  function changeQty(tabId: string, itemId: string, delta: number) {
    if (!permissions.editOrders || delta === 0) return;
    const prev = tabsRef.current;
    const tab = prev.find((entry) => entry.id === tabId);
    const line = tab?.orders.find((order) => order.menuItem.id === itemId);
    if (delta > 0) {
      const item = menu.find((entry) => entry.id === itemId);
      if (!line || (item && item.stock !== -1 && getRemainingStock(item, prev) < delta)) {
        notifyAddFailed(`${(line?.menuItem.name || item?.name || "Product").trim() || "Product"} could not be added. Not enough stock.`);
        return;
      }
    }
    const next = prev.map((entry) => { if (entry.id !== tabId) return entry; return { ...entry, orders: entry.orders.map((o) => o.menuItem.id === itemId ? { ...o, qty: o.qty + delta } : o).filter((o) => o.qty > 0) }; });
    tabsRef.current = next;
    setTabs(next);
    if (delta > 0 && line) notifyAdded(line.menuItem.name, delta);
  }

  function createTab(name: string, prepaid?: number, customerId?: string) {
    if (!permissions.openTabs) return;
    _tabSeq++;
    const t: Tab = { id: `t${_tabSeq}`, name, orders: [], opened: new Date(), prepaid, customerId };
    const next = [...tabsRef.current, t];
    tabsRef.current = next;
    setTabs(next); setActiveTabId(t.id); setShowNewTab(false);
  }

  function closeTabById(id: string) {
    if (!permissions.openTabs) return;
    const next = tabsRef.current.filter((t) => t.id !== id);
    if (next.length === 0) {
      const tab = openWalkInTab();
      tabsRef.current = [tab];
      setTabs([tab]);
      setActiveTabId(tab.id);
      return;
    }
    tabsRef.current = next;
    setTabs(next);
    if (activeTabId === id) setActiveTabId(null);
  }

  async function handlePaymentComplete(sale: SaleRecord) {
    const keepsOpenOrder = sale.accountAction === "settlement" || sale.accountAction === "deposit";
    const creditDelta = customerCreditDelta(
      sale.accountAction,
      sale.total,
      toBase(sale.accountAmount ?? 0, sale.currencyCode, tenant.config.currencies),
    );
    const movesSpend = sale.accountAction === "purchase" || sale.accountAction === "on-account" || !sale.accountAction;
    let updated = { ...tenant, sales: [sale, ...tenant.sales] };
    if (sale.customerId) {
      updated = {
        ...updated,
        customers: tenant.customers.map((customer) => customer.id === sale.customerId
          ? {
            ...customer,
            totalSpent: customer.totalSpent + (movesSpend ? sale.total : 0),
            visits: customer.visits + (movesSpend ? 1 : 0),
            creditBalance: roundMoney((customer.creditBalance ?? 0) + creditDelta),
          }
          : customer),
      };
    }
    await onSalePersisted(sale, updated);
    if (!keepsOpenOrder && payingTab) closeTabById(payingTab.id);
    setPayingTab(null);
    if (!keepsOpenOrder) setPendingSale(sale);
  }

  const orderParts = splitVat(activeTab ? calcSubtotal(activeTab.orders, config.currencies) : 0, config);
  const subtotal = orderParts.subtotal;
  const tax = orderParts.tax;
  const total = orderParts.total;
  const totalConverted = fromBase(total, configuredCurrency.code, config.currencies);
  const prepaid = activeTab?.prepaid ?? 0;
  const balance = prepaid > 0 ? prepaid - totalConverted : 0;

  return (
    <div className="pos-shell h-screen w-screen overflow-hidden flex flex-col bg-background text-foreground select-none" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <header className="flex items-center justify-between gap-3 flex-wrap px-4 sm:px-5 py-3 border-b border-border bg-card/60 backdrop-blur-sm z-10 shrink-0">
        <div className="flex items-center gap-2.5">
          <TenantBrandMark businessInfo={tenant.businessInfo} size="sm" />
          <span className="text-base font-black tracking-wider hidden sm:block" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{tenant.businessInfo.name.toUpperCase()}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <div className="hidden md:flex items-center gap-1 text-xs text-muted-foreground border border-border rounded-lg px-3 py-1.5"><Users size={12} /> {tabs.length}</div>
          <div className="hidden sm:flex items-center gap-1 text-xs text-muted-foreground border border-border rounded-lg px-3 py-1.5" style={{ fontFamily: "'DM Mono', monospace" }}><Clock size={12} /> {fmtTime(now)}</div>
          {staff && <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-lg px-3 py-1.5"><User size={12} /> {staff.name.split(" ")[0]}</div>}
          {!online && <div role="status" className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-950/40 px-3 py-1.5 text-xs text-amber-200">Offline</div>}
          <button onClick={() => { setCashDate(businessDateKey(new Date())); setCashStaffId(staffId); setCashCounts({}); cashLock.current.release(); setCashClosing(false); setCashError(""); setAdjustingId(null); setShowCashUp(true); }} disabled={!permissions.chargeTabs && !permissions.viewSales} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Wallet size={12} /> Cash-up</button>
          <button onClick={onClient} disabled={!permissions.useClientDisplay} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Monitor size={12} /></button>
          <button onClick={onAdmin} disabled={!permissions.adminAccess} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Settings size={12} /></button>
          <button onClick={onLogout} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-red-400 hover:border-red-900/30 transition-colors"><LogOut size={12} /></button>
        </div>
      </header>
      <div className="flex flex-col lg:flex-row flex-1 overflow-hidden">
        {/* Tabs sidebar */}
        <aside className="w-full lg:w-48 lg:shrink-0 max-h-40 lg:max-h-none border-b lg:border-b-0 lg:border-r border-border bg-card/30 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-4 pb-2"><span className="text-[10px] font-semibold tracking-widest text-muted-foreground uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>Open Tabs</span><button onClick={()=>setShowNewTab(true)} disabled={!permissions.openTabs} className="rounded-md w-6 h-6 flex items-center justify-center bg-primary/20 text-primary hover:bg-primary/30 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Plus size={13} /></button></div>
          <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
            {tabs.map((tab) => { const isActive = tab.id === activeTabId; const t = splitVat(calcSubtotal(tab.orders, config.currencies), config).total; const pp = tab.prepaid ?? 0; return (
              <button key={tab.id} onClick={()=>setActiveTabId(tab.id)} className={`w-full text-left rounded-lg px-3 py-2.5 transition-all ${isActive?"bg-primary/15 border border-primary/25":"border border-transparent hover:bg-white/5"}`}>
                <div className="flex items-start justify-between"><span className={`text-sm font-semibold truncate ${isActive?"text-primary":"text-foreground"}`}>{tab.name}</span><div className="flex items-center gap-1">{tab.customerId&&<span className="text-[9px] text-amber-300 font-bold ml-1 shrink-0">CR</span>}{pp>0&&<span className="text-[9px] text-green-400 font-bold ml-1 shrink-0">PP</span>}</div></div>
                <div className="flex justify-between mt-0.5"><span className="text-[10px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{elapsed(tab.opened)}</span><span className="text-[11px] text-muted-foreground" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(t, configuredCurrency)}</span></div>
              </button>
            ); })}
            {tabs.length === 0 && <p className="text-xs text-muted-foreground text-center py-8 px-2">No open tabs.</p>}
          </div>
          <div className="px-2 pb-3"><button onClick={()=>setShowNewTab(true)} disabled={!permissions.openTabs} className="w-full rounded-lg border border-dashed border-primary/25 py-2.5 text-xs text-primary/70 hover:border-primary/40 hover:text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed">+ New Tab</button></div>
        </aside>

        {/* Menu */}
        <main className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center gap-1 px-4 pt-3 pb-2.5 border-b border-border shrink-0 overflow-x-auto">
            <input aria-label="Scan product" value={scanValue} onChange={(e) => setScanValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyScan(); } }} placeholder="Scan or type a product" autoComplete="off" spellCheck={false} className="mr-2 h-8 w-44 shrink-0 rounded-lg bg-white/5 border border-border px-3 text-xs text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:border-primary/50" />
            {enabledCats.map((cat) => <button key={cat} onClick={()=>setActiveCategory(cat)} className={`shrink-0 h-8 rounded-lg px-3.5 text-xs font-bold transition-colors ${activeCategory===cat?"bg-primary text-primary-foreground":"text-muted-foreground hover:text-foreground hover:bg-white/5"}`} style={{ fontFamily: "'Barlow Condensed', sans-serif", letterSpacing: "0.04em" }}>{cat.toUpperCase()}</button>)}
          </div>
          {!activeTabId && <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg bg-primary/8 border border-primary/20 px-4 py-2 text-xs text-primary/80"><AlertCircle size={13} /> Select or open a tab to start ordering</div>}
          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-4">
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {filtered.map((item) => {
                const remainingStock = getRemainingStock(item, tabs);
                const oos = item.stock !== -1 && remainingStock <= 0;
                const negativeSales = item.stock !== -1 && remainingStock < 0;
                const oqty = activeTab?.orders.find((o) => o.menuItem.id === item.id)?.qty ?? 0;
                const cannotEdit = !permissions.editOrders;
                return (
                  <button key={item.id} aria-label={`Add ${item.name}`} onClick={() => reportAdd(addToOrder(item), item.name)} disabled={cannotEdit}
                    className={`group relative text-left rounded-xl border p-3 transition-colors active:bg-primary/10 ${negativeSales ? "border-red-500/50 bg-red-950/25 ring-1 ring-red-500/40" : oos ? "border-amber-500/40 bg-amber-950/20 ring-1 ring-amber-500/30 cursor-pointer" : cannotEdit ? "border-border/50 bg-card/40 opacity-50 cursor-not-allowed" : !activeTabId ? "border-border/50 bg-card/40 opacity-70 cursor-pointer" : oqty > 0 ? "border-primary/40 bg-primary/5 hover:border-primary/50 cursor-pointer" : "border-border bg-card hover:border-primary/30 hover:bg-primary/5 cursor-pointer"}`}>
                    {item.image && (
                      <div className="relative mb-2 flex h-28 items-center justify-center rounded-lg overflow-hidden bg-[radial-gradient(ellipse_at_center,rgba(240,230,211,0.16),transparent_68%)]">
                        <TillPhoto src={item.image} className="mx-auto max-h-full max-w-full object-contain object-center drop-shadow-[0_10px_14px_rgba(0,0,0,0.55)]" />
                      </div>
                    )}
                    {item.popular&&!negativeSales&&!oos&&<span className="absolute top-2.5 right-2.5 text-[9px] font-bold text-primary/80 uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>HOT</span>}
                    {negativeSales&&<span className="absolute top-2.5 right-2.5 text-[9px] font-bold text-red-300 uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>NEGATIVE SALES</span>}
                    {oos&&!negativeSales&&<span className="absolute top-2.5 right-2.5 text-[9px] font-bold text-amber-300 uppercase" style={{ fontFamily: "'DM Mono', monospace" }}>ZERO STOCK</span>}
                    {oqty>0&&!negativeSales&&!oos&&<span className={`absolute ${item.image ? "top-5 left-5" : "top-2.5 right-2.5"} w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center`}>{oqty}</span>}
                    <p className={`text-sm font-semibold text-foreground leading-tight ${item.image ? "text-center" : "pr-6"}`} style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: "0.92rem" }}>{item.name}</p>
                    <p className={`text-[11px] text-muted-foreground mt-0.5 line-clamp-1 ${item.image ? "text-center" : ""}`}>{item.description}</p>
                    <div className="flex items-end justify-between mt-2">
                      <p className="text-sm font-bold text-primary tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{(config.currencies.find((currency) => currency.code === (item.currencyCode ?? config.defaultCurrencyCode))?.symbol ?? configuredCurrency.symbol)}{item.price.toFixed(2)}</p>
                      {item.stock!==-1&&<p className={`text-[10px] ${negativeSales ? "text-red-300 font-semibold" : oos ? "text-amber-300 font-semibold" : "text-muted-foreground"}`} style={{ fontFamily: "'DM Mono', monospace" }}>{negativeSales ? `${Math.abs(remainingStock)} below stock` : oos ? "0 left" : `${remainingStock} left`}</p>}
                    </div>
                    {negativeSales && (
                      <p className="mt-1 text-[10px] text-red-300" style={{ fontFamily: "'DM Mono', monospace" }}>
                        Cashier alert: this product is on negative sales.
                      </p>
                    )}
                  </button>
                );
              })}
              {filtered.length === 0 && <div className="col-span-full text-center py-16 text-muted-foreground"><Package size={28} className="mx-auto mb-2 opacity-20" /><p className="text-sm">No products in this category.</p></div>}
            </div>
          </div>
        </main>

        {/* Order panel */}
        <aside className="w-full lg:w-64 lg:shrink-0 max-h-80 lg:max-h-none border-t lg:border-t-0 lg:border-l border-border bg-card/50 flex flex-col overflow-hidden">
          {activeTab ? (
            <>
              <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border shrink-0">
                <div><p className="text-[10px] text-muted-foreground tracking-widest uppercase mb-0.5" style={{ fontFamily: "'DM Mono', monospace" }}>{activeTab.prepaid?"Pre-Paid Tab":"Active Tab"}</p><h2 className="text-lg font-bold leading-none" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>{activeTab.name}</h2></div>
                <button onClick={()=>{if(window.confirm(`Close tab for ${activeTab.name}?`))closeTabById(activeTab.id);}} disabled={!permissions.openTabs} className="p-1.5 text-muted-foreground hover:text-red-400 hover:bg-red-400/10 rounded-md transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Trash2 size={14} /></button>
              </div>
              {activeTab.prepaid && activeTab.prepaid > 0 && (
                <div className={`mx-3 mt-2 rounded-lg px-3 py-2 text-xs flex items-center justify-between ${balance>=0?"bg-green-400/10 border border-green-400/20":"bg-red-400/10 border border-red-400/20"}`}>
                  <span className="text-muted-foreground">Prepaid {configuredCurrency.symbol}{activeTab.prepaid.toFixed(2)}</span>
                  <span className={`font-bold ${balance>=0?"text-green-400":"text-red-400"}`} style={{ fontFamily: "'DM Mono', monospace" }}>{balance>=0?`${configuredCurrency.symbol}${balance.toFixed(2)} bal`:`${configuredCurrency.symbol}${Math.abs(balance).toFixed(2)} owed`}</span>
                </div>
              )}
              <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
                {activeTab.orders.length === 0 ? <div className="text-center py-10"><ShoppingBag size={26} className="text-muted-foreground/25 mx-auto mb-2" /><p className="text-xs text-muted-foreground">No items yet. Tap a product to add it.</p></div> :
                  activeTab.orders.map((o) => {
                    const tracked = menu.find((menuItem) => menuItem.id === o.menuItem.id);
                    const negative = !!tracked && tracked.stock !== -1 && getRemainingStock(tracked, tabs) < 0;
                    return (
                    <div key={o.menuItem.id} className={`flex items-center gap-2 rounded-lg px-3 py-2 ${negative ? "bg-red-950/20 border border-red-500/25" : "bg-white/3 border border-white/5"}`}>
                      <div className="flex-1 min-w-0"><p className="text-xs font-medium truncate">{o.menuItem.name}</p><p className="text-[10px] text-muted-foreground tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(toBase(o.menuItem.price, o.menuItem.currencyCode, config.currencies), configuredCurrency)} ea</p></div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button aria-label={`Remove one ${o.menuItem.name}`} onClick={()=>changeQty(activeTab.id,o.menuItem.id,-1)} disabled={!permissions.editOrders} className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/15 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Minus size={10} /></button>
                        <span aria-label={`Quantity ${o.qty}`} className="text-xs font-bold min-w-5 px-0.5 text-center tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{o.qty}</span>
                        <button aria-label={`Add one ${o.menuItem.name}`} onClick={()=>changeQty(activeTab.id,o.menuItem.id,1)} disabled={!permissions.editOrders || !tracked} className="w-6 h-6 rounded-md bg-white/5 hover:bg-white/15 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed"><Plus size={10} /></button>
                      </div>
                      <span className="text-xs font-semibold min-w-16 text-right shrink-0 tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(toBase(o.menuItem.price, o.menuItem.currencyCode, config.currencies) * o.qty, configuredCurrency)}</span>
                    </div>
                    );
                  })}
              </div>
              {activeTab.orders.some((o) => {
                const tracked = menu.find((item) => item.id === o.menuItem.id);
                return !!tracked && tracked.stock !== -1 && getRemainingStock(tracked, tabs) < 0;
              }) && (
                <div className="mx-3 mt-1 rounded-lg border border-red-500/30 bg-red-950/20 px-3 py-2 text-xs text-red-300 flex items-center gap-1.5">
                  <AlertCircle size={12} /> Cashier notice: one or more products are on negative sales.
                </div>
              )}
              {activeTab.orders.length > 0 && (
                <div className="px-3 py-2 border-t border-border space-y-0.5 shrink-0">
                  <div className="flex justify-between text-xs text-muted-foreground px-1"><span>Subtotal</span><span className="tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(subtotal, configuredCurrency)}</span></div>
                  {config.vatEnabled && <div className="flex justify-between text-xs text-muted-foreground px-1"><span>VAT ({config.vatRate}%)</span><span className="tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(tax, configuredCurrency)}</span></div>}
                  <div className="flex justify-between text-sm font-bold px-1 pt-1 border-t border-border"><span>Total</span><span className="text-primary tabular-nums" style={{ fontFamily: "'DM Mono', monospace" }}>{fmt(total, configuredCurrency)}</span></div>
                </div>
              )}
              <div className="px-3 pb-4 pt-2 shrink-0">
                <button onClick={()=>setPayingTab(activeTab)} disabled={activeTab.orders.length===0 || !permissions.chargeTabs} className="w-full rounded-xl bg-primary text-primary-foreground py-3.5 text-sm font-bold tracking-widest transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-2" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}><CreditCard size={15} /> CHARGE TAB</button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-5 gap-3"><Receipt size={32} className="text-muted-foreground/20" /><p className="text-xs text-muted-foreground">Select or open a tab.</p><button onClick={()=>setShowNewTab(true)} disabled={!permissions.openTabs} className="rounded-lg bg-primary/15 border border-primary/25 text-primary text-xs font-semibold px-4 py-2 hover:bg-primary/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed">+ Open New Tab</button></div>
          )}
        </aside>
      </div>

      {showCashUp && (() => {
        const tillSales = tenant.sales.map((sale) => ({
          id: sale.id,
          staffId: sale.staffId,
          timestamp: sale.timestamp,
          paymentMethod: sale.paymentMethod,
          currencyCode: sale.currencyCode,
          total: sale.total,
          totalConverted: sale.totalConverted,
          accountAction: sale.accountAction,
          accountAmount: sale.accountAmount,
          voided: sale.voided,
        }));
        const cashierId = permissions.viewSales ? cashStaffId : staffId;
        const daySales = tillSales.filter((sale) => businessDateKey(sale.timestamp instanceof Date ? sale.timestamp : new Date(sale.timestamp)) === cashDate && sale.staffId === cashierId);
        const codes = Array.from(new Set([configuredCurrency.code, ...daySales.map((sale) => sale.currencyCode || "ZAR")]));
        const counts = codes.map((currencyCode) => ({
          currencyCode,
          openingFloat: Math.max(0, Number(cashCounts[currencyCode]?.openingFloat) || 0),
          expenses: Math.max(0, Number(cashCounts[currencyCode]?.expenses) || 0),
          removals: Math.max(0, Number(cashCounts[currencyCode]?.removals) || 0),
          actualClosing: Math.max(0, Number(cashCounts[currencyCode]?.actualClosing) || 0),
        }));
        const summary = summarizeCashUp(tillSales, cashDate, cashierId, counts);
        const saved = (config.cashUps ?? []).find((entry) => entry.status === "completed" && entry.businessDate === cashDate && entry.staffId === cashierId);
        const history = (config.cashUps ?? []).filter((entry) => entry.businessDate === cashDate);
        const shown = saved && !adjustingId ? saved.currencies : summary.currencies;
        const money = (code: string, value: number) => `${config.currencies.find((currency) => currency.code === code)?.symbol ?? ""}${value.toFixed(2)}`;
        const setCount = (code: string, field: "openingFloat" | "expenses" | "removals" | "actualClosing", value: string) => {
          setCashCounts((current) => ({ ...current, [code]: { openingFloat: "", expenses: "", removals: "", actualClosing: "", ...current[code], [field]: value } }));
        };
        const closeDay = () => {
          if (cashClosing || !cashLock.current.claim()) return;
          setCashClosing(true);
          const record: CashUpRecord = {
            id: uid(),
            businessDate: cashDate,
            staffId: cashierId,
            staffName: tenant.staff.find((member) => member.id === cashierId)?.name ?? cashierId,
            status: adjustingId ? "adjustment" : "completed",
            adjustsId: adjustingId ?? undefined,
            createdAt: new Date().toISOString(),
            salesTotal: summary.salesTotal,
            currencies: summary.currencies,
          };
          const result = submitCashUp(config.cashUps ?? [], record, { staffId, canCloseOthers: permissions.viewSales });
          if ("error" in result) {
            cashLock.current.release();
            setCashClosing(false);
            setCashError(result.error);
            return;
          }
          onTenantChange({ ...tenant, config: { ...config, cashUps: result.cashUps } });
          setCashCounts({});
          setCashError("");
          setAdjustingId(null);
          toast.success("Cash-up saved");
        };
        const requestCloseCashUp = () => {
          const dirty = Object.values(cashCounts).some((row) => {
            const count = row as { openingFloat?: string; expenses?: string; removals?: string; actualClosing?: string };
            return count.openingFloat || count.expenses || count.removals || count.actualClosing;
          });
          if (dirty && !window.confirm("Close without saving this cash-up?")) return;
          cashLock.current.release();
          setCashClosing(false);
          setShowCashUp(false);
        };
        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4">
            <div autoFocus tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") requestCloseCashUp(); }} className="w-full sm:max-w-3xl max-h-[100vh] sm:max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-border bg-card p-4 sm:p-5 outline-none">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h2 className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>Daily cash-up</h2>
                <button onClick={requestCloseCashUp} className="text-muted-foreground hover:text-foreground" aria-label="Close cash-up"><X size={18} /></button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                <input type="date" aria-label="Business date" value={cashDate} onChange={(event) => { setCashDate(event.target.value); setCashCounts({}); cashLock.current.release(); setCashClosing(false); setAdjustingId(null); setCashError(""); }} className="rounded-lg bg-white/5 border border-border px-3 py-2 text-sm" />
                <select aria-label="Cashier" value={cashierId} onChange={(event) => { setCashStaffId(event.target.value); setCashCounts({}); cashLock.current.release(); setCashClosing(false); setAdjustingId(null); setCashError(""); }} disabled={!permissions.viewSales} className="rounded-lg bg-popover border border-border px-3 py-2 text-sm">
                  {(permissions.viewSales ? tenant.staff : tenant.staff.filter((member) => member.id === staffId)).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                </select>
              </div>
              <p className="text-sm mb-3">Sales {(config.currencies.find((currency) => currency.rate === 1) ?? configuredCurrency).symbol}{(saved && !adjustingId ? saved.salesTotal : summary.salesTotal).toFixed(2)} · {saved && !adjustingId ? "Closed" : adjustingId ? "Adjustment" : "Open"}</p>
              {shown.map((row) => (
                <div key={row.currencyCode} className="rounded-xl border border-border p-3 mb-3">
                  <p className="text-sm font-semibold mb-2">{row.currencyCode}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <p>Cash {money(row.currencyCode, row.cashSales)}</p>
                    <p>Cash in {money(row.currencyCode, row.cashIn)}</p>
                    <p>Card {money(row.currencyCode, row.cardSales)}</p>
                    <p>Account {money(row.currencyCode, row.accountSales)}</p>
                    <p>Other {money(row.currencyCode, row.otherSales)}</p>
                    <p>Refunds {money(row.currencyCode, row.refunds)}</p>
                    <p>Voids {money(row.currencyCode, row.voids)}</p>
                  </div>
                  {(!saved || adjustingId) && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                      {(["openingFloat", "expenses", "removals", "actualClosing"] as const).map((field) => (
                        <label key={field} className="text-[10px] text-muted-foreground">{field === "openingFloat" ? "Opening float" : field === "actualClosing" ? "Actual cash" : field === "expenses" ? "Expenses" : "Removed"}
                          <input aria-label={`${row.currencyCode} ${field}`} value={cashCounts[row.currencyCode]?.[field] ?? ""} onChange={(event) => setCount(row.currencyCode, field, event.target.value)} className="mt-1 w-full rounded-lg bg-white/5 border border-border px-2 py-1.5 text-sm text-foreground" />
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 mt-3 text-sm">
                    <span>Expected {money(row.currencyCode, row.expectedClosing)}</span>
                    <span>Counted {money(row.currencyCode, row.actualClosing)}</span>
                    <span className={row.variance === 0 ? "text-muted-foreground" : row.variance > 0 ? "text-green-400" : "text-red-400"}>Variance {money(row.currencyCode, row.variance)}</span>
                    <span>{saved && !adjustingId ? "Closed" : adjustingId ? "Adjustment" : "Open"}</span>
                  </div>
                </div>
              ))}
              {cashError && <p className="text-sm text-red-300 mb-3">{cashError}</p>}
              <div className="flex flex-wrap gap-2 mb-4">
                {saved && !adjustingId ? <button onClick={() => { cashLock.current.release(); setCashClosing(false); setAdjustingId(saved.id); }} className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Adjust</button> : <button onClick={closeDay} disabled={cashClosing} aria-busy={cashClosing} className="rounded-lg bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold hover:opacity-90 active:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60">{cashClosing ? "Saving…" : adjustingId ? "Save adjustment" : "Close cashier"}</button>}
              </div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>Transactions</p>
              <div className="space-y-1 mb-4 max-h-40 overflow-y-auto">
                {daySales.length === 0 && <p className="text-xs text-muted-foreground">No transactions for this cashier on this day.</p>}
                {daySales.map((sale) => <div key={sale.id} className="flex justify-between gap-2 text-xs"><span className="truncate">{sale.voided ? "Void" : sale.paymentMethod}</span><span>{money(sale.currencyCode, sale.totalConverted)}</span></div>)}
              </div>
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2" style={{ fontFamily: "'DM Mono', monospace" }}>Saved cash-ups</p>
              <div className="space-y-1">
                {history.length === 0 && <p className="text-xs text-muted-foreground">None saved for this day.</p>}
                {history.map((entry) => <p key={entry.id} className="text-xs text-muted-foreground">{entry.staffName} · {entry.status} · {entry.currencies.map((row) => `${row.currencyCode} ${row.variance >= 0 ? "+" : ""}${row.variance.toFixed(2)}`).join(", ")}</p>)}
              </div>
            </div>
          </div>
        );
      })()}
      {payingTab && <PaymentModal tab={payingTab} tenant={tenant} staffId={staffId} onClose={()=>setPayingTab(null)} onComplete={handlePaymentComplete} />}
      {showNewTab && <NewTabModal tenant={tenant} onClose={()=>setShowNewTab(false)} onCreate={createTab} />}
      {pendingSale && <ReceiptModal sale={pendingSale} businessInfo={tenant.businessInfo} receiptTemplate={tenant.config.receiptTemplate} staffName={staff?.name ?? ""} printers={config.printers ?? []} defaultPrinterId={config.defaultPrinterId} onClose={()=>setPendingSale(null)} />}
    </div>
  );
}

function BackendGate({
  status,
  message,
  onRetry,
}: {
  status: "checking" | "ready" | "down";
  message: string;
  onRetry: () => void;
}) {
  if (status === "ready") return null;

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4" style={{ fontFamily: "'Barlow', sans-serif" }}>
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card/40 p-7">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center">
            <AlertCircle size={16} className={status === "checking" ? "text-primary" : "text-red-400"} />
          </div>
          <h2 className="text-xl font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>
            {status === "checking" ? "Checking Backend" : "Backend Not Reachable"}
          </h2>
        </div>

        {status === "checking" ? (
          <p className="text-sm text-muted-foreground">Validating Supabase/API connectivity before loading the app...</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground mb-3">{message}</p>
            <p className="text-xs text-muted-foreground/80 mb-5">API base: {API_BASE}</p>
            <button
              onClick={onRetry}
              className="rounded-xl bg-primary text-primary-foreground px-5 py-2.5 text-sm font-bold hover:opacity-90 transition-opacity"
              style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              Retry Connection
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────────────────────────────────────

export default function App() {
  const [backendStatus, setBackendStatus] = useState<"checking" | "ready" | "down">("checking");
  const [backendMessage, setBackendMessage] = useState("Connecting to Supabase API...");
  const [screen, setScreen] = useState<AppScreen>("venue_login");
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [tenantToken, setTenantToken] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [staffConfirmed, setStaffConfirmed] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistTenantSnapshot = useCallback((snapshot: Tenant) => {
    if (!tenantToken) return;
    const sentToken = tenantToken;
    apiSaveTenant(snapshot.email, makeTenantSavePatch(snapshot), sentToken).then((saved) => {
      setTenantToken((current) => current === sentToken && typeof saved?.tenantToken === "string" && saved.tenantToken ? saved.tenantToken : current);
      const nextUpdatedAt = typeof saved?.updatedAt === "string" ? saved.updatedAt : "";
      if (!nextUpdatedAt) return;
      const returnedLog = Array.isArray(saved?.config?.auditLog) ? normalizeAuditLog(saved.config.auditLog) : null;
      setTenant((current) => {
        if (!current || current.email !== snapshot.email) return current;
        if (snapshot.updatedAt && current.updatedAt && current.updatedAt !== snapshot.updatedAt) return current;
        return { ...current, updatedAt: nextUpdatedAt, config: returnedLog ? { ...current.config, auditLog: returnedLog } : current.config };
      });
    }).catch(async (error: unknown) => {
      const status = (error as { status?: number })?.status;
      console.error("tenant save failed", status ?? "network");
      if (status === 409) {
        try {
          const fresh = await apiGetTenant(snapshot.email, sentToken);
          setTenant(rowToTenant(fresh));
          toast.message("The till reloaded the latest save.");
        } catch {
          toast.error("The till could not reload the latest save.");
        }
        return;
      }
      toast.error(publicError(error, "The save did not reach the server.", navigator.onLine));
    });
  }, [tenantToken]);

  const verifyBackend = useCallback(async () => {
    setBackendStatus("checking");
    setBackendMessage("Connecting to Supabase API...");
    try {
      const res = await fetch(`${API_BASE}/health`);
      if (!res.ok) {
        setBackendStatus("down");
        setBackendMessage(res.status === 404
          ? "Supabase edge function was not found (404). Deploy the 'server' function and confirm VITE_API_BASE points to /functions/v1/server."
          : `Supabase API returned unexpected status (${res.status}). Verify function deployment and environment settings.`);
        return;
      }
      setBackendStatus("ready");
      setBackendMessage("");
    } catch {
      setBackendStatus("down");
      setBackendMessage("Supabase API is unavailable or blocked by CORS. Please verify your function deployment and environment settings.");
    }
  }, []);

  useEffect(() => {
    verifyBackend();
  }, [verifyBackend]);

  function handleVenueLogin(t: Tenant, token?: string) {
    setTenant(t);
    setTenantToken(token ?? t.tenantToken ?? null);
    const owner = t.staff.find((s) => s.role === "owner") ?? t.staff[0];
    setSession({ tenantId: t.id, staffId: owner?.id ?? "" });
    setStaffConfirmed(false);
    setScreen("pos");
  }

  function handleVenueLogout() {
    const email = tenant?.email;
    const token = tenantToken;
    if (tenant) {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      persistTenantSnapshot(tenant);
    }
    if (email && token) void apiLogout(email, token).catch(() => undefined);
    setTenant(null);
    setTenantToken(null);
    setSession(null);
    setStaffConfirmed(false);
    setScreen("venue_login");
  }

  function handleAdminLogin(token: string) {
    setAdminToken(token);
    setScreen("superadmin");
  }

  function handleAdminLogout() {
    setAdminToken(null);
    setScreen("landing");
  }

  async function handleTenantCredentialsUpdate(patch: { loginEmail?: string; password?: string; staffId: string; pin?: string; }) {
    if (!tenant || !tenantToken) throw new Error("You must be logged in to update credentials.");
    const response = await apiUpdateTenantCredentials(tenant.email, patch, tenantToken);
    const updatedTenant = rowToTenant(response);
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    setTenant(updatedTenant);
    setTenantToken(response.tenantToken ?? updatedTenant.tenantToken ?? tenantToken);
  }

  // Debounced save — tenant data changes
  function updateTenant(updated: Tenant) {
    setTenant(updated);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      persistTenantSnapshot(updated);
    }, 1500);
  }

  // Immediate sale persist + customer update
  async function handleSalePersisted(sale: SaleRecord, updatedTenant: Tenant) {
    if (!tenantToken) throw new Error("Sign in again before charging.");
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const result = await apiAddSale(updatedTenant.email, {
      id: sale.id,
      tabName: sale.tabName,
      items: sale.items.map((order) => ({ menuItemId: order.menuItem.id, qty: order.qty })),
      paymentMethod: sale.paymentMethod,
      currencyCode: sale.currencyCode,
      currencySymbol: sale.currencySymbol,
      customerId: sale.customerId,
      accountAction: sale.accountAction,
      accountAmount: sale.accountAmount,
      prepaid: sale.prepaid,
      change: sale.change,
      cashTendered: sale.cashTendered,
      timestamp: sale.timestamp.toISOString(),
      staffId: sale.staffId,
    }, tenantToken);
    const savedSale = result.sale
      ? {
        ...sale,
        ...result.sale,
        items: Array.isArray(result.sale.items)
          ? result.sale.items.map((line: SaleRecord["items"][number], index: number) => ({
            ...sale.items[index],
            ...line,
            menuItem: { ...sale.items[index]?.menuItem, ...line.menuItem },
          }))
          : sale.items,
        timestamp: new Date(result.sale.timestamp ?? sale.timestamp),
      }
      : sale;
    const returnedLog = Array.isArray(result.config?.auditLog) ? normalizeAuditLog(result.config.auditLog) : null;
    setTenant({
      ...updatedTenant,
      menu: result.menu ?? updatedTenant.menu,
      customers: result.customers ?? updatedTenant.customers,
      updatedAt: result.updatedAt ?? updatedTenant.updatedAt,
      config: returnedLog ? { ...updatedTenant.config, auditLog: returnedLog } : updatedTenant.config,
      sales: [savedSale, ...updatedTenant.sales.filter((existing) => existing.id !== savedSale.id)],
    });
  }

  if (backendStatus !== "ready") {
    return <BackendGate status={backendStatus} message={backendMessage} onRetry={verifyBackend} />;
  }

  // ── Screen routing ───────────────────────────────────────────────────────
  if (screen === "landing") {
    return <LandingPage onVenueLogin={() => setScreen("venue_login")} onSuperAdmin={() => setScreen("superadmin_login")} />;
  }

  if (screen === "superadmin_login") {
    return <SuperAdminLogin onSuccess={handleAdminLogin} onBack={() => setScreen("landing")} />;
  }

  if (screen === "superadmin") {
    if (!adminToken) return <SuperAdminLogin onSuccess={handleAdminLogin} onBack={() => setScreen("landing")} />;
    return <SuperAdminDashboard token={adminToken} onBack={handleAdminLogout} />;
  }

  if (screen === "venue_login") {
    return <VenueLogin onLogin={handleVenueLogin} onBack={() => setScreen("landing")} />;
  }

  if (!tenant || !session) {
    return <VenueLogin onLogin={handleVenueLogin} onBack={() => setScreen("landing")} />;
  }

  const activeStaff = tenant.staff.find((s) => s.id === session.staffId) ?? null;
  const activePermissions = activeStaff?.permissions ?? defaultPermissionsForRole(activeStaff?.role ?? "bartender");

  if (!staffConfirmed) {
    return <StaffSelector tenant={tenant} onSelect={(staffId, staffToken, refreshed) => { if (refreshed) setTenant(refreshed); setSession({ ...session, staffId }); if (staffToken) setTenantToken(staffToken); setStaffConfirmed(true); }} onBack={handleVenueLogout} />;
  }

  if (screen === "admin") {
    if (!activePermissions.adminAccess) return <POSView tenant={tenant} staffId={session.staffId} onTenantChange={updateTenant} onSalePersisted={handleSalePersisted} onAdmin={() => undefined} onClient={() => setScreen("client")} onLogout={handleVenueLogout} />;
    return <AdminPanel tenant={tenant} currentStaffId={session.staffId} onTenantChange={updateTenant} onCredentialsUpdate={handleTenantCredentialsUpdate} onBack={() => setScreen("pos")} />;
  }
  if (screen === "client") {
    const openTabs = hydrateTabs(tenant.config.posState?.tabs);
    const activeTab = openTabs.find((tab) => tab.id === tenant.config.posState?.activeTabId) ?? openTabs[0] ?? null;
    return <ClientDisplay activeTab={activeTab} tenant={tenant} onBack={() => setScreen("pos")} />;
  }

  return (
    <POSView
      tenant={tenant}
      staffId={session.staffId}
      onTenantChange={updateTenant}
      onSalePersisted={handleSalePersisted}
      onAdmin={() => { if (activePermissions.adminAccess) setScreen("admin"); }}
      onClient={() => setScreen("client")}
      onLogout={handleVenueLogout}
    />
  );
}
