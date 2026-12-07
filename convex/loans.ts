import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { buildReminderIdempotencyKey, canActOnLoan, isOverdueLoan } from "./security";
import { requireAdmin, requireUser } from "./users";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const requestBorrow = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    if (!ISO_DATE_RE.test(args.startDate) || !ISO_DATE_RE.test(args.endDate)) {
      throw new Error("Dates must use YYYY-MM-DD format");
    }
    if (args.endDate < args.startDate) {
      throw new Error("End date cannot be earlier than start date");
    }

    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");
    if (!tool.isAvailable) throw new Error("Tool is currently loaned out");
    if (tool.ownerId === me._id) {
      throw new Error("You cannot request to borrow your own tool");
    }

    const existingPending = await ctx.db
      .query("loans")
      .withIndex("by_toolId", (q) => q.eq("toolId", args.toolId))
      .collect();
    const duplicate = existingPending.some(
      (l) => l.borrowerId === me._id && (l.status === "pending" || l.status === "approved")
    );
    if (duplicate) {
      throw new Error("You already have an active or pending request for this tool");
    }

    const now = Date.now();
    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      toolName: tool.name,
      borrowerId: me._id,
      borrowerName: me.name,
      lenderId: tool.ownerId,
      lenderName: tool.ownerName,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      reminderCount: 0,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.scheduler.runAfter(0, internal.webhooks.notifyLoanEvent, {
      loanId,
      event: "loan.requested",
      toolName: tool.name,
      status: "pending",
      startDate: args.startDate,
      endDate: args.endDate,
      recipientName: tool.ownerName,
      actorName: me.name,
    });

    return loanId;
  },
});

export const approveLoan = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Loan request not found");

    if (!canActOnLoan(me._id, loan, "approve")) {
      throw new Error("Forbidden: only the tool owner can approve pending requests");
    }

    const tool = await ctx.db.get(loan.toolId);
    if (!tool) throw new Error("Tool no longer exists");
    if (!tool.isAvailable) throw new Error("Tool is already loaned out");

    await ctx.db.patch(loan._id, {
      status: "approved",
      updatedAt: Date.now(),
    });
    await ctx.db.patch(tool._id, {
      isAvailable: false,
      updatedAt: Date.now(),
    });

    await ctx.scheduler.runAfter(0, internal.webhooks.notifyLoanEvent, {
      loanId: loan._id,
      event: "loan.approved",
      toolName: loan.toolName,
      status: "approved",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: loan.borrowerName,
      actorName: me.name,
    });
  },
});

export const declineLoan = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Loan request not found");

    if (!canActOnLoan(me._id, loan, "decline")) {
      throw new Error("Forbidden: only the tool owner can decline pending requests");
    }

    await ctx.db.patch(loan._id, {
      status: "declined",
      updatedAt: Date.now(),
    });

    await ctx.scheduler.runAfter(0, internal.webhooks.notifyLoanEvent, {
      loanId: loan._id,
      event: "loan.declined",
      toolName: loan.toolName,
      status: "declined",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: loan.borrowerName,
      actorName: me.name,
    });
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(args.loanId);
    if (!loan) throw new Error("Loan request not found");

    if (!canActOnLoan(me._id, loan, "return")) {
      throw new Error("Forbidden: only the tool owner can mark an approved loan as returned");
    }

    await ctx.db.patch(loan._id, {
      status: "returned",
      updatedAt: Date.now(),
    });
    const tool = await ctx.db.get(loan.toolId);
    if (tool) {
      await ctx.db.patch(tool._id, {
        isAvailable: true,
        updatedAt: Date.now(),
      });
    }

    await ctx.scheduler.runAfter(0, internal.webhooks.notifyLoanEvent, {
      loanId: loan._id,
      event: "loan.returned",
      toolName: loan.toolName,
      status: "returned",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipientName: loan.borrowerName,
      actorName: me.name,
    });
  },
});

export const listMyRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return await ctx.db
      .query("loans")
      .withIndex("by_borrowerId", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .collect();
  },
});

export const listIncomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return await ctx.db
      .query("loans")
      .withIndex("by_lenderId", (q) => q.eq("lenderId", me._id))
      .order("desc")
      .collect();
  },
});

export const listAllLoansAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("loans").order("desc").collect();
  },
});

/**
 * Internal query used by HMAC-authenticated HTTP endpoint for n8n daily overdue cron.
 * Returns only minimal fields needed to deliver a reminder.
 */
export const listOverdueLoansInternal = internalQuery({
  args: { todayIso: v.string() },
  handler: async (ctx, args) => {
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();

    return approved
      .filter((loan) => isOverdueLoan(loan, args.todayIso))
      .filter((loan) => loan.lastReminderDay !== args.todayIso)
      .map((loan) => ({
        loanId: loan._id,
        toolName: loan.toolName,
        borrowerName: loan.borrowerName,
        endDate: loan.endDate,
        todayIso: args.todayIso,
        idempotencyKey: buildReminderIdempotencyKey(loan._id, args.todayIso),
      }));
  },
});

/**
 * Idempotent write-back from n8n overdue reminder workflow.
 */
export const recordReminderSentInternal = internalMutation({
  args: {
    loanId: v.id("loans"),
    todayIso: v.string(),
    idempotencyKey: v.string(),
    message: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existingLog = await ctx.db
      .query("automationLogs")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existingLog) {
      return { ok: true, deduplicated: true };
    }

    const loan = await ctx.db.get(args.loanId);
    if (!loan) {
      throw new Error("Loan not found");
    }

    const now = Date.now();
    const activity = `Reminder sent on ${args.todayIso}`;
    await ctx.db.patch(loan._id, {
      lastReminderDay: args.todayIso,
      lastAutomationActivity: activity,
      reminderCount: loan.reminderCount + 1,
      updatedAt: now,
    });

    await ctx.db.insert("automationLogs", {
      loanId: loan._id,
      workflow: "overdue-reminders",
      event: "loan.overdue_reminder_sent",
      idempotencyKey: args.idempotencyKey,
      status: "sent",
      message: args.message ?? activity,
      createdAt: now,
    });

    return { ok: true, deduplicated: false };
  },
});

export const logWebhookResultInternal = internalMutation({
  args: {
    loanId: v.id("loans"),
    workflow: v.string(),
    event: v.string(),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    message: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("automationLogs", {
      loanId: args.loanId,
      workflow: args.workflow,
      event: args.event,
      idempotencyKey: args.idempotencyKey,
      status: args.status,
      message: args.message,
      createdAt: now,
    });

    const loan = await ctx.db.get(args.loanId);
    if (loan && args.status === "sent") {
      await ctx.db.patch(loan._id, {
        lastAutomationActivity: `Notification sent (${args.event})`,
        updatedAt: now,
      });
    }
  },
});
