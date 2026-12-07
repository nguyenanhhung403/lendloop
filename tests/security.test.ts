import { describe, expect, it } from "vitest";
import {
  buildReminderIdempotencyKey,
  canActOnLoan,
  canMutateListing,
  isOverdueLoan,
  projectPublicTool,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../convex/security";

describe("LendLoop data minimization & RBAC rules", () => {
  it("strips owner metadata and hides loaned tools on public board", () => {
    const publicAvailable = projectPublicTool({
      _id: "tool_1",
      name: "Cordless Drill",
      category: "power_tools",
      isAvailable: true,
    });
    expect(publicAvailable).toEqual({
      id: "tool_1",
      name: "Cordless Drill",
      category: "power_tools",
    });
    expect(Object.keys(publicAvailable!)).toEqual(["id", "name", "category"]);

    const loaned = projectPublicTool({
      _id: "tool_2",
      name: "Pressure Washer",
      category: "garden",
      isAvailable: false,
    });
    expect(loaned).toBeNull();
  });

  it("enforces listing RBAC: owner edits/deletes own, admin deletes any, other user denied", () => {
    const owner = { id: "u_owner", role: "user" as const };
    const stranger = { id: "u_other", role: "user" as const };
    const admin = { id: "u_admin", role: "admin" as const };

    expect(canMutateListing(owner, "u_owner", "edit")).toBe(true);
    expect(canMutateListing(owner, "u_owner", "delete")).toBe(true);
    expect(canMutateListing(stranger, "u_owner", "edit")).toBe(false);
    expect(canMutateListing(stranger, "u_owner", "delete")).toBe(false);
    expect(canMutateListing(admin, "u_owner", "delete")).toBe(true);
    expect(canMutateListing(admin, "u_owner", "edit")).toBe(false);
  });

  it("enforces loan state transitions strictly for the tool lender", () => {
    const pendingLoan = {
      lenderId: "u_lender",
      borrowerId: "u_borrower",
      status: "pending" as const,
    };
    expect(canActOnLoan("u_borrower", pendingLoan, "approve")).toBe(false);
    expect(canActOnLoan("u_lender", pendingLoan, "approve")).toBe(true);
    expect(canActOnLoan("u_lender", pendingLoan, "decline")).toBe(true);
    expect(canActOnLoan("u_lender", pendingLoan, "return")).toBe(false);

    const approvedLoan = { ...pendingLoan, status: "approved" as const };
    expect(canActOnLoan("u_lender", approvedLoan, "return")).toBe(true);
    expect(canActOnLoan("u_borrower", approvedLoan, "return")).toBe(false);
  });

  it("detects overdue loans and generates deterministic idempotency keys", () => {
    expect(isOverdueLoan({ status: "approved", endDate: "2026-12-06" }, "2026-12-07")).toBe(true);
    expect(isOverdueLoan({ status: "approved", endDate: "2026-12-07" }, "2026-12-07")).toBe(false);
    expect(isOverdueLoan({ status: "returned", endDate: "2026-12-01" }, "2026-12-07")).toBe(false);
    expect(buildReminderIdempotencyKey("loan_42", "2026-12-07")).toBe("overdue:loan_42:2026-12-07");
  });
});

describe("LendLoop two-way HMAC-SHA256 webhook verification", () => {
  const secret = "test-shared-secret-32-bytes-long";

  it("accepts valid signatures within replay window", async () => {
    const now = 1_765_000_000_000;
    const ts = String(now);
    const body = JSON.stringify({ event: "loan.requested", loanId: "loan_1" });
    const sig = await signWebhookPayload(secret, ts, body);

    const res = await verifyWebhookSignature(secret, ts, body, sig, now + 5000);
    expect(res).toEqual({ ok: true });
  });

  it("rejects tampered bodies, wrong secrets, and stale timestamps", async () => {
    const now = 1_765_000_000_000;
    const ts = String(now);
    const body = JSON.stringify({ event: "loan.requested", loanId: "loan_1" });
    const sig = await signWebhookPayload(secret, ts, body);

    const tampered = await verifyWebhookSignature(secret, ts, body + " ", sig, now);
    expect(tampered.ok).toBe(false);

    const wrongSecret = await verifyWebhookSignature("wrong-secret", ts, body, sig, now);
    expect(wrongSecret.ok).toBe(false);

    const stale = await verifyWebhookSignature(secret, ts, body, sig, now + 10 * 60 * 1000);
    expect(stale.ok).toBe(false);
  });
});
