import type { Client } from "discord.js";
import type { DebateRole } from "./dual-bot-debate.js";

type HostClient = Pick<Client, "login" | "destroy" | "user">;
type DebateApplication = { start(): void; close(): void };

export type DualBotDebateHostResult =
  | { status: "disabled" }
  | { status: "started"; stop(): void };

/** Logs in only the second client and starts the injected runtime behind an exact true gate. */
export async function startDualBotDebateHostIfEnabled(
  enabled: boolean,
  options: {
    primary: HostClient;
    secondary: HostClient;
    secondaryToken: string;
    expectedIds: Record<DebateRole, string>;
    createApplication: (botUserIds: Record<DebateRole, string>) => DebateApplication;
  },
): Promise<DualBotDebateHostResult> {
  if (enabled !== true) return { status: "disabled" };

  let application: DebateApplication | undefined;
  let stopped = false;
  try {
    const iseolId = options.expectedIds.iseol.trim();
    const guinyoonId = options.expectedIds.guinyoon.trim();
    if (options.primary === options.secondary || !options.secondaryToken.trim()
      || !isDiscordId(iseolId) || !isDiscordId(guinyoonId) || iseolId === guinyoonId) {
      throw new Error("invalid_dual_bot_host_config");
    }
    assertIdentity(options.primary, iseolId, "iseol");
    await options.secondary.login(options.secondaryToken.trim());
    assertIdentity(options.primary, iseolId, "iseol");
    assertIdentity(options.secondary, guinyoonId, "guinyoon");

    application = options.createApplication({ iseol: iseolId, guinyoon: guinyoonId });
    application.start();
    return {
      status: "started",
      stop() {
        if (stopped) return;
        stopped = true;
        try { application?.close(); } finally { options.secondary.destroy(); }
      },
    };
  } catch {
    try { application?.close(); } catch { /* preserve fail-closed startup result */ }
    try { options.secondary.destroy(); } catch { /* never keep a partial secondary session */ }
    throw new Error("dual_bot_host_start_failed");
  }
}

function assertIdentity(client: HostClient, expectedId: string, role: DebateRole): void {
  if (client.user?.id !== expectedId) throw new Error(`debate_client_identity_mismatch:${role}`);
}

function isDiscordId(value: string): boolean {
  return /^\d{17,20}$/u.test(value);
}
