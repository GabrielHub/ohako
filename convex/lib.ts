import type { MutationCtx, QueryCtx } from "./_generated/server";

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export async function roomByCode(ctx: QueryCtx | MutationCtx, code: string) {
  return await ctx.db
    .query("rooms")
    .withIndex("by_code", (q) => q.eq("code", normalizeCode(code)))
    .unique();
}

export function clamp(value: number, low: number, high: number): number {
  if (Number.isNaN(value)) return low;
  return Math.min(high, Math.max(low, value));
}
