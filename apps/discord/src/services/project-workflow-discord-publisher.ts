import { createHash } from "node:crypto";
import { ChannelType, type Client, type TextChannel } from "discord.js";
import { projectWorkflowCard } from "./project-workflow-discord-controls.js";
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
    const targetKey = artifact ? outputChannelByStage[artifact.stage] : undefined;
    if (targetKey) {
      const channel = await guild.channels.fetch(workflow.channels[targetKey]!).catch(() => null);
      if (channel?.type === ChannelType.GuildText) {
        if (roleTasks) enqueueRoleContributions(roleTasks, workflow, workflow.channels[targetKey]!, transition!.eventId, artifact!.stage, artifact!.text);
        else await publishOnce(channel, transition!.eventId, artifact!.text);
      }
    }
    if (transition?.to === "plan_approval" && artifact?.stage === "debate") {
      const specificationId = workflow.channels.specification;
      const channel = specificationId ? await guild.channels.fetch(specificationId).catch(() => null) : null;
      const finalPlans = extractFinalPlans(artifact.text);
      if (channel?.type === ChannelType.GuildText && finalPlans.length) {
        if (roleTasks) {
          for (const plan of finalPlans) enqueueRoleContributions(roleTasks, workflow, specificationId!, `${transition.eventId}:plan:${plan.role}`, "plan_approval", plan.text);
        } else await publishOnce(channel, `${transition.eventId}:plan`, finalPlans.map((plan) => plan.text).join("\n\n---\n\n"));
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
  const result: Array<{ role: "iseol" | "guinyoon"; text: string }> = [];
  for (const section of text.split(/\n\n---\n\n/u)) {
    const match = /^## (?:완성|검토 중) 기획안 · (이설|구인윤) ·[^\n]*\n\n([\s\S]*)$/u.exec(section.trim());
    if (match) result.push({ role: match[1] === "이설" ? "iseol" : "guinyoon", text: section.trim() });
  }
  return result;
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
