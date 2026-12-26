/* eslint-disable */

import {
  ActionBuilder,
  HttpActionBuilder,
  MutationBuilder,
  QueryBuilder,
  GenericActionCtx,
  GenericMutationCtx,
  GenericQueryCtx,
  GenericDatabaseReader,
  GenericDatabaseWriter,
} from "convex/server";
import type { DataModel } from "./dataModel.js";

type Env = {
  readonly CONVEX_CLOUD_URL: string;
  readonly CONVEX_SITE_URL: string;
  readonly API_JWT_ISSUER: string | undefined;
  readonly API_JWT_JWKS: string | undefined;
  readonly API_STORE_SECRET: string | undefined;
  readonly API_URL: string | undefined;
  readonly BETTER_AUTH_SECRET: string | undefined;
  readonly CODE_STORAGE_WEBHOOK_SECRET: string | undefined;
  readonly MAIL_FROM: string | undefined;
  readonly MAIL_FROM_TEAM: string | undefined;
  readonly NIGHTMAIL_API_KEY: string | undefined;
  readonly POLAR_ACCESS_TOKEN: string | undefined;
  readonly POLAR_PRODUCT_TEAM_10X: string | undefined;
  readonly POLAR_PRODUCT_TEAM_5X: string | undefined;
  readonly POLAR_WEBHOOK_SECRET: string | undefined;
  readonly POSTHOG_API_HOST: string | undefined;
  readonly POSTHOG_HOST: string | undefined;
  readonly POSTHOG_KEY: string | undefined;
  readonly POSTHOG_PERSONAL_KEY: string | undefined;
  readonly POSTHOG_PROJECT_ID: string | undefined;
  readonly SITE_URL: string | undefined;
};

export declare const query: QueryBuilder<DataModel, "public">;

export declare const internalQuery: QueryBuilder<DataModel, "internal">;

export declare const mutation: MutationBuilder<DataModel, "public">;

export declare const internalMutation: MutationBuilder<DataModel, "internal">;

export declare const action: ActionBuilder<DataModel, "public">;

export declare const internalAction: ActionBuilder<DataModel, "internal">;

export declare const httpAction: HttpActionBuilder;

export declare const env: Env;

export type QueryCtx = GenericQueryCtx<DataModel>;

export type MutationCtx = GenericMutationCtx<DataModel>;

export type ActionCtx = GenericActionCtx<DataModel>;

export type DatabaseReader = GenericDatabaseReader<DataModel>;

export type DatabaseWriter = GenericDatabaseWriter<DataModel>;
