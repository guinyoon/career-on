import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { ChatGPTPlanClient, ChatGPTPlanError, type ChatGPTProfileName } from "../services/chatgpt-plan.js";

const profiles = ["guinyoon", "iseol"] as const;
export const defaultProfile: ChatGPTProfileName = process.env.CHATGPT_PLAN_PROFILE?.trim().toLowerCase() === "iseol" ? "iseol" : "guinyoon";
export type GPTProfileResolver = (interaction: ChatInputCommandInteraction) => ChatGPTProfileName | undefined;

export const gptCommand = new SlashCommandBuilder()
  .setName("gpt")
  .setDescription("ChatGPT 계정 연결, 기획, 자료조사")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((command) => command.setName("connect").setDescription("ChatGPT 계정을 브라우저에서 연결합니다")
    .addStringOption((option) => option.setName("profile").setDescription("연결할 봇 역할").setRequired(true)
      .addChoices({ name: "구인윤", value: "guinyoon" }, { name: "이설", value: "iseol" })))
  .addSubcommand((command) => command.setName("status").setDescription("GPT 계정 연결 상태를 확인합니다"))
  .addSubcommand((command) => command.setName("models").setDescription("계정에서 사용할 수 있는 모델을 확인합니다")
    .addStringOption((option) => option.setName("profile").setDescription("조회할 봇 역할").setRequired(true)
      .addChoices({ name: "구인윤", value: "guinyoon" }, { name: "이설", value: "iseol" })))
  .addSubcommand((command) => command.setName("plan").setDescription("기획안을 요청합니다")
    .addStringOption((option) => option.setName("request").setDescription("기획할 내용").setRequired(true).setMaxLength(1500))
    .addStringOption((option) => option.setName("model").setDescription("사용할 연결 모델 ID (선택)").setRequired(false).setMaxLength(120)))
  .addSubcommand((command) => command.setName("research").setDescription("웹 자료조사를 요청합니다")
    .addStringOption((option) => option.setName("request").setDescription("조사 주제와 원하는 결과").setRequired(true).setMaxLength(1500))
    .addStringOption((option) => option.setName("model").setDescription("사용할 연결 모델 ID (선택)").setRequired(false).setMaxLength(120)));

export class GPTDiscordAdapter {
  constructor(
    private readonly client: Pick<ChatGPTPlanClient, "isConnected" | "connect" | "listModels" | "request">,
    private readonly allowedOwnerIds: ReadonlySet<string>,
    private readonly resolveProfile: GPTProfileResolver = () => defaultProfile,
  ) {}

  async handle(interaction: ChatInputCommandInteraction): Promise<void> {
    if (interaction.commandName !== "gpt") return;
    if (!isAllowedOwner(interaction, this.allowedOwnerIds)) {
      await interaction.reply({ content: "GPT 명령은 설정된 구인윤 오너만 사용할 수 있습니다.", ephemeral: true });
      return;
    }
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "status") {
      const lines = profiles.map((profile) => `• **${profile === "guinyoon" ? "구인윤" : "이설"}** · ${this.client.isConnected(profile) ? "ChatGPT 플랜 연결됨" : "미연결"}`);
      await interaction.reply({ content: `GPT 계정 상태\n${lines.join("\n")}\n\n요청은 호출한 경우에만 실행돼요.`, ephemeral: true });
      return;
    }
    if (subcommand === "connect") {
      const profile = interaction.options.getString("profile", true) as ChatGPTProfileName;
      await interaction.deferReply({ ephemeral: true });
      try {
        await this.client.connect(profile, async (url) => {
          const remoteAuth = process.platform !== "win32";
          const tunnel = process.env.CHATGPT_PLAN_SSH_TUNNEL_COMMAND?.trim();
          await interaction.editReply({
            content: `${remoteAuth
              ? `서버가 OAuth 요청을 기다립니다. 로컬 Windows PowerShell에서 SSH 터널을 열고, 그 터널을 유지한 채 아래 주소를 같은 PC 브라우저에서 여세요.${tunnel ? `\n\n\`\`\`powershell\n${tunnel}\n\`\`\`` : " CHATGPT_PLAN_SSH_TUNNEL_COMMAND가 설정되지 않아 접속 명령은 서버 관리자에게 확인하세요."}`
              : "로그인 창을 열었습니다. 창이 보이지 않으면 아래 주소를 봇이 실행 중인 PC의 브라우저에서 여세요."}\n\n${url}`,
            components: [],
          });
        });
        await interaction.editReply({ content: `✅ ${profile === "guinyoon" ? "구인윤" : "이설"} GPT 계정 연결 완료. 아직 모델 응답 요청은 보내지 않았어요.`, components: [] });
      } catch (error) {
        const code = safeDiagnosticCode(error);
        console.warn(`[ChatGPT connect] failed: ${code}`);
        await interaction.editReply({ content: `${connectionError(error)}\n진단 코드: \`${code}\``, components: [] });
      }
      return;
    }
    if (subcommand === "models") {
      const profile = interaction.options.getString("profile", true) as ChatGPTProfileName;
      await interaction.deferReply({ ephemeral: true });
      try {
        const models = await this.client.listModels(profile);
        const lines = models.slice(0, 30).map((model) => `• ${model.display_name} · \`${model.slug}\``);
        await interaction.editReply(lines.length ? `**${profile}** 계정 모델 목록\n${lines.join("\n")}` : "사용 가능한 모델이 없습니다.");
      } catch (error) { await interaction.editReply(connectionError(error)); }
      return;
    }
    if (subcommand === "plan" || subcommand === "research") {
      const profile = this.resolveProfile(interaction);
      if (!profile) {
        await interaction.reply({ content: "이 Discord 앱에는 연결된 GPT 역할이 없습니다.", ephemeral: true });
        return;
      }
      const purpose = subcommand;
      const request = interaction.options.getString("request", true).trim();
      const model = interaction.options.getString("model")?.trim() || undefined;
      await interaction.deferReply({ ephemeral: false });
      try {
        const result = await this.client.request({ name: profile, purpose, text: request, ...(model ? { model } : {}) });
        const chunks = splitDiscordText(`**${purpose === "plan" ? "기획" : "자료조사"} · ${result.model.display_name}**\n\n${result.text}`);
        await interaction.editReply(chunks[0]!);
        for (const chunk of chunks.slice(1, 8)) await interaction.followUp({ content: chunk, ephemeral: false });
        if (chunks.length > 8) await interaction.followUp({ content: "응답이 길어 뒤쪽 일부는 생략했어요. 범위를 나눠 다시 요청해 주세요.", ephemeral: false });
      } catch (error) { await interaction.editReply(requestError(error)); }
    }
  }
}

function isAllowedOwner(interaction: ChatInputCommandInteraction, ownerIds: ReadonlySet<string>): boolean {
  if (ownerIds.has(interaction.user.id)) return true;
  const allowedGuild = process.env.GUINYOON_DISCORD_GUILD_ID?.trim() || process.env.DISCORD_GUILD_ID?.trim();
  if (allowedGuild) return interaction.guildId === allowedGuild && interaction.guild?.ownerId === interaction.user.id;
  return interaction.client.guilds.cache.size === 1 && interaction.guild?.ownerId === interaction.user.id;
}

function splitDiscordText(value: string, max = 1750): string[] {
  const safe = value.replace(/@/gu, "@\u200b");
  const chunks: string[] = [];
  let remaining = safe;
  while (remaining.length > max && chunks.length < 8) {
    let cut = remaining.lastIndexOf("\n", max);
    if (cut < Math.floor(max * 0.6)) cut = remaining.lastIndexOf(" ", max);
    if (cut < Math.floor(max * 0.6)) cut = max;
    if (cut > 0 && /[\uD800-\uDBFF]/u.test(remaining[cut - 1] ?? "") && /[\uDC00-\uDFFF]/u.test(remaining[cut] ?? "")) cut -= 1;
    chunks.push(remaining.slice(0, cut)); remaining = remaining.slice(cut).trimStart();
  }
  if (remaining) chunks.push(remaining.slice(0, max));
  return chunks;
}

function connectionError(error: unknown): string {
  const code = error instanceof ChatGPTPlanError ? error.code : "connection_failed";
  if (code === "signin_already_pending") return "ChatGPT 로그인 절차가 이미 진행 중입니다.";
  if (code === "windows_dpapi_required") return "현재 Windows 사용자 계정의 DPAPI 보안 저장소가 필요합니다.";
  if (code === "credential_store_key_required") return "서버 자격 증명 저장 키가 설정되지 않았습니다. 운영 환경의 비밀 설정에 CHATGPT_PLAN_STORAGE_KEY를 넣어 주세요.";
  if (code === "credential_store_key_invalid") return "서버 자격 증명 저장 키 형식이 올바르지 않습니다.";
  if (code === "oauth_callback_unavailable") return "127.0.0.1:1455 OAuth 수신 포트를 열 수 없습니다. 해당 포트를 사용하는 프로그램을 닫고 다시 시도해 주세요.";
  if (code === "oauth_timeout") return "로그인 시간이 초과됐습니다. `/gpt connect`를 다시 실행해 주세요.";
  if (code === "consent_declined") return "ChatGPT 연결 동의를 완료하지 않았습니다.";
  if (code === "account_identity_mismatch") return "기존 프로필과 다른 계정으로 로그인했습니다. 다른 봇 프로필을 선택해 연결해 주세요.";
  if (code === "plan_scope_missing") return "ChatGPT 플랜 사용 권한이 승인되지 않았습니다. 연결을 다시 진행해 사용 동의를 확인해 주세요.";
  if (code === "credential_store_unavailable") return "로컬 암호화 자격 증명을 읽을 수 없습니다. 데이터 파일을 보존한 상태로 연결 상태를 점검해야 합니다.";
  if (code === "credential_store_write_failed") return "ChatGPT 인증은 됐지만 암호화 저장소에 저장하지 못했습니다.";
  if (code === "oauth_token_invalid_grant") return "ChatGPT 인증 코드가 만료되었거나 이미 사용됐습니다. 새 연결을 시작해 주세요.";
  if (code.startsWith("oauth_token_")) return "ChatGPT 토큰 교환이 거부됐습니다. 진단 코드를 확인해 주세요.";
  if (code === "id_token_validation_failed" || code === "id_token_signature_invalid") return "ChatGPT에서 받은 계정 확인을 검증하지 못했습니다.";
  if (code.startsWith("oauth_")) return "ChatGPT 로그인 승인 과정이 완료되지 않았습니다.";
  return "ChatGPT 연결을 완료하지 못했습니다. 진단 코드를 확인해 주세요.";
}

function safeDiagnosticCode(error: unknown): string {
  const value = error instanceof ChatGPTPlanError ? error.code
    : error && typeof error === "object" && "code" in error && typeof error.code === "string" ? `runtime_${error.code}`
      : error instanceof Error ? `runtime_${error.name}` : "unexpected_error";
  return /^[A-Za-z0-9_-]{1,100}$/u.test(value) ? value : "unexpected_error";
}

function requestError(error: unknown): string {
  const code = error instanceof ChatGPTPlanError ? error.code : "request_failed";
  if (code === "signin_required") return "GPT 계정이 연결되지 않았거나 다시 로그인이 필요합니다. `/gpt connect`를 실행해 주세요.";
  if (code === "model_not_available") return "지정한 모델은 이 계정에서 사용할 수 없습니다. `/gpt models profile:구인윤`에서 모델 ID를 확인해 주세요.";
  if (code === "no_models_available") return "이 계정에 사용 가능한 모델이 없습니다.";
  if (code === "plan_request_forbidden") return "이 계정이나 워크스페이스에서 ChatGPT 플랜 요청이 허용되지 않았습니다.";
  if (code === "response_http_429" || code === "usage_limit_exceeded") return "ChatGPT 플랜 사용 한도에 도달했어요. 잠시 멈추고 ChatGPT 설정의 Usage를 확인해 주세요.";
  if (code === "response_not_completed" || code === "response_failed") return "ChatGPT 응답이 완료되지 않았습니다. 불완전한 결과는 전달하지 않았어요.";
  return "GPT 요청을 완료하지 못했습니다. 저장된 GPT 기본 계정으로 자동 전환하지 않았어요.";
}
