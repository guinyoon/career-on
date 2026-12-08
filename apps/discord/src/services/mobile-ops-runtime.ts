import { z } from "zod";
import { config } from "../config.js";
import { MobileOpsDiscordAdapter } from "../commands/remote.js";
import { createBearerTokenResolver, type MobileCommandApiOptions } from "./mobile-command-api.js";
import { MobileCommandLedger, type CommandPrincipal } from "./mobile-command-ledger.js";

const discordIdSchema = z.string().regex(/^\d{17,20}$/u);

/** Off by default. A founder explicitly opts in by supplying their Discord user ID. */
export function createMobileOpsRuntime(
  ownerIdsCsv = config.mobileOpsOwnerDiscordIds,
  databasePath = config.mobileOpsDatabase,
  ownerApiToken = config.mobileOpsOwnerApiToken,
  workerId = config.mobileOpsWorkerId,
  workerToken = config.mobileOpsWorkerToken,
) {
  if (!ownerIdsCsv.trim() && !ownerApiToken && !workerId && !workerToken) return undefined;
  const ownerIds = [...new Set(ownerIdsCsv.split(",").map((id) => id.trim()).filter(Boolean))];
  if (ownerIds.some((id) => !discordIdSchema.safeParse(id).success)) {
    throw new Error("MOBILE_OPS_OWNER_DISCORD_IDS must contain valid Discord user IDs");
  }
  if (Boolean(workerId) !== Boolean(workerToken)) throw new Error("MOBILE_OPS_WORKER_ID and MOBILE_OPS_WORKER_TOKEN must be configured together");
  const owners = new Set(ownerIds);
  const ledger = new MobileCommandLedger(databasePath);
  const adapter = new MobileOpsDiscordAdapter({
    ledger,
    resolvePrincipal(discordUserId): CommandPrincipal | undefined {
      if (!owners.has(discordUserId)) return undefined;
      return {
        subject: `discord:${discordUserId}`,
        source: "discord",
        scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control", "command:approve"],
      };
    },
  });
  const ownerSubject = ownerIds[0] ? `discord:${ownerIds[0]}` : "mobile-owner";
  let apiOptions: MobileCommandApiOptions | undefined;
  if (ownerApiToken || workerToken) {
    apiOptions = {
      ledger,
      resolvePrincipal: ownerApiToken ? createBearerTokenResolver([{
        token: ownerApiToken,
        value: {
          subject: ownerSubject, source: "portal",
          scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control", "command:approve"],
        },
      }]) : () => undefined,
      resolveWorker: workerToken && workerId ? createBearerTokenResolver([{ token: workerToken, value: { workerId } }]) : () => undefined,
    };
  }
  return { adapter, ledger, apiOptions, close: () => ledger.close() };
}
