/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admetos from "../admetos.js";
import type * as admetosOutbox from "../admetosOutbox.js";
import type * as agentRecords from "../agentRecords.js";
import type * as app from "../app.js";
import type * as authBridge from "../authBridge.js";
import type * as crons from "../crons.js";
import type * as documents from "../documents.js";
import type * as lib from "../lib.js";
import type * as transfer from "../transfer.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admetos: typeof admetos;
  admetosOutbox: typeof admetosOutbox;
  agentRecords: typeof agentRecords;
  app: typeof app;
  authBridge: typeof authBridge;
  crons: typeof crons;
  documents: typeof documents;
  lib: typeof lib;
  transfer: typeof transfer;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
};
