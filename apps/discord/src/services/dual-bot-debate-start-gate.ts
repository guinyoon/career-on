import type { DualBotDebateApplication } from "./dual-bot-debate-application.js";

export type DualBotDebateStartupResult =
  | { status: "disabled" }
  | { status: "started"; application: DualBotDebateApplication };

/** Construct and start the debate application only after an explicit true gate. */
export function startDualBotDebateIfEnabled(
  enabled: boolean,
  createApplication: () => DualBotDebateApplication,
): DualBotDebateStartupResult {
  if (enabled !== true) return { status: "disabled" };
  const application = createApplication();
  application.start();
  return { status: "started", application };
}
