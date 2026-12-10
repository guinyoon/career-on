import { SlashCommandBuilder, type ChatInputCommandInteraction } from "discord.js";

export interface GuinyoonRuntimeStatus {
  gptConnected: boolean;
  codexWorkspaceCount: number;
  remoteDebateConfigured: boolean;
  taskRelay: { enabled: boolean; lastSuccessfulContactAt?: number; lastErrorCode?: string };
}

export const guinyoonStatusCommand = new SlashCommandBuilder()
  .setName("guinyoon")
  .setDescription("구인윤 봇 상태")
  .addSubcommand((command) => command
    .setName("status")
    .setDescription("구인윤 봇의 연결 상태를 확인합니다"));

export async function handleGuinyoonStatusCommand(interaction: ChatInputCommandInteraction, status: GuinyoonRuntimeStatus = {
  gptConnected: false, codexWorkspaceCount: 0, remoteDebateConfigured: false, taskRelay: { enabled: false },
}): Promise<void> {
  if (interaction.commandName !== "guinyoon" || interaction.options.getSubcommand() !== "status") return;
  const relay = !status.taskRelay.enabled ? "중계 꺼짐"
    : status.taskRelay.lastSuccessfulContactAt !== undefined && Date.now() - status.taskRelay.lastSuccessfulContactAt < 45_000
      ? `서버 응답 확인 · ${new Date(status.taskRelay.lastSuccessfulContactAt).toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul" })}`
      : status.taskRelay.lastErrorCode ? `연결 오류 · ${status.taskRelay.lastErrorCode}` : "설정됨 · coordinator 응답 대기";
  await interaction.reply({
    content: [
      `구인윤 봇 온라인 · ${interaction.client.user?.username ?? "이름 확인 중"}`,
      `GPT 계정 · ${status.gptConnected ? "연결 정보 저장됨" : "미연결"}`,
      `Codex · ${status.codexWorkspaceCount > 0 ? `workspace 설정됨 ${status.codexWorkspaceCount}개 · CLI 로그인은 작업 전까지 미검증` : "꺼짐"}`,
      `이설 서버 작업 중계 · ${relay}`,
      `원격 토론 명령 · ${status.remoteDebateConfigured ? "설정됨" : "꺼짐"}`,
      "한도·실제 모델 응답은 별도 요청 전에는 확인하지 않습니다.",
    ].join("\n"),
    ephemeral: true,
  });
}
