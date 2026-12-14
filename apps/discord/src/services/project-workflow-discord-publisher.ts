import { createHash } from "node:crypto";
import { ChannelType, type Client, type TextChannel } from "discord.js";
import { projectWorkflowCard } from "./project-workflow-discord-controls.js";
import { readableScoreEvidence } from "./project-workflow-planning.js";
import type { ProjectWorkflow, ProjectWorkflowStage, SQLiteProjectWorkflowStore } from "./project-workflow.js";
import type { SQLiteRoleTaskLedger } from "./role-task-ledger.js";

const outputChannelByStage: Partial<Record<ProjectWorkflowStage, string>> = {
  research: "research",
  debate: "discussion",
  development: "backend",
  troubleshooting: "backend",
  security_review: "security",
  code_review: "security",
};

/** Best-effort Discord projection of the durable workflow ledger. */
export function createProjectWorkflowDiscordPublisher(client: Client, store: SQLiteProjectWorkflowStore, roleTasks?: SQLiteRoleTaskLedger) {
  return async (workflow: ProjectWorkflow): Promise<void> => {
    if (!workflow.guildId || !workflow.channels || !workflow.categoryId) return;
    const guild = await client.guilds.fetch(workflow.guildId).catch(() => null);
    if (!guild) return;
    const transition = workflow.transitions.at(-1);
    const artifact = transition ? workflow.artifacts?.find((item) => item.ref === transition.outputRef && item.digest === transition.digest) : undefined;
    const finalPlanTransition = transition?.to === "plan_approval" && artifact?.stage === "debate";
    const targetKey = artifact && !finalPlanTransition ? outputChannelByStage[artifact.stage] : undefined;
    if (targetKey) {
      const channel = await guild.channels.fetch(workflow.channels[targetKey]!).catch(() => null);
      if (channel?.type === ChannelType.GuildText) {
        if (roleTasks) enqueueRoleContributions(roleTasks, workflow, workflow.channels[targetKey]!, transition!.eventId, artifact!.stage, artifact!.text);
        else await publishOnce(channel, transition!.eventId, artifact!.text);
      }
    }
    if (transition?.to === "debate" && workflow.planningSession && workflow.channels.discussion) {
      const updates = workflowDiscussionUpdates(workflow);
      if (updates.length) {
        if (roleTasks) enqueueDiscussionUpdates(roleTasks, workflow, workflow.channels.discussion, transition.eventId, updates);
        else {
          const channel = await guild.channels.fetch(workflow.channels.discussion).catch(() => null);
          if (channel?.type === ChannelType.GuildText) {
            await publishDiscussionUpdatesOnce(channel, transition.eventId, updates, client.user?.id ?? null);
          }
        }
      }
    }
    if (transition?.to === "plan_approval" && artifact?.stage === "debate") {
      const specificationId = workflow.channels.specification;
      const channel = specificationId ? await guild.channels.fetch(specificationId).catch(() => null) : null;
      const finalPlans = extractFinalPlans(artifact.text);
      if (channel?.type === ChannelType.GuildText && finalPlans.length) {
        if (roleTasks) enqueueFinalPlanAttachments(roleTasks, workflow, specificationId!, transition.eventId, finalPlans);
        else await publishPlanAttachments(channel, workflow, `${transition.eventId}:plan`, finalPlans);
      }
    }
    if (workflow.controlMessageId) {
      const overviewId = workflow.channels.overview;
      const channel = overviewId ? await guild.channels.fetch(overviewId).catch(() => null) : null;
      if (channel?.type === ChannelType.GuildText) {
        const message = await channel.messages.fetch(workflow.controlMessageId).catch(() => null);
        if (message) {
          try { await message.edit({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } }); }
          catch (error) { console.warn("Project workflow card update failed", error instanceof Error ? error.name : "unknown"); }
        }
      }
    }
  };
}

export function workflowDiscussionUpdates(workflow: ProjectWorkflow): Array<{ role: "iseol" | "guinyoon"; content: string }> {
  const session = workflow.planningSession;
  const transition = workflow.transitions.at(-1);
  if (!session || transition?.to !== "debate") return [];
  const history = session.history.slice(-2);
  const updates: Array<{ role: "iseol" | "guinyoon"; content: string }> = [];
  for (const item of history) {
    const review = /^## (iseol|guinyoon) → (iseol|guinyoon) (?:상호 피드백|초기 기준선 · (\d+)\/100)/u.exec(item);
    if (review) {
      const role = review[1] as "iseol" | "guinyoon";
      const candidate = session.candidates.find((entry) => entry.role === review[2]);
      if (!candidate) continue;
      const baseline = Boolean(review[3]);
      const lines = [`## ${role === "iseol" ? "이설" : "구인윤"} → ${review[2] === "iseol" ? "이설" : "구인윤"} · ${baseline ? `초기 기준선 ${review[3]}/100` : `상호 검토 ${session.reviewRound}회차`}`];
      if (baseline) {
        const criteria = candidate.initialPeerCriteria ?? [];
        lines.push(`초기 기준선 점수 ${review[3]}/100`);
        if (criteria.length) {
          lines.push("", "### 기준별 근거");
          for (const criterion of criteria) lines.push(`- ${criterion.name}: ${criterion.score}/100 — ${criterion.evidence}`);
        }
        if (candidate.feedback.length) lines.push("", "### 기준선 검토 의견", ...candidate.feedback.map((note) => `- ${note}`));
        if (candidate.blockingIssues.length) lines.push("", "### 차단 이슈", ...candidate.blockingIssues.map((issue) => `- ${issue}`));
        updates.push({ role, content: lines.join("\n") });
        continue;
      }
      lines.push(`필수 수정 ${candidate.requiredRevisions.length}건 · 차단 이슈 ${candidate.blockingIssues.length}건`);
      if (candidate.requiredRevisions.length) {
        lines.push("", "### 반드시 수정할 항목");
        for (const issue of candidate.requiredRevisions) lines.push(`- ${issue}`);
      }
      if (candidate.optionalNotes.length) {
        lines.push("", "### 선택 개선 의견");
        for (const note of candidate.optionalNotes) lines.push(`- ${note}`);
      }
      if (candidate.blockingIssues.length) {
        lines.push("", "### 차단 이슈");
        for (const issue of candidate.blockingIssues) lines.push(`- ${issue}`);
      }
      if (!candidate.requiredRevisions.length && !candidate.optionalNotes.length && !candidate.blockingIssues.length
        && candidate.feedback.length) {
        lines.push("", "### 기준선 검토 의견", ...candidate.feedback.map((note) => `- ${note}`));
      }
      updates.push({ role, content: lines.join("\n") });
      continue;
    }
    const revision = /^## (iseol|guinyoon) 반박 반영 재작성/u.exec(item);
    if (revision) {
      const role = revision[1] as "iseol" | "guinyoon";
      updates.push({ role, content: `## ${role === "iseol" ? "이설" : "구인윤"} · 기획안 수정 반영\n필수 수정과 반론을 검토해 최신 초안을 반영했습니다. 다음 상호 검토를 진행합니다.` });
    }
  }
  return updates;
}

export async function syncProjectWorkflowControlCard(input: {
  store: SQLiteProjectWorkflowStore;
  workflowId: string;
  actorId: string;
  fetchMessage: (id: string) => Promise<{ id: string; edit(payload: unknown): Promise<unknown> } | null>;
  sendMessage: (payload: unknown) => Promise<{ id: string; edit(payload: unknown): Promise<unknown> }>;
}): Promise<ProjectWorkflow> {
  let workflow = input.store.get(input.workflowId);
  if (!workflow) throw new Error("workflow_not_found");
  if (workflow.ownerId !== input.actorId) throw new Error("owner_only");
  if (workflow.status !== "paused" && workflow.status !== "failed") throw new Error("workflow_not_recoverable");
  if (!workflow.channels?.overview) throw new Error("workflow_overview_unavailable");

  let message = workflow.controlMessageId ? await input.fetchMessage(workflow.controlMessageId).catch(() => null) : null;
  if (message) {
    await message.edit({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
    return workflow;
  }
  message = await input.sendMessage({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
  workflow = input.store.setControlMessage(workflow.id, input.actorId, workflow.version, message.id);
  await message.edit({ ...projectWorkflowCard(workflow), allowedMentions: { parse: [] } });
  return workflow;
}

function extractFinalPlans(text: string): Array<{ role: "iseol" | "guinyoon"; text: string }> {
  const marker = "## 기획안 채널 게시\n\n";
  const index = text.lastIndexOf(marker);
  if (index < 0) return [];
  return splitPlanApprovalByRole(text.slice(index + marker.length));
}

function enqueueRoleContributions(ledger: SQLiteRoleTaskLedger, workflow: ProjectWorkflow, channelId: string,
  eventId: string, stage: ProjectWorkflowStage, text: string): void {
  const contributions = stage === "research" ? splitResearchByRole(text)
    : stage === "debate" ? splitDebateByRole(text)
      : stage === "plan_approval" ? splitPlanApprovalByRole(text)
    : stage === "code_review" ? splitReviewByRole(text)
      : [{ role: "guinyoon" as const, text }];
  const eventDigest = createHash("sha256").update(eventId).digest("hex").slice(0, 24);
  const now = Date.now();
  for (const contribution of contributions) {
    const chunks = split(contribution.text, 1_650);
    for (const [index, chunk] of chunks.entries()) {
      const marker = `workflow:${eventDigest}:${contribution.role}:${index + 1}/${chunks.length}`;
      const content = `${contribution.role === "iseol" ? "이설" : "구인윤"} · ${stage}\n${chunk}`;
      const key = createHash("sha256").update(`${eventId}\0${contribution.role}\0${index + 1}`).digest("hex");
      ledger.enqueue({ role: contribution.role, kind: "discord.publish", workflowId: workflow.id, workflowVersion: workflow.version,
        idempotencyKey: key, payload: { channelId, eventMarker: marker, content: content.slice(0, 1_850) }, expiresAt: now + 10 * 60_000, now });
    }
  }
}

function enqueueDiscussionUpdates(ledger: SQLiteRoleTaskLedger, workflow: ProjectWorkflow, channelId: string,
  eventId: string, updates: Array<{ role: "iseol" | "guinyoon"; content: string }>): void {
  const eventDigest = createHash("sha256").update(eventId).digest("hex").slice(0, 24);
  const now = Date.now();
  for (const update of updates) {
    const chunks = split(update.content, 1_650);
    for (const [index, chunk] of chunks.entries()) {
      const part = `${index + 1}-of-${chunks.length}`;
      const marker = `workflow:${eventDigest}:${update.role}:discussion-v2:${part}`;
      const key = createHash("sha256").update(`${eventId}\0${update.role}\0discussion-v2\0${part}`).digest("hex");
      ledger.enqueue({ role: update.role, kind: "discord.publish", workflowId: workflow.id, workflowVersion: workflow.version,
        idempotencyKey: key, payload: { channelId, eventMarker: marker, content: `${chunks.length > 1 ? `[${part}]\n` : ""}${chunk}` },
        expiresAt: now + 10 * 60_000, now });
    }
  }
}

/** Idempotent direct-channel fallback matching the durable role-task marker format. */
export async function publishDiscussionUpdatesOnce(channel: TextChannel, eventId: string,
  updates: Array<{ role: "iseol" | "guinyoon"; content: string }>, botUserId: string | null): Promise<void> {
  if (!botUserId) return;
  const eventDigest = createHash("sha256").update(eventId).digest("hex").slice(0, 24);
  const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!recent) return;
  const existing = new Set([...(recent.values() ?? [])].filter((message) => message.author.id === botUserId)
    .map((message) => message.content.match(/\|\|workflow:([^|]+):([^|]+):discussion-v2:([^|]+)\|\|/u)?.[0]).filter(Boolean));
  for (const update of updates) {
    const chunks = split(update.content, 1_650);
    for (const [index, chunk] of chunks.entries()) {
      const part = `${index + 1}-of-${chunks.length}`;
      const marker = `||workflow:${eventDigest}:${update.role}:discussion-v2:${part}||`;
      if (existing.has(marker)) continue;
      await channel.send({ content: `${marker}\n${chunks.length > 1 ? `[${part}]\n` : ""}${chunk}`,
        allowedMentions: { parse: [] } });
      existing.add(marker);
    }
  }
}

export function enqueueFinalPlanAttachments(ledger: SQLiteRoleTaskLedger, workflow: ProjectWorkflow, channelId: string,
  eventId: string, plans: Array<{ role: "iseol" | "guinyoon"; text: string }>, now = Date.now()): void {
  const eventDigest = createHash("sha256").update(eventId).digest("hex").slice(0, 24);
  for (const plan of plans) {
    const document = normalizeFinalPlanDocument(plan.text);
    const title = /^# (.+)$/mu.exec(document)?.[1]?.slice(0, 140) ?? workflow.title;
    const quality = workflow.planningQuality?.candidates.find((candidate) => candidate.role === plan.role);
    const content = [
      `## ${plan.role === "iseol" ? "이설" : "구인윤"} · 최종 기획안`,
      `**${title}**`,
      quality ? `최종 자체 ${quality.selfScore}점 · 상대 ${quality.peerScore}점 · 필수 차단 ${quality.blockingIssues}건` : "최종 품질 평가 정보는 첨부 문서를 확인하세요.",
      "완성된 Markdown 문서를 첨부했습니다. 현장 검증·실제 구현·제출은 진행하지 않았습니다.",
    ].join("\n");
    const suffix = "readable-markdown-v1";
    const marker = `workflow:${eventDigest}:${plan.role}:${suffix}`;
    const key = createHash("sha256").update(`${eventId}\0${plan.role}\0${suffix}`).digest("hex");
    ledger.enqueue({ role: plan.role, kind: "discord.publish", workflowId: workflow.id, workflowVersion: workflow.version,
      idempotencyKey: key, payload: { channelId, eventMarker: marker, content,
        attachmentName: `${plan.role}-final-plan.md`, attachmentText: document }, expiresAt: now + 24 * 60 * 60_000, now });
  }
}

async function publishPlanAttachments(channel: TextChannel, workflow: ProjectWorkflow, eventId: string,
  plans: Array<{ role: "iseol" | "guinyoon"; text: string }>): Promise<void> {
  const eventDigest = createHash("sha256").update(eventId).digest("hex").slice(0, 24);
  for (const plan of plans) {
    const document = normalizeFinalPlanDocument(plan.text);
    const title = /^# (.+)$/mu.exec(document)?.[1]?.slice(0, 140) ?? workflow.title;
    const quality = workflow.planningQuality?.candidates.find((candidate) => candidate.role === plan.role);
    const marker = `||workflow:${eventDigest}:${plan.role}:readable-markdown-v1||`;
    const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    if ([...(recent?.values() ?? [])].some((message) => message.content.startsWith(marker))) continue;
    await channel.send({ content: `${marker}\n## ${plan.role === "iseol" ? "이설" : "구인윤"} · 최종 기획안\n**${title}**\n자체 ${quality?.selfScore ?? "—"}점 · 상대 ${quality?.peerScore ?? "—"}점 · 현장 검증·구현·제출은 미실행.\nMarkdown 첨부를 확인하세요.`,
      files: [{ attachment: Buffer.from(document, "utf8"), name: `${plan.role}-final-plan.md` }], allowedMentions: { parse: [] } });
  }
}

function splitDebateByRole(text: string): Array<{ role: "iseol" | "guinyoon"; text: string }> {
  const sections = text.split(/\n\n---\n\n/u);
  const result: Array<{ role: "iseol" | "guinyoon"; text: string }> = [];
  for (const section of sections) {
    const match = /^## \d+차 · (이설|구인윤) · [^\n]+\n\n([\s\S]*)$/u.exec(section.trim());
    if (match) result.push({ role: match[1] === "이설" ? "iseol" : "guinyoon", text: match[2]!.trim() });
  }
  return result.length ? result : [{ role: "guinyoon", text }];
}

export function splitResearchByRole(text: string): Array<{ role: "iseol" | "guinyoon"; text: string }> {
  const result: Array<{ role: "iseol" | "guinyoon"; text: string }> = [];
  for (const section of text.split(/\n\n---\n\n/u)) {
    const match = /^## (이설|구인윤) 독립 조사 ·[^\n]*\n\n([\s\S]*)$/u.exec(section.trim());
    if (match) result.push({ role: match[1] === "이설" ? "iseol" : "guinyoon", text: match[2]!.trim() });
  }
  return result.length ? result : [{ role: "guinyoon", text }];
}

export function splitPlanApprovalByRole(text: string): Array<{ role: "iseol" | "guinyoon"; text: string }> {
  const integrated = /^## 최종 통합 기획안\n\n([\s\S]*?)(?=\n\n## (?:내부 평가 대응|최종 동일 버전 상호 승인)|$)/mu.exec(text);
  if (integrated?.[1]?.trim()) {
    const shared = integrated[1].trim();
    return [{ role: "iseol", text: shared }, { role: "guinyoon", text: shared }];
  }
  const headings = [...text.matchAll(/^## (?:완성|검토 중) 기획안 · (이설|구인윤) ·[^\n]*\n\n/gmu)];
  return headings.map((heading, index) => {
    const start = heading.index!;
    const end = headings[index + 1]?.index ?? text.length;
    const section = text.slice(start, end).replace(/\n\n---\n\n$/u, "").trim();
    return { role: heading[1] === "이설" ? "iseol" : "guinyoon", text: normalizeFinalPlanDocument(section) };
  });
}

export function normalizeFinalPlanDocument(text: string): string {
  const selfStart = text.indexOf("### 최종 자체 평가 기준표");
  const peerStart = text.indexOf("### 최종 상대 평가 기준표", selfStart + 1);
  const reviewStart = text.indexOf("### 상호 검토 · 반드시 반영", peerStart + 1);
  let normalized = text;
  if (selfStart >= 0 && peerStart > selfStart && reviewStart > peerStart) {
    const selfRows = parseFinalScoreRows(text.slice(selfStart, peerStart));
    const peerRows = parseFinalScoreRows(text.slice(peerStart, reviewStart));
    const peerByName = new Map(peerRows.map((row) => [row.name, row]));
    if (selfRows.length && selfRows.length === peerRows.length && selfRows.every((row) => peerByName.has(row.name))) {
      const rows = selfRows.map((row) => `| ${row.name} | ${row.weight} | ${row.score}/100 | ${peerByName.get(row.name)!.score}/100 |`);
      const selfEvidence = selfRows.map((row) => `**${row.name}:** ${row.evidence}`).join("\n\n");
      const peerEvidence = peerRows.map((row) => `**${row.name}:** ${row.evidence}`).join("\n\n");
      const replacement = ["### 최종 자체·상대 평가 기준표", "| 공식 심사기준 | 배점 | 자체 평가 | 상대 평가 |", "|---|---:|---:|---:|",
        ...rows, "", "#### 자체 평가 근거", selfEvidence, "", "#### 상대 평가 근거", peerEvidence, ""].join("\n");
      normalized = `${text.slice(0, selfStart)}${replacement}${text.slice(reviewStart)}`;
    }
  }
  return putPlanSummaryFirst(normalized);
}

function putPlanSummaryFirst(text: string): string {
  const title = /^# (?!#)([^\n]+)$/mu.exec(text);
  const basicMarker = "\n## 기본 정보\n";
  const markerIndex = text.indexOf(basicMarker);
  if (!title || markerIndex < 0) return text;
  const basicIndex = markerIndex + 1;
  const contentStart = basicIndex + "## 기본 정보\n".length;
  const content = text.slice(contentStart);
  const nextHeading = /\n## [^\n]+/u.exec(content);
  const basicInfo = content.slice(0, nextHeading?.index ?? content.length).trim();
  if (!basicInfo) return text;
  const titleIndex = title.index!;
  const beforeTitle = text.slice(0, titleIndex).replace(/^## (?:완성|검토 중) 기획안 ·[^\n]*\n*/mu, "").trim();
  const body = `${text.slice(titleIndex, basicIndex)}${nextHeading ? content.slice(nextHeading.index) : ""}`.trim();
  const onePageSummary = `## 한눈에 보는 제안\n${basicInfo}`;
  return [title[0]!, onePageSummary, body, beforeTitle ? `## 심사·상호 검토 기록\n\n${beforeTitle}` : ""].filter(Boolean).join("\n\n");
}

function parseFinalScoreRows(section: string): Array<{ name: string; weight: number; score: number; evidence: string }> {
  const rows: Array<{ name: string; weight: number; score: number; evidence: string }> = [];
  for (const line of section.split("\n")) {
    const match = /^\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*(\d+)\/100\s*\|(.*)\|\s*$/u.exec(line);
    if (!match) continue;
    rows.push({ name: match[1]!.trim(), weight: Number(match[2]), score: Number(match[3]),
      evidence: readableScoreEvidence(match[4]!.trim()) });
  }
  return rows;
}

function splitReviewByRole(text: string): Array<{ role: "iseol" | "guinyoon"; text: string }> {
  const result: Array<{ role: "iseol" | "guinyoon"; text: string }> = [];
  for (const match of text.matchAll(/^## (이설|구인윤) 독립 리뷰 ·[^\n]*\n([\s\S]*?)(?=\n## |$)/gmu)) {
    result.push({ role: match[1] === "이설" ? "iseol" : "guinyoon", text: match[2]!.trim() });
  }
  const codex = /^## Codex 리뷰 ·[^\n]*\n([\s\S]*?)(?=\n## |$)/mu.exec(text);
  if (codex) result.unshift({ role: "guinyoon", text: `Codex 검토 결과\n${codex[1]!.trim()}` });
  return result.length ? result : [{ role: "guinyoon", text }];
}

async function publishOnce(channel: TextChannel, eventId: string, text: string): Promise<void> {
  const chunks = split(text, 1_800);
  const markerPrefix = `||workflow-event:${eventId}:`;
  const recent = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const published = new Set<number>();
  for (const message of recent?.values() ?? []) {
    const escapedId = eventId.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const match = new RegExp(`\\|\\|workflow-event:${escapedId}:(\\d+)/(\\d+)\\|\\|`, "u").exec(message.content);
    if (match && Number(match[2]) === chunks.length) published.add(Number(match[1]));
  }
  for (const [index, chunk] of chunks.entries()) {
    if (published.has(index + 1)) continue;
    const marker = `${markerPrefix}${index + 1}/${chunks.length}||`;
    await channel.send({
      content: `${marker}\n${chunk}`,
      allowedMentions: { parse: [] },
    });
  }
}

function split(text: string, limit: number): string[] {
  const value = text.trim();
  if (!value) return ["(빈 결과)"];
  const chunks: string[] = [];
  for (let offset = 0; offset < value.length; offset += limit) chunks.push(value.slice(offset, offset + limit));
  return chunks;
}
