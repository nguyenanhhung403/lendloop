import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { canMutateListing, projectPublicTool } from "./security";
import { requireUser } from "./users";

export const VALID_CATEGORIES = [
  "power_tools",
  "garden",
  "kitchen",
  "camping",
  "other",
] as const;

/**
 * Unauthenticated public tool list: returns ONLY id, name, and category
 * for currently available tools (no owner details or PII).
 */
export const listPublicTools = query({
  args: {},
  handler: async (ctx) => {
    const available = await ctx.db
      .query("tools")
      .withIndex("by_isAvailable", (q) => q.eq("isAvailable", true))
      .order("desc")
      .take(100);

    return available
      .map((tool) =>
        projectPublicTool({
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          isAvailable: tool.isAvailable,
        })
      )
      .filter((item): item is NonNullable<typeof item> => item !== null);
  },
});

/**
 * Authenticated browse view with optional category filter and Trusted Lender badge.
 */
export const listTools = query({
  args: {
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const rows =
      args.category && args.category !== "all"
        ? await ctx.db
            .query("tools")
            .withIndex("by_category", (q) => q.eq("category", args.category!))
            .order("desc")
            .collect()
        : await ctx.db.query("tools").order("desc").collect();

    const ownerCache = new Map<string, boolean>();
    const results = [];
    for (const tool of rows) {
      let ownerTrusted = ownerCache.get(tool.ownerId);
      if (ownerTrusted === undefined) {
        const owner = await ctx.db.get(tool.ownerId);
        ownerTrusted = owner?.trustedLender ?? false;
        ownerCache.set(tool.ownerId, ownerTrusted);
      }
      results.push({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        ownerId: tool.ownerId,
        ownerName: tool.ownerName,
        ownerTrustedLender: ownerTrusted,
        isAvailable: tool.isAvailable,
        isMine: tool.ownerId === me._id,
        createdAt: tool.createdAt,
      });
    }
    return results;
  },
});

export const listMyListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", me._id))
      .order("desc")
      .collect();
  },
});

export const createTool = mutation({
  args: {
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const name = args.name.trim();
    const condition = args.condition.trim();
    const description = args.description.trim();
    if (!name || !condition || !description) {
      throw new Error("Name, condition, and description are required");
    }
    const now = Date.now();
    return await ctx.db.insert("tools", {
      name,
      category: args.category,
      condition,
      description,
      ownerId: me._id,
      ownerClerkId: me.clerkId,
      ownerName: me.name,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateTool = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");

    if (!canMutateListing({ id: me._id, role: me.role }, tool.ownerId, "edit")) {
      throw new Error("Forbidden: you can only edit your own listings");
    }

    await ctx.db.patch(args.toolId, {
      name: args.name.trim(),
      category: args.category,
      condition: args.condition.trim(),
      description: args.description.trim(),
      updatedAt: Date.now(),
    });
  },
});

export const deleteTool = mutation({
  args: {
    toolId: v.id("tools"),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new Error("Tool not found");

    if (!canMutateListing({ id: me._id, role: me.role }, tool.ownerId, "delete")) {
      throw new Error("Forbidden: only the owner or an admin can delete this listing");
    }

    await ctx.db.delete(args.toolId);
  },
});
