import { describe, expect, it } from "vitest";
import { permissionsOf } from "../../supabase/functions/server/permissions.ts";

describe("permissions while a PIN must change", () => {
  it("does not give a bartender another cashier's sales", () => {
    const locked = permissionsOf({ role: "bartender", pinMustChange: true });
    expect(locked.viewSales).toBe(false);
    expect(locked.chargeTabs).toBe(true);
    expect(locked.manageSystem).toBe(false);
    expect(permissionsOf({ role: "owner", pinMustChange: true }).viewSales).toBe(true);
    expect(permissionsOf({ role: "owner", pinMustChange: true }).manageSystem).toBe(false);
    expect(permissionsOf({ role: "manager" }).viewSales).toBe(true);
  });
});
