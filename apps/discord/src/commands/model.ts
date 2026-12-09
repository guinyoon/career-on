import { ChatInputCommandInteraction, SlashCommandBuilder } from "discord.js";
import { ModelRouteUnavailableError, modelSelectionSchema, type ModelRequestRouter, type ModelRouteCatalog, type ModelSelection } from "../services/model-selection.js";

export const modelCommand = new SlashCommandBuilder()
  .setName("model")
  .setDescription("이번 요청에 사용할 모델을 고르거나 사용 가능한 연결을 봅니다")
  .addStringOption((option) => option.setName("provider").setDescription("이번 요청의 모델 연결").setRequired(false)
    .addChoices(
      { name: "기본 GPT · GUINYOON 프로그램", value: "gpt-default" },
      { name: "Codex 개발 도구", value: "codex" },
    ))
  .addStringOption((option) => option.setName("model_id").setDescription("추가한 모델의 ID (선택 시 provider는 비워둠)").setRequired(false).setMaxLength(100))
  .addStringOption((option) => option.setName("request").setDescription("선택한 모델에 보낼 요청").setRequired(false).setMaxLength(1500));

export interface ModelDiscordAdapterOptions {
  router: ModelRequestRouter;
  resolvePrincipal: (discordUserId: string) => boolean;
  resolveBot: (interaction: ChatInputCommandInteraction) => "iseol" | "guinyoon" | undefined;
  makeRequestId?: () => string;
}

/** Discord adapter. A model choice is scoped to the submitted request and is never persisted as default. */
export class ModelDiscordAdapter {
  constructor(private readonly options: ModelDiscordAdapterOptions) {}

  async handle(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "model") return;
    if (!this.options.resolvePrincipal(interaction.user.id)) {
      await interaction.reply({ content: "모델 선택은 등록된 소유자만 사용할 수 있습니다.", ephemeral: true });
      return;
    }
    const bot = this.options.resolveBot(interaction);
    if (!bot) {
      await interaction.reply({ content: "이 Discord 앱에는 모델 경로가 연결되어 있지 않습니다.", ephemeral: true });
      return;
    }
    const rawProvider = interaction.options.getString("provider");
    const modelId = interaction.options.getString("model_id")?.trim();
    const request = interaction.options.getString("request")?.trim();
    if (rawProvider && modelId) {
      await interaction.reply({ content: "provider와 model_id 중 하나만 지정해 주세요.", ephemeral: true });
      return;
    }
    if (!rawProvider && !modelId && request) {
      await interaction.reply({ content: "요청을 보내려면 provider 또는 model_id를 선택해 주세요.", ephemeral: true });
      return;
    }

    if (!rawProvider && !modelId) {
      await interaction.deferReply({ ephemeral: true });
      let catalog: ModelRouteCatalog;
      try {
        catalog = await this.options.router.catalog({ bot, userId: interaction.user.id });
      } catch (error) {
        const message = error instanceof ModelRouteUnavailableError && error.reason === "request_timeout"
          ? "모델 연결 목록 응답 시간이 초과됐습니다. 잠시 후 다시 시도해 주세요."
          : "모델 연결 목록을 불러오지 못했습니다.";
        await interaction.editReply(clipDiscordText(message));
        return;
      }
      const routes = catalog.routes.map((route) => {
        const state = route.status === "available" ? "사용 가능" : "미연결";
        return `• **${route.label}** · ${state} — ${route.description}`;
      });
      await interaction.editReply(clipDiscordText(`기본 모델: **${catalog.default.provider === "guinyoon-gpt" ? "GPT · GUINYOON 프로그램" : catalog.default.provider}**\n모델 선택은 현재 요청에만 적용됩니다.\n\n${routes.join("\n")}`));
      return;
    }

    const parsed = modelSelectionSchema.safeParse(rawProvider
      ? rawProvider === "gpt-default" ? { provider: "guinyoon-gpt" } : { provider: rawProvider }
      : { provider: "custom", modelId });
    if (!parsed.success) {
      await interaction.reply({ content: "모델 선택이 올바르지 않습니다. /model 에서 연결 목록을 확인해 주세요.", ephemeral: true });
      return;
    }
    if (!request) {
      await interaction.reply({
        content: `모델 선택은 저장되지 않습니다. 이번 요청에 적용하려면 모델과 요청을 함께 입력해 주세요.\n선택: **${selectionLabel(parsed.data)}**\n예: /model provider:Codex request:코드 검토\n기본값은 GPT로 유지됩니다.`,
        allowedMentions: { parse: [] },
        ephemeral: true,
      });
      return;
    }

    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await this.options.router.submit({
        bot, userId: interaction.user.id, requestId: this.options.makeRequestId?.() ?? interaction.id,
        content: request, selection: parsed.data as ModelSelection,
      });
      await interaction.editReply(clipDiscordText(`**${selectionLabel(result.route)}** 경로로 요청을 전달했습니다.\n\n${result.message}`));
    } catch (error) {
      const reason = error instanceof ModelRouteUnavailableError
        ? error.reason === "provider_not_connected" ? "선택한 모델 연결이 아직 활성화되어 있지 않습니다."
          : error.reason === "unknown_model" ? "등록되지 않은 모델 ID입니다."
            : "요청 시간이 초과됐습니다. 연결이 응답하지 않아 요청을 중단했습니다."
        : "모델 요청을 처리하지 못했습니다.";
      await interaction.editReply(`${reason} 기본 GPT 설정은 바뀌지 않았습니다.`);
    }
  }
}

function clipDiscordText(value: string, maxLength = 1850): string {
  const safe = value.replace(/@/gu, "@\u200b");
  if (safe.length <= maxLength) return safe;
  let clipped = safe.slice(0, maxLength - 1);
  const last = clipped.charCodeAt(clipped.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) clipped = clipped.slice(0, -1);
  return `${clipped}…`;
}

function selectionLabel(selection: ModelSelection): string {
  if (selection.provider === "guinyoon-gpt") return `GPT · GUINYOON 프로그램${selection.modelId && selection.modelId !== "gpt-default" ? ` (${selection.modelId})` : ""}`;
  if (selection.provider === "codex") return "Codex";
  return selection.modelId ?? "추가 모델";
}
