export interface DebateCommandBotRegistration {
  token: string;
  applicationId: string;
}

export interface DebateCommandRegistrationTarget {
  role: "iseol" | "guinyoon";
  token: string;
  applicationId: string;
  commands: unknown[];
}

/** Builds an offline REST plan; this function never performs Discord writes. */
export function buildDualBotCommandRegistrationPlan(input: {
  enabled: boolean;
  iseol: DebateCommandBotRegistration;
  guinyoon?: DebateCommandBotRegistration;
  standardCommands: unknown[];
  guinyoonCommands?: unknown[];
  debateCommand: unknown;
}): DebateCommandRegistrationTarget[] {
  if (input.enabled !== true) {
    return [{
      role: "iseol",
      token: input.iseol.token,
      applicationId: input.iseol.applicationId,
      commands: [...input.standardCommands],
    }];
  }

  const guinyoon = input.guinyoon;
  if (!validAccount(input.iseol) || !guinyoon || !validAccount(guinyoon)
    || input.iseol.token === guinyoon.token || input.iseol.applicationId === guinyoon.applicationId) {
    throw new Error("two_distinct_debate_applications_required");
  }

  return [
    {
      role: "iseol",
      token: input.iseol.token,
      applicationId: input.iseol.applicationId,
      commands: [...input.standardCommands, input.debateCommand],
    },
    {
      role: "guinyoon",
      token: guinyoon.token,
      applicationId: guinyoon.applicationId,
      commands: [...(input.guinyoonCommands ?? []), input.debateCommand],
    },
  ];
}

function validAccount(account: DebateCommandBotRegistration): boolean {
  return typeof account.token === "string" && account.token.trim().length > 0
    && typeof account.applicationId === "string" && /^\d{17,20}$/u.test(account.applicationId);
}
