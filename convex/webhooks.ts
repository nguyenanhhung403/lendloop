import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { signWebhookPayload } from "./security";

const MAX_ATTEMPTS = 3;

/**
 * Deliver data-minimized loan lifecycle events to n8n with HMAC signature & retry.
 */
export const notifyLoanEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    event: v.string(),
    toolName: v.string(),
    status: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    recipientName: v.string(),
    actorName: v.string(),
  },
  handler: async (ctx, args) => {
    const webhookUrl = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.WEBHOOK_HMAC_SECRET;
    const idempotencyKey = `${args.event}:${args.loanId}:${Date.now()}`;

    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.loans.logWebhookResultInternal, {
        loanId: args.loanId,
        workflow: "request-notification",
        event: args.event,
        idempotencyKey,
        status: "failed",
        message: "N8N_REQUEST_WEBHOOK_URL or WEBHOOK_HMAC_SECRET not configured",
      });
      return;
    }

    const body = JSON.stringify({
      event: args.event,
      loanId: args.loanId,
      toolName: args.toolName,
      status: args.status,
      startDate: args.startDate,
      endDate: args.endDate,
      recipientName: args.recipientName,
      actorName: args.actorName,
      idempotencyKey,
    });

    let lastError = "Unknown error";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const timestamp = String(Date.now());
        const signature = await signWebhookPayload(secret, timestamp, body);
        const resp = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-LendLoop-Timestamp": timestamp,
            "X-LendLoop-Signature": signature,
          },
          body,
        });
        if (resp.ok) {
          await ctx.runMutation(internal.loans.logWebhookResultInternal, {
            loanId: args.loanId,
            workflow: "request-notification",
            event: args.event,
            idempotencyKey,
            status: "sent",
            message: `Delivered to n8n (attempt ${attempt})`,
          });
          return;
        }
        lastError = `HTTP ${resp.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      }
    }

    await ctx.runMutation(internal.loans.logWebhookResultInternal, {
      loanId: args.loanId,
      workflow: "request-notification",
      event: args.event,
      idempotencyKey,
      status: "failed",
      message: `Failed after ${MAX_ATTEMPTS} attempts: ${lastError}`,
    });
  },
});
