import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  }).index("by_clerkId", ["clerkId"]),

  tools: defineTable({
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    ownerId: v.id("users"),
    ownerClerkId: v.string(),
    ownerName: v.string(),
    isAvailable: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_ownerId", ["ownerId"])
    .index("by_category", ["category"])
    .index("by_isAvailable", ["isAvailable"]),

  loans: defineTable({
    toolId: v.id("tools"),
    toolName: v.string(),
    borrowerId: v.id("users"),
    borrowerName: v.string(),
    lenderId: v.id("users"),
    lenderName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned")
    ),
    lastAutomationActivity: v.optional(v.string()),
    lastReminderDay: v.optional(v.string()),
    reminderCount: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_borrowerId", ["borrowerId"])
    .index("by_lenderId", ["lenderId"])
    .index("by_toolId", ["toolId"])
    .index("by_status", ["status"]),

  automationLogs: defineTable({
    loanId: v.id("loans"),
    workflow: v.string(),
    event: v.string(),
    idempotencyKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    message: v.string(),
    createdAt: v.number(),
  })
    .index("by_idempotencyKey", ["idempotencyKey"])
    .index("by_loanId", ["loanId"]),
});
