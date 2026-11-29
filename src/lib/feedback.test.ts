import { describe, expect, it } from "vitest";
import { createClickLock, publicError, reuseSaleId } from "./feedback";

describe("till feedback", () => {
  it("hides secrets and maps session and conflict errors", () => {
    expect(publicError(new Error("bearer abc.def.ghi"))).toBe("Something went wrong. Try again.");
    expect(publicError(new Error("eyJhbGciOiJIUzI1NiJ9.payload.sig"))).toBe("Something went wrong. Try again.");
    expect(publicError(Object.assign(new Error("nope"), { status: 401 }))).toBe("Your session has ended. Sign in again.");
    expect(publicError(Object.assign(new Error("clash"), { status: 409 }))).toBe("That was saved by someone else. The till has the latest figures.");
    expect(publicError(new Error("network down"), "The sale was not saved.")).toBe("network down");
    expect(publicError(new Error("network down"), "The sale was not saved.", false)).toBe("You are offline. Check the connection and try again.");
  });

  it("reuses a sale id so a retry cannot create a second charge", () => {
    expect(reuseSaleId(null, "sale-a")).toBe("sale-a");
    expect(reuseSaleId("sale-a", "sale-b")).toBe("sale-a");
  });

  it("ignores a second click while the first is still in flight", () => {
    const lock = createClickLock();
    expect(lock.claim()).toBe(true);
    expect(lock.claim()).toBe(false);
    lock.release();
    expect(lock.claim()).toBe(true);
  });
});
