import { z } from "zod";
import { config } from "../config.js";
import { MobileOpsDiscordAdapter } from "../commands/remote.js";
import { MobileCommandLedger, type CommandPrincipal } from "./mobile-command-ledger.js";

const discordIdSchema = z.string().regex(/^\d{17,20}$/u);

/** Off by default. A founder explicitly opts in by supplying their Discord user ID. */
export function createMobileOpsRuntime(ownerIdsCsv = config.mobileOpsOwnerDiscordIds, databasePath = config.mobileOpsDatabase) {
  if (!ownerIdsCsv.trim()) return undefined;
  const ownerIds = [...new Set(ownerIdsCsv.split(",").map((id) => id.trim()).filter(Boolean))];
  if (ownerIds.length === 0 || ownerIds.some((id) => !discordIdSchema.safeParse(id).success)) {
    throw new Error("MOBILE_OPS_OWNER_DISCORD_IDS must contain valid Discord user IDs");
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
  return { adapter, close: () => ledger.close() };
}
