import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifyWebhookSignature } from "./security";

const http = httpRouter();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Signed GET endpoint invoked daily by n8n to fetch overdue active loans.
 */
http.route({
  path: "/api/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.WEBHOOK_HMAC_SECRET ?? "";
    const timestamp = request.headers.get("X-LendLoop-Timestamp");
    const signature = request.headers.get("X-LendLoop-Signature");
    const url = new URL(request.url);
    const todayIso = url.searchParams.get("today") ?? new Date().toISOString().slice(0, 10);

    // Sign canonical string `GET:/api/overdue-loans:${todayIso}` so empty-body GET requests stay authenticated.
    const canonicalBody = `GET:/api/overdue-loans:${todayIso}`;
    const check = await verifyWebhookSignature(secret, timestamp, canonicalBody, signature);
    if (!check.ok) {
      return jsonResponse({ error: check.reason }, 401);
    }

    const loans = await ctx.runQuery(internal.loans.listOverdueLoansInternal, { todayIso });
    return jsonResponse({ todayIso, loans }, 200);
  }),
});

/**
 * Signed, idempotent POST endpoint invoked by n8n after sending an overdue reminder.
 */
http.route({
  path: "/api/reminder-ack",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.WEBHOOK_HMAC_SECRET ?? "";
    const timestamp = request.headers.get("X-LendLoop-Timestamp");
    const signature = request.headers.get("X-LendLoop-Signature");
    const rawBody = await request.text();

    const check = await verifyWebhookSignature(secret, timestamp, rawBody, signature);
    if (!check.ok) {
      return jsonResponse({ error: check.reason }, 401);
    }

    let parsed: {
      loanId?: string;
      todayIso?: string;
      idempotencyKey?: string;
      message?: string;
    };
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    if (!parsed.loanId || !parsed.todayIso || !parsed.idempotencyKey) {
      return jsonResponse({ error: "Missing loanId, todayIso, or idempotencyKey" }, 400);
    }

    const result = await ctx.runMutation(internal.loans.recordReminderSentInternal, {
      loanId: parsed.loanId as never,
      todayIso: parsed.todayIso,
      idempotencyKey: parsed.idempotencyKey,
      message: parsed.message,
    });
    return jsonResponse(result, 200);
  }),
});

export default http;
