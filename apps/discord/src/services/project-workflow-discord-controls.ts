import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
} from "discord.js";
import {
  hasCurrentPlanningConsensus,
  projectWorkflowPlanningQualitySchema,
  SQLiteProjectWorkflowStore,
  type ProjectWorkflow,
} from "./project-workflow.js";
import type { ProjectWorkflowWorker } from "./project-workflow-worker.js";

const ACTIONS = ["stop", "resume", "refresh-research", "approve-plan", "start-development", "more-plans"] as const;
export type ProjectWorkflowButtonAction = typeof ACTIONS[number];

export function projectWorkflowButtonId(workflow: ProjectWorkflow, action: ProjectWorkflowButtonAction): string {
  return `pwf:v1:${workflow.id}:${workflow.version}:${action}`;
}

export function parseProjectWorkflowButtonId(value: string): { workflowId: string; version: number; action: ProjectWorkflowButtonAction } | null {
  const match = /^pwf:v1:([A-Za-z0-9_-]{1,64}):([1-9]\d{0,8}):(stop|resume|refresh-research|approve-plan|start-development|more-plans)$/u.exec(value);
  if (!match) return null;
  const [, workflowId, version, action] = match;
  if (!workflowId || !version || !action) return null;
  return { workflowId, version: Number(version), action: action as ProjectWorkflowButtonAction };
}

export function projectWorkflowCard(workflow: ProjectWorkflow): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const consensusPassed = hasCurrentPlanningConsensus(workflow);
  const stageName: Record<ProjectWorkflow["stage"], string> = {
    research: "자료 조사", debate: "상호 검토·반박", plan_approval: "기획 승인 대기",
    development_approval: "개발 시작 승인 대기", development: "개발", security_review: "보안 검토",
    code_review: "코드 리뷰", troubleshooting: "자동 트러블슈팅", done: "완료",
  };
  const statusName: Record<ProjectWorkflow["status"], string> = {
    running: "자동 진행 중", awaiting_owner: "창업자 결정 대기", paused: "일시 정지",
    failed: "오류", cancelled: "취소", done: "완료",
  };
  const planningProgress = workflow.status === "cancelled"
    ? "이 작업은 취소되었습니다. 새 워크플로를 시작해야 합니다."
    : ["paused", "failed"].includes(workflow.status)
    ? `자동 진행이 멈춰 있습니다.${workflow.lastErrorCode ? " 오류 코드를 확인하고, 원인을 해결한 뒤 이어하기를 사용해 주세요." : " 이어하기를 누르면 작업을 재개합니다."}`
    : workflow.status === "done"
      ? "워크플로가 완료되었습니다."
      : workflow.status === "awaiting_owner" && workflow.stage === "development_approval"
        ? "기획이 승인되었습니다. 창업자의 개발 시작 결정을 기다리고 있습니다."
        : workflow.status === "awaiting_owner" && workflow.stage !== "plan_approval"
          ? "창업자의 결정을 기다리고 있습니다."
          : workflow.stage === "research"
            ? "두 봇이 공고 원문과 사용자 문제를 나눠 조사하고 있습니다. 조사가 끝나면 서로 다른 기획안을 작성합니다."
            : workflow.stage === "debate"
      ? workflow.planningSession?.phase === "review"
        ? `두 기획안 초안 작성 완료 · 서로 상대 안을 검토 중 (검토 ${workflow.planningSession.reviewRound + 1}회차)`
        : workflow.planningSession?.phase === "revise"
          ? `교차 검토 완료 · 서로 받은 근거 기반 피드백을 반영 중 (수정 ${workflow.planningSession.revisionRounds}회차)`
          : workflow.planningSession?.phase === "final_evaluation"
        ? "양쪽 수정안을 평가하고 단일 통합안을 만든 뒤, 같은 버전을 두 봇이 각각 승인해야 창업자 검토를 요청합니다."
            : "두 봇이 서로 다른 관점의 기획안을 작성하고 교차 검토를 이어갑니다. 피드백 반영과 최종 평가 후 결과를 기획안 채널에 게시합니다."
      : workflow.stage === "plan_approval"
        ? `두 기획안 작성과 상호 평가를 완료했습니다. ${workflow.channels?.specification ? `<#${workflow.channels.specification}>` : "기획안 채널"}에서 결과를 확인해 주세요.`
        : workflow.status === "running" ? "현재 단계의 작업을 자동 진행 중입니다." : "현재 상태를 확인해 주세요.";
  const description = [
    `**단계:** ${stageName[workflow.stage]}`,
    `**상태:** ${statusName[workflow.status]}`,
    `**작업 ID:** \`${workflow.id}\` · 버전 ${workflow.version}`,
    planningProgress ? `\n**진행 상황:** ${planningProgress}` : "",
    workflow.lastErrorCode ? `\n**오류 코드:** \`${workflow.lastErrorCode}\`` : "",
    workflow.planningQuality ? `\n**검토 상태 (점수는 완료 기준 아님 · ${workflow.planningQuality.rubricKind === "official" && workflow.planningQuality.rubricVerified ? "공식 심사표" : "내부 보조기준"}):** ${workflow.planningQuality.candidates.map((item) =>
      `${item.role === "iseol" ? "이설" : "구인윤"} 초기 ${item.initialSelfScore}/${item.initialPeerScore} → 최종 ${item.selfScore}/${item.peerScore}${item.blockingIssues ? ` · 지적 ${item.blockingIssues}` : ""}`
    ).join(" / ")} · ${consensusPassed ? "동일 버전 양 봇 승인" : "동일 버전 상호 승인 확인 필요"}` : "",
  ].filter(Boolean).join("\n");
  const embed = new EmbedBuilder().setTitle(`🗂️ ${workflow.title}`).setDescription(description).setFooter({ text: "오너 전용 제어 · 버튼은 현재 작업 버전에만 유효" });
  const buttons: ButtonBuilder[] = [];
  if (workflow.stage === "plan_approval" && workflow.status === "awaiting_owner") {
    if (consensusPassed) {
      buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "approve-plan")).setLabel("기획 승인").setStyle(ButtonStyle.Primary));
    }
    buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "more-plans")).setLabel("더 작성하기").setStyle(ButtonStyle.Secondary));
  }
  if (workflow.stage === "development_approval" && workflow.status === "awaiting_owner") {
    buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "start-development")).setLabel("개발 시작").setStyle(ButtonStyle.Success));
  }
  if (workflow.status === "running") {
    buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "stop")).setLabel("자동 진행 중지").setStyle(ButtonStyle.Danger));
  } else if (["paused", "failed"].includes(workflow.status) && !["plan_approval", "development_approval"].includes(workflow.stage)) {
    buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "resume")).setLabel("이어하기").setStyle(ButtonStyle.Secondary));
    if (workflow.stage === "debate" && workflow.source.kind === "contest"
      && workflow.artifacts?.some((artifact) => artifact.stage === "research")) {
      buttons.push(new ButtonBuilder().setCustomId(projectWorkflowButtonId(workflow, "refresh-research")).setLabel("조사부터 다시").setStyle(ButtonStyle.Primary));
    }
  }
  return { embeds: [embed], components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [] };
}

export function applyProjectWorkflowButton(input: {
  store: SQLiteProjectWorkflowStore;
  customId: string;
  actorId: string;
  guildId: string;
  now?: number;
  cancel?: (workflowId: string) => void;
}): ProjectWorkflow {
  const parsed = parseProjectWorkflowButtonId(input.customId);
  if (!parsed) throw new Error("invalid_workflow_button");
  const workflow = input.store.get(parsed.workflowId);
  if (!workflow) throw new Error("workflow_not_found");
  if (workflow.ownerId !== input.actorId) throw new Error("owner_only");
  if (workflow.guildId !== input.guildId) throw new Error("workflow_guild_mismatch");
  if (workflow.version !== parsed.version) throw new Error("stale_workflow_version");
  const now = input.now ?? Date.now();
  switch (parsed.action) {
    case "stop": {
      const stopped = input.store.stop(input.actorId, workflow.id, parsed.version, now);
      input.cancel?.(workflow.id);
      return stopped;
    }
    case "resume": return input.store.resume(input.actorId, workflow.id, parsed.version, now);
    case "refresh-research": return input.store.restartResearch(input.actorId, workflow.id, parsed.version, now);
    case "approve-plan":
      if (!hasCurrentPlanningConsensus(workflow)) throw new Error("planning_consensus_not_reached");
      if (!workflow.planVersion || !workflow.planDigest) throw new Error("plan_digest_missing");
      return input.store.approvePlan(input.actorId, workflow.id, parsed.version, workflow.planVersion, workflow.planDigest, now);
    case "more-plans": return input.store.startMorePlanning(input.actorId, workflow.id, parsed.version, now);
    case "start-development":
      if (!workflow.approvedPlanDigest) throw new Error("approved_plan_digest_missing");
      return input.store.startDevelopment(input.actorId, workflow.id, parsed.version, workflow.approvedPlanDigest, now);
  }
}

export async function handleProjectWorkflowButton(
  interaction: ButtonInteraction,
  input: { store: SQLiteProjectWorkflowStore; worker?: ProjectWorkflowWorker },
): Promise<boolean> {
  if (!interaction.customId.startsWith("pwf:")) return false;
  if (!interaction.inGuild() || !interaction.guildId) {
    await interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
    return true;
  }
  try {
    const next = applyProjectWorkflowButton({
      store: input.store,
      customId: interaction.customId,
      actorId: interaction.user.id,
      guildId: interaction.guildId,
      cancel: (id) => input.worker?.cancelWorkflow(id),
    });
    await interaction.update(projectWorkflowCard(next));
  } catch (error) {
    const code = error instanceof Error ? error.message : "workflow_action_failed";
    const message = code === "owner_only" ? "작업 소유자만 이 버튼을 사용할 수 있습니다."
      : code === "workflow_guild_mismatch" ? "이 작업이 만들어진 서버에서만 사용할 수 있습니다."
        : code === "stale_workflow_version" ? "이 버튼은 이전 작업 버전입니다. 최신 프로젝트 카드를 확인해 주세요."
          : "작업 상태가 바뀌었거나 승인 조건을 확인할 수 없습니다. 최신 프로젝트 카드를 확인해 주세요.";
    await interaction.reply({ content: message, ephemeral: true });
  }
  return true;
}
