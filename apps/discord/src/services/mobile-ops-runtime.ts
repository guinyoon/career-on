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
  jebrisApiToken = config.mobileOpsJebrisApiToken,
  cliApiToken = config.mobileOpsCliApiToken,
  mcpApiToken = config.mobileOpsMcpApiToken,
) {
  if (!ownerIdsCsv.trim() && !ownerApiToken && !workerId && !workerToken && !jebrisApiToken && !cliApiToken && !mcpApiToken) return undefined;
  const ownerIds = [...new Set(ownerIdsCsv.split(",").map((id) => id.trim()).filter(Boolean))];
  if (ownerIds.some((id) => !discordIdSchema.safeParse(id).success)) {
    throw new Error("MOBILE_OPS_OWNER_DISCORD_IDS must contain valid Discord user IDs");
  }
  if (Boolean(workerId) !== Boolean(workerToken)) throw new Error("MOBILE_OPS_WORKER_ID and MOBILE_OPS_WORKER_TOKEN must be configured together");
  if (jebrisApiToken && !ownerApiToken && ownerIds.length === 0) throw new Error("MOBILE_OPS_JEBRIS_API_TOKEN requires an owner approval identity");
  if (jebrisApiToken && !ownerApiToken && ownerIds.length !== 1) throw new Error("MOBILE_OPS_JEBRIS_API_TOKEN requires exactly one Discord owner or a separate owner API token");
  if (ownerApiToken && jebrisApiToken && ownerApiToken === jebrisApiToken) throw new Error("MOBILE_OPS owner and Jebris API tokens must be distinct");
  const ingressTokens = [ownerApiToken, jebrisApiToken, cliApiToken, mcpApiToken].filter(Boolean);
  if (new Set(ingressTokens).size !== ingressTokens.length) throw new Error("MOBILE_OPS entry API tokens must be distinct");
  for (const [name, token] of [["CLI", cliApiToken], ["MCP", mcpApiToken]] as const) {
    if (token && !ownerApiToken && ownerIds.length === 0) throw new Error(`MOBILE_OPS_${name}_API_TOKEN requires an owner approval identity`);
    if (token && !ownerApiToken && ownerIds.length !== 1) throw new Error(`MOBILE_OPS_${name}_API_TOKEN requires exactly one Discord owner or a separate owner API token`);
  }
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
  if (ownerApiToken || workerToken || jebrisApiToken || cliApiToken || mcpApiToken) {
    const entries: Array<{ token: string; value: CommandPrincipal }> = [
      ...(ownerApiToken ? [{ token: ownerApiToken, value: {
        subject: ownerSubject, source: "portal" as const,
        scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control", "command:approve"],
      } }] : []),
      ...(jebrisApiToken ? [{ token: jebrisApiToken, value: {
        subject: ownerSubject, source: "jebris" as const,
        scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control"],
      } }] : []),
      ...(cliApiToken ? [{ token: cliApiToken, value: {
        subject: ownerSubject, source: "cli" as const,
        scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control"],
      } }] : []),
      ...(mcpApiToken ? [{ token: mcpApiToken, value: {
        subject: ownerSubject, source: "mcp" as const,
        scopes: ["work:read", "factory:read", "team:read", "review:read", "opportunity:read", "task:control", "factory:control"],
      } }] : []),
    ];
    apiOptions = {
      ledger,
      resolvePrincipal: entries.length ? createBearerTokenResolver<CommandPrincipal>(entries) : () => undefined,
      resolveWorker: workerToken && workerId ? createBearerTokenResolver([{ token: workerToken, value: { workerId } }]) : () => undefined,
    };
  }
  return { adapter, ledger, apiOptions, close: () => ledger.close() };
}
