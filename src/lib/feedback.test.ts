import { describe, expect, it } from "vitest";
import { chargeKeyChanged, createClickLock, publicError, reuseSaleId } from "./feedback";

describe("till feedback", () => {
  it("hides secrets and maps session and conflict errors", () => {
    expect(publicError(new Error("bearer abc.def.ghi"))).toBe("Something went wrong. Try again.");
    expect(publicError(new Error("eyJhbGciOiJIUzI1NiJ9.payload.sig"))).toBe("Something went wrong. Try again.");
    expect(publicError(Object.assign(new Error("nope"), { status: 401 }))).toBe("Your session has ended. Sign in again.");
    expect(publicError(Object.assign(new Error("Not enough stock for Beer."), { status: 409 }))).toBe("Not enough stock for Beer.");
    expect(publicError(Object.assign(new Error("This customer is not allowed credit."), { status: 403 }))).toBe("This customer is not allowed credit.");
    expect(publicError(Object.assign(new Error("eyJhbGciOiJIUzI1NiJ9.payload.sig"), { status: 409 }))).toBe("That was saved by someone else. The till has the latest figures.");
    expect(publicError(new Error("network down"), "The sale was not saved.")).toBe("network down");
    expect(publicError(new Error("network down"), "The sale was not saved.", false)).toBe("You are offline. Check the connection and try again.");
  });

  it("reuses a sale id so a retry cannot create a second charge", () => {
    expect(reuseSaleId(null, "sale-a", "cash")).toBe("sale-a");
    expect(reuseSaleId({ id: "sale-a", key: "cash" }, "sale-b", "cash")).toBe("sale-a");
    expect(reuseSaleId({ id: "sale-a", key: "cash" }, "sale-b", "card")).toBe("sale-b");
    expect(chargeKeyChanged({ key: "cash" }, "card")).toBe(true);
    expect(chargeKeyChanged(null, "card")).toBe(false);
  });

  it("ignores a second click while the first is still in flight", () => {
    const lock = createClickLock();
    expect(lock.claim()).toBe(true);
    expect(lock.claim()).toBe(false);
    lock.release();
    expect(lock.claim()).toBe(true);
  });
});
