/**
 * Pure security, RBAC, data-minimization, and HMAC-SHA256 helpers.
 * Uses standard Web Crypto API so it runs identically in Convex and Vitest.
 */

export type Role = "user" | "admin";
export type LoanStatus = "pending" | "approved" | "declined" | "returned";

export interface PublicToolSummary {
  id: string;
  name: string;
  category: string;
}

export const MAX_WEBHOOK_AGE_MS = 5 * 60 * 1000;

/**
 * Strip owner, borrower, and internal metadata for unauthenticated public listing.
 */
export function projectPublicTool(tool: {
  _id: string;
  name: string;
  category: string;
  isAvailable: boolean;
}): PublicToolSummary | null {
  if (!tool.isAvailable) return null;
  return {
    id: tool._id,
    name: tool.name,
    category: tool.category,
  };
}

/**
 * RBAC check: users may only create/edit/delete their own listings; admins may delete any.
 */
export function canMutateListing(
  actor: { id: string; role: Role },
  ownerId: string,
  action: "edit" | "delete"
): boolean {
  if (actor.id === ownerId) return true;
  if (action === "delete" && actor.role === "admin") return true;
  return false;
}

/**
 * RBAC check: only the lender (tool owner) may approve, decline, or mark a loan returned.
 */
export function canActOnLoan(
  actorId: string,
  loan: { lenderId: string; borrowerId: string; status: LoanStatus },
  action: "approve" | "decline" | "return"
): boolean {
  if (actorId !== loan.lenderId) return false;
  if (action === "approve" || action === "decline") {
    return loan.status === "pending";
  }
  return loan.status === "approved";
}

/**
 * Determine whether an active loan is overdue relative to an ISO date (YYYY-MM-DD).
 */
export function isOverdueLoan(
  loan: { status: LoanStatus; endDate: string },
  todayIso: string
): boolean {
  return loan.status === "approved" && loan.endDate < todayIso;
}

/**
 * Deterministic idempotency key for daily overdue reminders.
 */
export function buildReminderIdempotencyKey(loanId: string, todayIso: string): string {
  return `overdue:${loanId}:${todayIso}`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Compute HMAC-SHA256 hex digest over `${timestamp}.${body}`.
 */
export async function signWebhookPayload(
  secret: string,
  timestamp: string,
  body: string
): Promise<string> {
  if (!secret) throw new Error("Missing webhook HMAC secret");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${body}`));
  return `sha256=${bytesToHex(new Uint8Array(sig))}`;
}

/**
 * Verify `X-LendLoop-Signature` and replay window against `X-LendLoop-Timestamp`.
 */
export async function verifyWebhookSignature(
  secret: string,
  timestamp: string | null,
  body: string,
  signature: string | null,
  nowMs: number = Date.now()
): Promise<{ ok: boolean; reason?: string }> {
  if (!secret) return { ok: false, reason: "Server HMAC secret not configured" };
  if (!timestamp || !signature) return { ok: false, reason: "Missing signature headers" };

  const tsMs = Number(timestamp);
  if (!Number.isFinite(tsMs) || Math.abs(nowMs - tsMs) > MAX_WEBHOOK_AGE_MS) {
    return { ok: false, reason: "Stale or invalid webhook timestamp" };
  }

  const expected = await signWebhookPayload(secret, timestamp, body);
  if (!timingSafeEqualHex(expected, signature.trim().toLowerCase())) {
    return { ok: false, reason: "Invalid HMAC signature" };
  }
  return { ok: true };
}
