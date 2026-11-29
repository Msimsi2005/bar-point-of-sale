export function rolePermissions(role: string) {
  if (role === "owner") {
    return { adminAccess: true, editProducts: true, editCategories: true, editPayments: true, editCurrencies: true, editVat: true, editBusiness: true, manageStaff: true, manageCustomers: true, viewSales: true, manageSystem: true, openTabs: true, editOrders: true, chargeTabs: true, useClientDisplay: true };
  }
  if (role === "manager") {
    return { adminAccess: false, editProducts: true, editCategories: true, editPayments: false, editCurrencies: false, editVat: false, editBusiness: false, manageStaff: false, manageCustomers: true, viewSales: true, manageSystem: false, openTabs: true, editOrders: true, chargeTabs: true, useClientDisplay: true };
  }
  return { adminAccess: false, editProducts: false, editCategories: false, editPayments: false, editCurrencies: false, editVat: false, editBusiness: false, manageStaff: false, manageCustomers: false, viewSales: false, manageSystem: false, openTabs: true, editOrders: true, chargeTabs: true, useClientDisplay: true };
}

function tillOnlyPermissions() {
  return { adminAccess: false, editProducts: false, editCategories: false, editPayments: false, editCurrencies: false, editVat: false, editBusiness: false, manageStaff: false, manageCustomers: false, viewSales: false, manageSystem: false, openTabs: true, editOrders: true, chargeTabs: true, useClientDisplay: true };
}

export function permissionsOf(member: any) {
  const defaults = rolePermissions(member?.role === "owner" || member?.role === "manager" ? member.role : "bartender");
  const raw = member?.permissions && typeof member.permissions === "object" ? member.permissions : {};
  const next: Record<string, boolean> = {};
  for (const key of Object.keys(defaults)) next[key] = typeof raw[key] === "boolean" ? raw[key] : defaults[key as keyof typeof defaults];
  if (!member?.pinMustChange) return next;
  return { ...tillOnlyPermissions(), viewSales: next.viewSales };
}
