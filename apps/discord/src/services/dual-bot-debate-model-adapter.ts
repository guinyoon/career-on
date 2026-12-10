import { z } from "zod";
import type { DebateAgent, DebateAgentContext, DebateRole } from "./dual-bot-debate.js";
import type { ModelRequestRouter } from "./model-selection.js";

const draftSchema = z.object({
  kind: z.enum(["proposal", "challenge", "revision", "review"]),
  body: z.string().trim().min(1).max(6000),
  evidence: z.array(z.string().trim().min(1).max(500)).max(12),
}).strict();

type RoleValues = Record<DebateRole, string>;

/** Builds two independent debate agents on the existing per-bot GPT account router. */
export function createModelRoutedDebateAgents(
  router: ModelRequestRouter,
  options: { discordUserIds: RoleValues; accountRefs: RoleValues; modelIds: RoleValues },
): Record<DebateRole, DebateAgent> {
  assertDistinct(options.discordUserIds, "distinct_debate_bot_accounts_required");
  assertDistinct(options.accountRefs, "distinct_debate_model_accounts_required");
  assertDistinct(options.modelIds, "distinct_debate_models_required");

  const makeAgent = (role: DebateRole): DebateAgent => ({
    role,
    discordUserId: options.discordUserIds[role],
    route: { provider: "guinyoon-gpt", model: options.modelIds[role], accountRef: options.accountRefs[role] },
    async generate(context: DebateAgentContext): Promise<unknown> {
      const result = await router.submit({
        bot: role,
        userId: options.discordUserIds[role],
        requestId: `${context.requestId}:${role}`,
        selection: { provider: "guinyoon-gpt", modelId: options.modelIds[role] },
        content: buildPrompt(context),
      });
      let output: unknown;
      try {
        output = JSON.parse(result.message);
      } catch {
        throw new Error("invalid_debate_agent_response");
      }
      const parsed = draftSchema.safeParse(output);
      if (!parsed.success || parsed.data.kind !== context.expectedKind) {
        throw new Error("invalid_debate_agent_response");
      }
      return parsed.data;
    },
  });

  return { iseol: makeAgent("iseol"), guinyoon: makeAgent("guinyoon") };
}

function buildPrompt(context: DebateAgentContext): string {
  return [
    "너는 두 봇 공동 검토의 한 역할이다. 상대의 결론을 무조건 따르지 말고 근거와 위험을 검토한다.",
    "아래 JSON 문맥을 검토하고 JSON 객체 하나만 반환한다. 형식: {\"kind\": proposal|challenge|revision|review, \"body\": 문자열, \"evidence\": 문자열 배열}.",
    `kind는 반드시 ${context.expectedKind}이어야 한다. 미확인 사실은 근거처럼 단정하지 않는다.`,
    JSON.stringify({
      subject: context.subject,
      taskId: context.taskId,
      sourceRevision: context.sourceRevision,
      ownerPrompt: context.ownerPrompt,
      priorTurns: context.turns.map(({ actor, kind, body, evidence }) => ({ actor, kind, body, evidence })),
    }),
  ].join("\n");
}

function assertDistinct(values: RoleValues, code: string): void {
  const iseol = values.iseol.trim();
  const guinyoon = values.guinyoon.trim();
  if (!iseol || !guinyoon || iseol === guinyoon) throw new Error(code);
}
