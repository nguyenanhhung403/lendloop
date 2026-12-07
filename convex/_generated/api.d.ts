/* eslint-disable */
/**
 * Generated `api` utility.
 */
import type { ApiFromModules, FilterApi, FunctionReference } from "convex/server";
import type * as http from "../http.js";
import type * as loans from "../loans.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";
import type * as webhooks from "../webhooks.js";

declare const fullApi: ApiFromModules<{
  http: typeof http;
  loans: typeof loans;
  tools: typeof tools;
  users: typeof users;
  webhooks: typeof webhooks;
}>;
export declare const api: FilterApi<typeof fullApi, FunctionReference<any, "public">>;
export declare const internal: FilterApi<typeof fullApi, FunctionReference<any, "internal">>;
