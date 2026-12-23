/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as accounts from "../accounts.js";
import type * as analytics from "../analytics.js";
import type * as apiStores from "../apiStores.js";
import type * as auth from "../auth.js";
import type * as billing from "../billing.js";
import type * as crons from "../crons.js";
import type * as deletion from "../deletion.js";
import type * as forge_access from "../forge/access.js";
import type * as forge_accounts from "../forge/accounts.js";
import type * as forge_achievements from "../forge/achievements.js";
import type * as forge_apps from "../forge/apps.js";
import type * as forge_audit from "../forge/audit.js";
import type * as forge_changes from "../forge/changes.js";
import type * as forge_code from "../forge/code.js";
import type * as forge_collaborators from "../forge/collaborators.js";
import type * as forge_deploy from "../forge/deploy.js";
import type * as forge_events from "../forge/events.js";
import type * as forge_extras from "../forge/extras.js";
import type * as forge_fanout from "../forge/fanout.js";
import type * as forge_health from "../forge/health.js";
import type * as forge_inbox from "../forge/inbox.js";
import type * as forge_insights from "../forge/insights.js";
import type * as forge_integrations from "../forge/integrations.js";
import type * as forge_issues from "../forge/issues.js";
import type * as forge_lfs from "../forge/lfs.js";
import type * as forge_limits from "../forge/limits.js";
import type * as forge_live from "../forge/live.js";
import type * as forge_moderation from "../forge/moderation.js";
import type * as forge_notifications from "../forge/notifications.js";
import type * as forge_oauth from "../forge/oauth.js";
import type * as forge_operations from "../forge/operations.js";
import type * as forge_orgPolicy from "../forge/orgPolicy.js";
import type * as forge_orgSecurity from "../forge/orgSecurity.js";
import type * as forge_people from "../forge/people.js";
import type * as forge_pipelines from "../forge/pipelines.js";
import type * as forge_policy from "../forge/policy.js";
import type * as forge_presence from "../forge/presence.js";
import type * as forge_profiles from "../forge/profiles.js";
import type * as forge_providers from "../forge/providers.js";
import type * as forge_pushes from "../forge/pushes.js";
import type * as forge_reactions from "../forge/reactions.js";
import type * as forge_releases from "../forge/releases.js";
import type * as forge_repos from "../forge/repos.js";
import type * as forge_runners from "../forge/runners.js";
import type * as forge_search from "../forge/search.js";
import type * as forge_secretAlerts from "../forge/secretAlerts.js";
import type * as forge_security from "../forge/security.js";
import type * as forge_sourceFiles from "../forge/sourceFiles.js";
import type * as forge_speculation from "../forge/speculation.js";
import type * as forge_stackLanding from "../forge/stackLanding.js";
import type * as forge_sync from "../forge/sync.js";
import type * as forge_teams from "../forge/teams.js";
import type * as forge_timelines from "../forge/timelines.js";
import type * as forge_tokens from "../forge/tokens.js";
import type * as forge_triggers from "../forge/triggers.js";
import type * as forge_uploads from "../forge/uploads.js";
import type * as forge_upstreams from "../forge/upstreams.js";
import type * as forge_views from "../forge/views.js";
import type * as forge_watches from "../forge/watches.js";
import type * as forge_webhooks from "../forge/webhooks.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_accessRules from "../lib/accessRules.js";
import type * as lib_achievements from "../lib/achievements.js";
import type * as lib_acl from "../lib/acl.js";
import type * as lib_actor from "../lib/actor.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_baseLandings from "../lib/baseLandings.js";
import type * as lib_changeTypes from "../lib/changeTypes.js";
import type * as lib_changes from "../lib/changes.js";
import type * as lib_codeowners from "../lib/codeowners.js";
import type * as lib_contribute from "../lib/contribute.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_events from "../lib/events.js";
import type * as lib_forks from "../lib/forks.js";
import type * as lib_functions from "../lib/functions.js";
import type * as lib_grants from "../lib/grants.js";
import type * as lib_idempotency from "../lib/idempotency.js";
import type * as lib_input from "../lib/input.js";
import type * as lib_issues from "../lib/issues.js";
import type * as lib_mail from "../lib/mail.js";
import type * as lib_mailTemplate from "../lib/mailTemplate.js";
import type * as lib_openChanges from "../lib/openChanges.js";
import type * as lib_orgPolicy from "../lib/orgPolicy.js";
import type * as lib_paginate from "../lib/paginate.js";
import type * as lib_pierre from "../lib/pierre.js";
import type * as lib_plan from "../lib/plan.js";
import type * as lib_policyFile from "../lib/policyFile.js";
import type * as lib_present from "../lib/present.js";
import type * as lib_profiles from "../lib/profiles.js";
import type * as lib_stats from "../lib/stats.js";
import type * as lib_sweeps from "../lib/sweeps.js";
import type * as lib_time from "../lib/time.js";
import type * as lib_tokens from "../lib/tokens.js";
import type * as lib_triggerFile from "../lib/triggerFile.js";
import type * as lib_uploads from "../lib/uploads.js";
import type * as lib_usage from "../lib/usage.js";
import type * as mail from "../mail.js";
import type * as migrations from "../migrations.js";
import type * as plans from "../plans.js";
import type * as profiles from "../profiles.js";
import type * as seed from "../seed.js";
import type * as storeWorker from "../storeWorker.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  accounts: typeof accounts;
  analytics: typeof analytics;
  apiStores: typeof apiStores;
  auth: typeof auth;
  billing: typeof billing;
  crons: typeof crons;
  deletion: typeof deletion;
  "forge/access": typeof forge_access;
  "forge/accounts": typeof forge_accounts;
  "forge/achievements": typeof forge_achievements;
  "forge/apps": typeof forge_apps;
  "forge/audit": typeof forge_audit;
  "forge/changes": typeof forge_changes;
  "forge/code": typeof forge_code;
  "forge/collaborators": typeof forge_collaborators;
  "forge/deploy": typeof forge_deploy;
  "forge/events": typeof forge_events;
  "forge/extras": typeof forge_extras;
  "forge/fanout": typeof forge_fanout;
  "forge/health": typeof forge_health;
  "forge/inbox": typeof forge_inbox;
  "forge/insights": typeof forge_insights;
  "forge/integrations": typeof forge_integrations;
  "forge/issues": typeof forge_issues;
  "forge/lfs": typeof forge_lfs;
  "forge/limits": typeof forge_limits;
  "forge/live": typeof forge_live;
  "forge/moderation": typeof forge_moderation;
  "forge/notifications": typeof forge_notifications;
  "forge/oauth": typeof forge_oauth;
  "forge/operations": typeof forge_operations;
  "forge/orgPolicy": typeof forge_orgPolicy;
  "forge/orgSecurity": typeof forge_orgSecurity;
  "forge/people": typeof forge_people;
  "forge/pipelines": typeof forge_pipelines;
  "forge/policy": typeof forge_policy;
  "forge/presence": typeof forge_presence;
  "forge/profiles": typeof forge_profiles;
  "forge/providers": typeof forge_providers;
  "forge/pushes": typeof forge_pushes;
  "forge/reactions": typeof forge_reactions;
  "forge/releases": typeof forge_releases;
  "forge/repos": typeof forge_repos;
  "forge/runners": typeof forge_runners;
  "forge/search": typeof forge_search;
  "forge/secretAlerts": typeof forge_secretAlerts;
  "forge/security": typeof forge_security;
  "forge/sourceFiles": typeof forge_sourceFiles;
  "forge/speculation": typeof forge_speculation;
  "forge/stackLanding": typeof forge_stackLanding;
  "forge/sync": typeof forge_sync;
  "forge/teams": typeof forge_teams;
  "forge/timelines": typeof forge_timelines;
  "forge/tokens": typeof forge_tokens;
  "forge/triggers": typeof forge_triggers;
  "forge/uploads": typeof forge_uploads;
  "forge/upstreams": typeof forge_upstreams;
  "forge/views": typeof forge_views;
  "forge/watches": typeof forge_watches;
  "forge/webhooks": typeof forge_webhooks;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/accessRules": typeof lib_accessRules;
  "lib/achievements": typeof lib_achievements;
  "lib/acl": typeof lib_acl;
  "lib/actor": typeof lib_actor;
  "lib/audit": typeof lib_audit;
  "lib/baseLandings": typeof lib_baseLandings;
  "lib/changeTypes": typeof lib_changeTypes;
  "lib/changes": typeof lib_changes;
  "lib/codeowners": typeof lib_codeowners;
  "lib/contribute": typeof lib_contribute;
  "lib/errors": typeof lib_errors;
  "lib/events": typeof lib_events;
  "lib/forks": typeof lib_forks;
  "lib/functions": typeof lib_functions;
  "lib/grants": typeof lib_grants;
  "lib/idempotency": typeof lib_idempotency;
  "lib/input": typeof lib_input;
  "lib/issues": typeof lib_issues;
  "lib/mail": typeof lib_mail;
  "lib/mailTemplate": typeof lib_mailTemplate;
  "lib/openChanges": typeof lib_openChanges;
  "lib/orgPolicy": typeof lib_orgPolicy;
  "lib/paginate": typeof lib_paginate;
  "lib/pierre": typeof lib_pierre;
  "lib/plan": typeof lib_plan;
  "lib/policyFile": typeof lib_policyFile;
  "lib/present": typeof lib_present;
  "lib/profiles": typeof lib_profiles;
  "lib/stats": typeof lib_stats;
  "lib/sweeps": typeof lib_sweeps;
  "lib/time": typeof lib_time;
  "lib/tokens": typeof lib_tokens;
  "lib/triggerFile": typeof lib_triggerFile;
  "lib/uploads": typeof lib_uploads;
  "lib/usage": typeof lib_usage;
  mail: typeof mail;
  migrations: typeof migrations;
  plans: typeof plans;
  profiles: typeof profiles;
  seed: typeof seed;
  storeWorker: typeof storeWorker;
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
  betterAuth: import("@convex-dev/better-auth/_generated/component.js").ComponentApi<"betterAuth">;
  presence: import("@convex-dev/presence/_generated/component.js").ComponentApi<"presence">;
  migrations: import("@convex-dev/migrations/_generated/component.js").ComponentApi<"migrations">;
};
