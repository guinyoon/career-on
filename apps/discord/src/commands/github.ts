import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "../config.js";
import {
  connectGitHubUsername,
  GITHUB_CONNECT_SERVER_SCOPE,
  openGitHubConnectPicker,
  type GitHubConnectDeps,
} from "../services/github-account-discord.js";
import {
  findGitHubAccount,
  GitHubUserService,
  renderGitHubGrass,
  unlinkGitHubAccount,
} from "../services/github-user.js";

export const githubCommand = new SlashCommandBuilder()
  .setName("github")
  .setDescription("Discord 사용자와 GitHub 계정을 연결하고 프로필을 확인합니다.")
  .addSubcommand((subcommand) => subcommand
    .setName("connect")
    .setDescription("내 GitHub 계정을 목록에서 고르거나 사용자명으로 연결해요.")
    .addStringOption((option) => option
      .setName("username")
      .setDescription("GitHub 사용자명 (비우면 후보 목록을 보여 드려요)")
      .setMinLength(1)
      .setMaxLength(39)
      .setRequired(false)))
  .addSubcommand((subcommand) => subcommand
    .setName("profile")
    .setDescription("연결된 GitHub 프로필과 최근 1년 잔디를 확인합니다.")
    .addUserOption((option) => option
      .setName("user")
      .setDescription("확인할 Discord 사용자 (비우면 내 프로필)")))
  .addSubcommand((subcommand) => subcommand
    .setName("disconnect")
    .setDescription("내 Discord 계정과 GitHub 연결을 해제합니다."));

export type GitHubCommandDeps = Partial<GitHubConnectDeps>;

async function handleConnect(interaction: ChatInputCommandInteraction, deps: GitHubCommandDeps = {}): Promise<void> {
  if (!interaction.guildId) return;
  const typed = interaction.options.getString("username")?.trim() ?? "";

  if (!typed) {
    // No username: offer candidates from the server's GitHub Organizations (X-9).
    await openGitHubConnectPicker(interaction, GITHUB_CONNECT_SERVER_SCOPE, deps);
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const outcome = await connectGitHubUsername(interaction.guildId, interaction.user.id, typed, deps);
  if (!outcome.ok) {
    await interaction.editReply(outcome.message);
    return;
  }
  await interaction.editReply(
    `✅ <@${interaction.user.id}> 계정을 GitHub **@${outcome.link.githubLogin}**에 연결했어요.
이제 프로젝트 저장소에 커밋하면 연결 사용자 로그에 Discord 계정이 함께 보여요.`,
  );
}

async function handleProfile(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId || !interaction.guild) return;

  const target = interaction.options.getUser("user") ?? interaction.user;
  const link = await findGitHubAccount(interaction.guildId, target.id);
  if (!link) {
    const guide = target.id === interaction.user.id
      ? "먼저 `/github connect`로 계정을 연결해 주세요. 사용자명을 비우면 후보 목록을 보여 드려요."
      : "해당 사용자는 이 서버에 GitHub 계정을 연결하지 않았습니다.";
    await interaction.reply({ content: `❌ ${guide}`, ephemeral: true });
    return;
  }

  await interaction.deferReply();

  try {
    const github = new GitHubUserService(config.githubToken);
    const profile = await github.getProfile(link.githubLogin);
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    const displayName = member?.displayName ?? target.username;

    let grass: Buffer | null = null;
    let totalContributions: number | null = null;
    let totalCommitContributions: number | null = null;
    let grassWarning: string | null = null;

    try {
      const calendar = await github.getContributionCalendar(profile.login);
      totalContributions = calendar.totalContributions;
      totalCommitContributions = calendar.totalCommitContributions ?? null;
      grass = await renderGitHubGrass(calendar);
    } catch (error) {
      grassWarning = error instanceof Error ? error.message : "GitHub 잔디를 불러오지 못했습니다.";
      console.warn(`GitHub 잔디 조회 실패 (${profile.login})`, error);
    }

    const profileTitle = profile.name?.trim()
      ? `${profile.name.trim()} · @${profile.login}`
      : `@${profile.login}`;
    const bio = profile.bio?.trim();
    const description = bio
      ? `> ${bio.replace(/\n/g, "\n> ")}\n\n<@${target.id}>님의 개발 활동입니다.`
      : `<@${target.id}>님의 개발 활동입니다.`;

    const embed = new EmbedBuilder()
      .setColor(0x238636)
      .setAuthor({
        name: `${displayName} · GitHub Profile`,
        iconURL: target.displayAvatarURL({ size: 64 }),
      })
      .setTitle(profileTitle)
      .setURL(profile.htmlUrl)
      .setThumbnail(profile.avatarUrl)
      .setDescription(description)
      .addFields(
        {
          name: "🌱 최근 1년 기여",
          value: totalContributions === null
            ? "**조회 실패**"
            : `**${totalContributions.toLocaleString("ko-KR")}**`,
          inline: true,
        },
        {
          name: "💻 최근 1년 커밋",
          value: totalCommitContributions === null
            ? "**조회 실패**"
            : `**${totalCommitContributions.toLocaleString("ko-KR")}**`,
          inline: true,
        },
        {
          name: "📦 공개 저장소",
          value: `**${profile.publicRepos.toLocaleString("ko-KR")}**`,
          inline: true,
        },
        {
          name: "👤 팔로워",
          value: `**${profile.followers.toLocaleString("ko-KR")}**`,
          inline: true,
        },
        {
          name: "➡️ 팔로잉",
          value: `**${profile.following.toLocaleString("ko-KR")}**`,
          inline: true,
        },
      );

    const details = [
      profile.company ? `🏢 ${profile.company}` : null,
      profile.location ? `📍 ${profile.location}` : null,
    ].filter((value): value is string => Boolean(value));
    if (details.length > 0) {
      embed.addFields({ name: "Profile", value: details.join("\n").slice(0, 1024) });
    }

    if (grassWarning) {
      embed.setFooter({ text: `GitHub contribution graph를 불러오지 못했습니다 · ${grassWarning}`.slice(0, 2048) });
    } else {
      embed.setFooter({ text: "GitHub 최근 1년 활동" });
    }

    const profileButton = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel("GitHub에서 프로필 보기")
        .setStyle(ButtonStyle.Link)
        .setURL(profile.htmlUrl)
        .setEmoji("🔗"),
    );

    if (grass) {
      embed.setImage("attachment://github-grass.png");
      await interaction.editReply({
        embeds: [embed],
        files: [new AttachmentBuilder(grass, { name: "github-grass.png" })],
        components: [profileButton],
      });
      return;
    }

    await interaction.editReply({ embeds: [embed], components: [profileButton] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
    await interaction.editReply(`❌ GitHub 프로필 조회 실패\n\`${message}\``);
  }
}

async function handleDisconnect(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId) return;

  const removed = await unlinkGitHubAccount(interaction.guildId, interaction.user.id);
  if (!removed) {
    await interaction.reply({ content: "ℹ️ 현재 연결된 GitHub 계정이 없습니다.", ephemeral: true });
    return;
  }

  await interaction.reply({
    content: `✅ GitHub **@${removed.githubLogin}** 연결을 해제했습니다.`,
    ephemeral: true,
  });
}

export async function handleGitHubCommand(
  interaction: ChatInputCommandInteraction,
  deps: GitHubCommandDeps = {},
): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return;
  }

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "connect") await handleConnect(interaction, deps);
  if (subcommand === "profile") await handleProfile(interaction);
  if (subcommand === "disconnect") await handleDisconnect(interaction);
}
