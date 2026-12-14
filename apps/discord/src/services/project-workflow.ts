import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { planningFindingSchema } from "./project-workflow-findings.js";

export const projectWorkflowStageSchema = z.enum([
  "research", "debate", "plan_approval", "development_approval", "development",
  "security_review", "code_review", "troubleshooting", "done",
]);
export type ProjectWorkflowStage = z.infer<typeof projectWorkflowStageSchema>;
export type ProjectWorkflowStatus = "running" | "awaiting_owner" | "paused" | "failed" | "cancelled" | "done";

const sourceSchema = z.object({
  kind: z.enum(["contest", "brief"]),
  ref: z.string().trim().min(1).max(2048),
  filename: z.string().trim().min(1).max(255).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
}).strict();

export const projectWorkflowPlanningQualitySchema = z.preprocess((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const legacy = input as Record<string, unknown>;
  if ("minimumScore" in legacy) return input;
  const candidates = Array.isArray(legacy.candidates) ? legacy.candidates.map((candidate) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return candidate;
    const item = candidate as Record<string, unknown>;
    return { ...item, initialSelfScore: item.initialSelfScore ?? item.selfScore, initialPeerScore: item.initialPeerScore ?? item.peerScore };
  }) : legacy.candidates;
  const { targetScore: _legacyTarget, ...quality } = legacy;
  return { ...quality, minimumScore: 50, candidates };
}, z.object({
  minimumScore: z.literal(50),
  revisionRounds: z.number().int().min(0),
  rubricKind: z.enum(["official", "internal"]),
  rubricVerified: z.boolean(),
  consensus: z.object({
    planVersion: z.string().min(1).max(120),
    planDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    blockingIssues: z.array(z.string().max(1_500)).max(20),
    approvals: z.array(z.object({
      role: z.enum(["iseol", "guinyoon"]),
      decision: z.enum(["approve", "revise"]),
      blockers: z.array(z.string().max(1_500)).max(20),
      rationale: z.string().min(1).max(2_000),
    }).strict()).length(2),
  }).strict(),
  passed: z.boolean(),
  candidates: z.array(z.object({
    role: z.enum(["iseol", "guinyoon"]), initialSelfScore: z.number().int().min(0).max(100),
    initialPeerScore: z.number().int().min(0).max(100), selfScore: z.number().int().min(0).max(100),
    peerScore: z.number().int().min(0).max(100), blockingIssues: z.number().int().min(0).max(20),
  }).strict()).length(2),
}).strict().superRefine((quality, ctx) => {
  if (new Set(quality.candidates.map((item) => item.role)).size !== 2) {
    ctx.addIssue({ code: "custom", path: ["candidates"], message: "planning_quality_requires_both_roles" });
  }
  const consensusPass = quality.consensus.approvals.every((item) => item.decision === "approve" && item.blockers.length === 0)
    && quality.consensus.blockingIssues.length === 0
    && quality.candidates.every((item) => item.blockingIssues === 0);
  if (quality.passed !== (consensusPass && quality.rubricVerified)) ctx.addIssue({ code: "custom", path: ["passed"], message: "planning_quality_pass_mismatch" });
}));
export type ProjectWorkflowPlanningQuality = z.infer<typeof projectWorkflowPlanningQualitySchema>;

export function hasCurrentPlanningConsensus(workflow: ProjectWorkflow): boolean {
  const parsed = projectWorkflowPlanningQualitySchema.safeParse(workflow.planningQuality);
  if (!parsed.success || !parsed.data.passed || parsed.data.consensus.planVersion !== workflow.planVersion || !workflow.planDigest) return false;
  const artifact = workflow.artifacts?.find((item) => item.digest === workflow.planDigest);
  return Boolean(artifact?.text.includes(`- SHA-256: ${parsed.data.consensus.planDigest}`));
}

const planningCriterionSchema = z.object({ name: z.string().min(1).max(180), weight: z.number().int().min(1).max(200),
  description: z.string().max(1_000), score: z.number().int().min(0).max(100), evidence: z.string().min(1).max(4_000) }).strict();
const planningRubricSchema = z.object({ kind: z.enum(["official", "internal"]), verified: z.boolean(),
  sourceUrls: z.array(z.string().url().max(2_048)).max(12), criteria: z.array(planningCriterionSchema.omit({ score: true, evidence: true })).min(2).max(12) }).strict();
const planningCandidateSchema = z.preprocess((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const candidate = input as Record<string, unknown>;
  return {
    ...candidate,
    // Legacy persisted sessions used feedback as a required revision list.
    requiredRevisions: candidate.requiredRevisions ?? candidate.feedback ?? [],
    optionalNotes: candidate.optionalNotes ?? [],
    findings: candidate.findings ?? [],
    revisionFingerprints: candidate.revisionFingerprints ?? [],
    stagnantRevisionRounds: candidate.stagnantRevisionRounds ?? 0,
  };
}, z.object({ role: z.enum(["iseol", "guinyoon"]), markdown: z.string().min(200).max(18_000),
  criteria: z.array(planningCriterionSchema).min(2).max(12), selfScore: z.number().int().min(0).max(100), peerScore: z.number().int().min(0).max(100),
  initialSelfScore: z.number().int().min(0).max(100).optional(), initialPeerScore: z.number().int().min(0).max(100).optional(),
  initialPeerCriteria: z.array(planningCriterionSchema).min(2).max(12).optional(),
  finalSelfCriteria: z.array(planningCriterionSchema).min(2).max(12).optional(), finalPeerCriteria: z.array(planningCriterionSchema).min(2).max(12).optional(),
  feedback: z.array(z.string().max(1_500)).max(24), requiredRevisions: z.array(z.string().max(1_500)).max(12),
  optionalNotes: z.array(z.string().max(1_500)).max(12), blockingIssues: z.array(z.string().max(1_500)).max(20),
  repeatedBlockingIssues: z.array(z.string().max(1_500)).max(20).default([]), repeatedFeedback: z.array(z.string().max(1_500)).max(12).default([]),
  findings: z.array(planningFindingSchema).max(24).default([]),
  revisionFingerprints: z.array(z.string().regex(/^[a-f0-9]{64}$/u)).max(8).default([]),
  stagnantRevisionRounds: z.number().int().min(0).max(10).default(0) }).strict());
export const projectWorkflowPlanningSessionSchema = z.object({ phase: z.enum(["review", "revise", "final_evaluation"]), rubric: planningRubricSchema,
  candidates: z.array(planningCandidateSchema).length(2), revisionRounds: z.number().int().min(0).max(10_000), reviewRound: z.number().int().min(0).max(10_000),
  history: z.array(z.string().max(700)).max(40) }).strict().superRefine((session, ctx) => {
    if (new Set(session.candidates.map((candidate) => candidate.role)).size !== 2) {
      ctx.addIssue({ code: "custom", path: ["candidates"], message: "planning_session_requires_both_roles" });
    }
  });
export type ProjectWorkflowPlanningSession = z.infer<typeof projectWorkflowPlanningSessionSchema>;

export function digestProjectWorkflowPlanningSession(session: ProjectWorkflowPlanningSession): string {
  return sha256(canonicalJson(projectWorkflowPlanningSessionSchema.parse(session)));
}

/** Keep contest workflow runs idempotent per card snapshot while preserving older invalid approvals as audit history. */
export function contestPlanningRunKey(baseKey: string, prior: ProjectWorkflow | null, sourceSha256?: string): string {
  if (sourceSha256 !== undefined) {
    if (!/^[a-f0-9]{64}$/u.test(sourceSha256)) throw new Error("contest_source_digest_invalid");
    if (prior?.status === "awaiting_owner" && prior.stage === "plan_approval" && !hasCurrentPlanningConsensus(prior)) {
      return `${baseKey}:quality-v1:source-${sourceSha256.slice(0, 16)}`;
    }
    if (prior?.source.sha256 === sourceSha256) return prior.idempotencyKey;
    if (prior && prior.source.sha256 !== sourceSha256) return `${baseKey}:source-${sourceSha256.slice(0, 16)}`;
    if (!prior) return `${baseKey}:source-${sourceSha256.slice(0, 16)}`;
  }
  if (prior?.status === "awaiting_owner" && prior.stage === "plan_approval" && !hasCurrentPlanningConsensus(prior)) {
    return `${baseKey}:quality-v1`;
  }
  return baseKey;
}

export interface ProjectWorkflow {
  id: string;
  idempotencyKey: string;
  ownerId: string;
  guildId: string;
  title: string;
  source: z.infer<typeof sourceSchema>;
  status: ProjectWorkflowStatus;
  stage: ProjectWorkflowStage;
  version: number;
  autoMode: boolean;
  attempts: number;
  troubleshootingRounds?: number;
  categoryId?: string;
  controlMessageId?: string;
  channels?: Record<string, string>;
  planVersion?: string;
  planDigest?: string;
  planningRun: number;
  planningQuality?: ProjectWorkflowPlanningQuality;
  planningSession?: ProjectWorkflowPlanningSession;
  approvedPlanVersion?: string;
  approvedPlanDigest?: string;
  approvedPlanAt?: number;
  developmentJobId?: string;
  lastErrorCode?: string;
  retryAt?: number;
  stopRequested: boolean;
  lease?: { workerId: string; claimToken: string; expiresAt: number };
  transitions: Array<{ eventId: string; from: ProjectWorkflowStage; to: ProjectWorkflowStage; outputRef: string; digest: string }>;
  artifacts?: Array<{ stage: ProjectWorkflowStage; ref: string; digest: string; text: string; createdAt: number }>;
  createdAt: number;
  updatedAt: number;
}

export interface CreateProjectWorkflowInput {
  id: string;
  idempotencyKey: string;
  ownerId: string;
  guildId: string;
  title: string;
  source: unknown;
  now?: number;
}

export interface ProjectWorkflowStepResult {
  nextStage: ProjectWorkflowStage;
  eventId: string;
  outputRef: string;
  outputDigest?: string;
  outputText?: string;
  planVersion?: string;
  planningQuality?: ProjectWorkflowPlanningQuality;
  planningSession?: ProjectWorkflowPlanningSession | null;
  now?: number;
}

export interface ClaimedProjectWorkflow {
  workflow: ProjectWorkflow;
  claimToken: string;
}

const runnableStages = new Set<ProjectWorkflowStage>([
  "research", "debate", "development", "security_review", "code_review", "troubleshooting",
]);
const allowedTransitions: Record<ProjectWorkflowStage, ReadonlySet<ProjectWorkflowStage>> = {
  research: new Set(["debate"]),
  debate: new Set(["debate", "plan_approval"]),
  plan_approval: new Set(),
  development_approval: new Set(),
  development: new Set(["security_review"]),
  security_review: new Set(["code_review"]),
  code_review: new Set(["done", "troubleshooting"]),
  troubleshooting: new Set(["security_review"]),
  done: new Set(),
};
const MAX_STEP_ATTEMPTS = 3;
const MAX_TRANSITIONS = 100;

/** Durable workflow state for resumable, explicitly owner-controlled project automation. */
export class SQLiteProjectWorkflowStore {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    const absolutePath = resolve(path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    this.db = new DatabaseSync(absolutePath);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS project_workflows (
        workflow_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_project_workflows_ready
        ON project_workflows(updated_at, workflow_id);
    `);
  }

  create(input: CreateProjectWorkflowInput): ProjectWorkflow {
    const parsed = z.object({
      id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/u),
      idempotencyKey: z.string().trim().min(1).max(240),
      ownerId: z.string().trim().min(1).max(120),
      guildId: z.string().trim().min(1).max(120),
      title: z.string().trim().min(2).max(160),
      source: sourceSchema,
      now: z.number().int().nonnegative().default(Date.now()),
    }).strict().parse(input);
    return this.exclusive(() => {
      const existing = this.db.prepare("SELECT payload FROM project_workflows WHERE idempotency_key = ?")
        .get(parsed.idempotencyKey) as { payload: string } | undefined;
      if (existing) {
        const prior = JSON.parse(existing.payload) as ProjectWorkflow;
        const sameRequest = prior.ownerId === parsed.ownerId && prior.guildId === parsed.guildId
          && prior.title === parsed.title && isDeepEqual(prior.source, parsed.source);
        if (!sameRequest) throw new Error("workflow_idempotency_conflict");
        return prior;
      }
      const workflow: ProjectWorkflow = {
        id: parsed.id,
        idempotencyKey: parsed.idempotencyKey,
        ownerId: parsed.ownerId,
        guildId: parsed.guildId,
        title: parsed.title,
        source: parsed.source,
        status: "running",
        stage: "research",
        version: 1,
        autoMode: true,
        planningRun: 1,
        attempts: 0,
        stopRequested: false,
        transitions: [],
        createdAt: parsed.now,
        updatedAt: parsed.now,
      };
      this.save(workflow);
      return structuredClone(workflow);
    });
  }

  get(id: string): ProjectWorkflow | null {
    const row = this.db.prepare("SELECT payload FROM project_workflows WHERE workflow_id = ?").get(id) as { payload: string } | undefined;
    return row ? hydrateWorkflow(JSON.parse(row.payload)) : null;
  }

  list(): ProjectWorkflow[] {
    const rows = this.db.prepare("SELECT payload FROM project_workflows ORDER BY updated_at DESC LIMIT 500").all() as Array<{ payload: string }>;
    return rows.map((row) => hydrateWorkflow(JSON.parse(row.payload)));
  }

  getByIdempotencyKey(key: string): ProjectWorkflow | null {
    const row = this.db.prepare("SELECT payload FROM project_workflows WHERE idempotency_key = ?").get(key) as { payload: string } | undefined;
    return row ? hydrateWorkflow(JSON.parse(row.payload)) : null;
  }

  setDiscordProject(id: string, ownerId: string, expectedVersion: number, categoryId: string, channels: Record<string, string>, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.categoryId && workflow.categoryId !== categoryId) throw new Error("workflow_project_binding_conflict");
      const next = { ...workflow, categoryId, channels: validateChannelMap(channels), version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  resetDiscordProject(id: string, ownerId: string, expectedVersion: number, categoryId: string, channels: Record<string, string>, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (!workflow.categoryId || !["paused", "failed"].includes(workflow.status)
        || !["research", "debate", "development", "security_review", "code_review", "troubleshooting"].includes(workflow.stage)) {
        throw new Error("workflow_reset_rebind_not_allowed");
      }
      const next = { ...workflow, categoryId, channels: validateChannelMap(channels), controlMessageId: undefined,
        version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  setControlMessage(id: string, ownerId: string, expectedVersion: number, messageId: string, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      const next = { ...workflow, controlMessageId: z.string().trim().min(1).max(120).parse(messageId), version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  attachBrief(id: string, ownerId: string, expectedVersion: number, input: { filename: string; text: string; sha256: string }, now = Date.now()): ProjectWorkflow {
    const workflow = this.get(id);
    if (workflow?.source.kind !== "brief") throw new Error("workflow_source_not_brief");
    return this.attachSourceContext(id, ownerId, expectedVersion, input, now);
  }

  attachResearchEvidence(id: string, ownerId: string, expectedVersion: number, input: { ref: string; text: string; sha256: string }, now = Date.now()): ProjectWorkflow {
    const parsed = z.object({ ref: z.string().trim().min(1).max(500), text: z.string().trim().min(1).max(30_000),
      sha256: z.string().regex(/^[a-f0-9]{64}$/u) }).strict().parse(input);
    if (sha256(parsed.text) !== parsed.sha256) throw new Error("research_evidence_digest_mismatch");
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.status !== "running" || !["research", "debate"].includes(workflow.stage)) throw new Error("research_evidence_stage_closed");
      const existing = workflow.artifacts?.find((artifact) => artifact.ref === parsed.ref);
      if (existing) {
        if (existing.digest !== parsed.sha256) throw new Error("research_evidence_ref_conflict");
        return workflow;
      }
      const next = { ...workflow, artifacts: [...(workflow.artifacts ?? []), {
        stage: "research" as const, ref: parsed.ref, digest: parsed.sha256, text: parsed.text, createdAt: now,
      }].slice(-MAX_TRANSITIONS), lease: undefined, version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  attachSourceContext(id: string, ownerId: string, expectedVersion: number, input: { filename: string; text: string; sha256: string }, now = Date.now()): ProjectWorkflow {
    const parsed = z.object({ filename: z.string().trim().min(1).max(255), text: z.string().trim().min(1).max(300_000), sha256: z.string().regex(/^[a-f0-9]{64}$/u) }).strict().parse(input);
    if (sha256(parsed.text) !== parsed.sha256) throw new Error("brief_digest_mismatch");
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.source.sha256 && workflow.source.sha256 !== parsed.sha256) throw new Error("brief_source_digest_conflict");
      const ref = `upload:${parsed.filename}`;
      const existing = workflow.artifacts?.find((artifact) => artifact.ref === ref);
      if (existing && existing.digest !== parsed.sha256) throw new Error("brief_source_digest_conflict");
      if (existing && workflow.source.sha256 === parsed.sha256 && workflow.source.filename === parsed.filename) return workflow;
      const artifacts = existing ? workflow.artifacts! : [...(workflow.artifacts ?? []), {
        stage: "research" as const, ref, digest: parsed.sha256, text: parsed.text, createdAt: now,
      }].slice(-MAX_TRANSITIONS);
      const next = { ...workflow, source: { ...workflow.source, filename: parsed.filename, sha256: parsed.sha256 }, artifacts,
        version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  claimNext(workerId: string, now: number, leaseMs: number): ClaimedProjectWorkflow | null {
    const parsedWorker = z.string().trim().min(1).max(120).parse(workerId);
    const duration = z.number().int().min(1_000).max(15 * 60_000).parse(leaseMs);
    return this.exclusive(() => {
      const rows = this.db.prepare("SELECT payload FROM project_workflows ORDER BY updated_at, workflow_id LIMIT 500").all() as Array<{ payload: string }>;
      const candidates = rows.map((row) => hydrateWorkflow(JSON.parse(row.payload)))
        .filter((item) => item.status === "running" && item.autoMode && !item.stopRequested && runnableStages.has(item.stage)
          && Boolean(item.categoryId && item.channels?.overview && item.controlMessageId)
          && (item.retryAt === undefined || item.retryAt <= now)
          && (!item.lease || item.lease.expiresAt <= now));
      const workflow = candidates[0];
      if (!workflow) return null;
      if (workflow.attempts >= MAX_STEP_ATTEMPTS) {
        this.save({ ...workflow, status: "paused", autoMode: false, lastErrorCode: workflow.lastErrorCode ?? "step_retry_budget_exhausted", lease: undefined, version: workflow.version + 1, updatedAt: now });
        return null;
      }
      const claimToken = randomUUID();
      const claimed = { ...workflow, lease: { workerId: parsedWorker, claimToken, expiresAt: now + duration } };
      this.save(claimed);
      return { workflow: structuredClone(claimed), claimToken };
    });
  }

  renewClaim(id: string, claimToken: string, expectedVersion: number, now: number, leaseMs: number): boolean {
    const duration = z.number().int().min(1_000).max(15 * 60_000).parse(leaseMs);
    return this.exclusive(() => {
      const workflow = this.get(id);
      if (!workflow || workflow.status !== "running" || !workflow.autoMode || workflow.stopRequested
        || workflow.version !== expectedVersion || workflow.lease?.claimToken !== claimToken) return false;
      this.save({ ...workflow, lease: { ...workflow.lease, expiresAt: now + duration } });
      return true;
    });
  }

  completeStep(id: string, claimToken: string, expectedVersion: number, result: ProjectWorkflowStepResult): boolean {
    const parsed = z.object({
      nextStage: projectWorkflowStageSchema,
      eventId: z.string().trim().min(1).max(160),
      outputRef: z.string().trim().min(1).max(500),
      outputDigest: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
      outputText: z.string().min(1).max(100_000).optional(),
      planVersion: z.string().trim().min(1).max(120).optional(),
      planningQuality: projectWorkflowPlanningQualitySchema.optional(),
      planningSession: projectWorkflowPlanningSessionSchema.nullable().optional(),
      now: z.number().int().nonnegative().default(Date.now()),
    }).strict().parse(result);
    if (parsed.planningSession && parsed.outputDigest !== digestProjectWorkflowPlanningSession(parsed.planningSession)) {
      throw new Error("workflow_planning_session_digest_mismatch");
    }
      if (parsed.nextStage === "plan_approval" && parsed.planningQuality
        && (parsed.planningQuality.consensus.planVersion !== parsed.planVersion
          || !parsed.outputText?.includes(`- SHA-256: ${parsed.planningQuality.consensus.planDigest}`))) {
        throw new Error("workflow_planning_consensus_binding_mismatch");
      }
    return this.exclusive(() => {
      const workflow = this.get(id);
      if (!workflow) throw new Error("workflow_not_found");
      const digest = parsed.outputDigest ?? (parsed.outputText ? sha256(parsed.outputText) : sha256(parsed.outputRef));
      if (parsed.outputText && sha256(parsed.outputText) !== digest) throw new Error("workflow_artifact_digest_mismatch");
      const replay = workflow.transitions.find((event) => event.eventId === parsed.eventId);
      if (replay) {
        if (replay.to !== parsed.nextStage || replay.outputRef !== parsed.outputRef || replay.digest !== digest
          || (parsed.outputText && !workflow.artifacts?.some((item) => item.ref === parsed.outputRef && item.digest === digest))) {
          throw new Error("workflow_event_id_conflict");
        }
        return true;
      }
      if (workflow.status !== "running" || !workflow.autoMode || workflow.stopRequested) return false;
      if (workflow.version !== expectedVersion || workflow.lease?.claimToken !== claimToken) return false;
      if (!allowedTransitions[workflow.stage].has(parsed.nextStage)) throw new Error("workflow_transition_not_allowed");
      if (parsed.nextStage === "plan_approval" && !parsed.planningQuality) throw new Error("planning_quality_missing");
      const transition = { eventId: parsed.eventId, from: workflow.stage, to: parsed.nextStage, outputRef: parsed.outputRef, digest };
      const awaitingOwner = parsed.nextStage === "plan_approval";
      const complete = parsed.nextStage === "done";
      const next: ProjectWorkflow = {
        ...workflow,
        stage: parsed.nextStage,
        status: awaitingOwner ? "awaiting_owner" : complete ? "done" : "running",
        autoMode: awaitingOwner || complete ? false : workflow.autoMode,
        ...(parsed.nextStage === "plan_approval" ? { planVersion: parsed.planVersion ?? `plan-${workflow.version + 1}`, planDigest: digest } : {}),
        ...(parsed.nextStage === "plan_approval" ? { planningQuality: parsed.planningQuality } : {}),
        ...(parsed.nextStage === "plan_approval" ? { planningSession: undefined } : parsed.planningSession !== undefined
          ? { planningSession: parsed.planningSession ?? undefined } : {}),
        attempts: 0,
        troubleshootingRounds: parsed.nextStage === "troubleshooting" ? (workflow.troubleshootingRounds ?? 0) + 1 : workflow.troubleshootingRounds ?? 0,
        lastErrorCode: undefined,
        retryAt: undefined,
        lease: undefined,
        version: workflow.version + 1,
        transitions: [...workflow.transitions, transition].slice(-MAX_TRANSITIONS),
        ...(parsed.outputText ? { artifacts: [...(workflow.artifacts ?? []), {
          stage: workflow.stage, ref: parsed.outputRef, digest, text: parsed.outputText, createdAt: parsed.now,
        }].slice(-MAX_TRANSITIONS) } : {}),
        updatedAt: parsed.now,
      };
      this.save(next);
      return true;
    });
  }

  failStep(id: string, claimToken: string, expectedVersion: number, errorCode: string, retryable: boolean, now = Date.now()): "retry" | "paused" | "stale" {
    const safeCode = z.string().regex(/^[a-z0-9_:-]{1,80}$/u).parse(errorCode);
    return this.exclusive(() => {
      const workflow = this.get(id);
      if (!workflow) throw new Error("workflow_not_found");
      if (workflow.status !== "running" || workflow.version !== expectedVersion || workflow.lease?.claimToken !== claimToken) return "stale";
      const attempts = workflow.attempts + 1;
      const canRetry = retryable && attempts < MAX_STEP_ATTEMPTS && workflow.autoMode && !workflow.stopRequested;
      const retryAt = canRetry ? now + Math.min(30_000, 1_000 * (2 ** (attempts - 1))) : undefined;
      this.save({
        ...workflow,
        status: canRetry ? "running" : "paused",
        autoMode: canRetry,
        attempts,
        lastErrorCode: safeCode,
        retryAt,
        lease: undefined,
        version: workflow.version + 1,
        updatedAt: now,
      });
      return canRetry ? "retry" : "paused";
    });
  }

  stop(ownerId: string, id: string, expectedVersion: number, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (["done", "cancelled"].includes(workflow.status)) throw new Error("workflow_terminal");
      const next = { ...workflow, status: "paused" as const, autoMode: false, stopRequested: true, lease: undefined, version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  resume(ownerId: string, id: string, expectedVersion: number, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.status !== "paused" && workflow.status !== "failed") throw new Error("workflow_not_resumable");
      if (!runnableStages.has(workflow.stage)) throw new Error("workflow_owner_gate_required");
      const next = { ...workflow, status: "running" as const, autoMode: true, stopRequested: false, attempts: 0,
        ...(workflow.stage === "troubleshooting" ? { troubleshootingRounds: 0 } : {}),
        lastErrorCode: undefined, retryAt: undefined, lease: undefined, version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  restartResearch(ownerId: string, id: string, expectedVersion: number, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if ((workflow.status !== "paused" && workflow.status !== "failed") || workflow.stage !== "debate"
        || workflow.source.kind !== "contest" || !workflow.artifacts?.some((artifact) => artifact.stage === "research")) {
        throw new Error("workflow_research_restart_not_allowed");
      }
      const next: ProjectWorkflow = { ...workflow, stage: "research", status: "running", autoMode: true,
        stopRequested: false, attempts: 0, planningRun: workflow.planningRun + 1,
        planningQuality: undefined, planningSession: undefined, planVersion: undefined, planDigest: undefined,
        approvedPlanVersion: undefined, approvedPlanDigest: undefined, approvedPlanAt: undefined,
        lastErrorCode: undefined, retryAt: undefined, lease: undefined,
        version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  approvePlan(ownerId: string, id: string, expectedVersion: number, planVersion: string, planDigest: string, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      if (!/^[a-f0-9]{64}$/u.test(planDigest)) throw new Error("invalid_plan_digest");
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.status !== "awaiting_owner" || workflow.stage !== "plan_approval") throw new Error("plan_not_awaiting_approval");
      if (workflow.planVersion !== planVersion || workflow.planDigest !== planDigest) throw new Error("plan_digest_mismatch");
      if (!hasCurrentPlanningConsensus(workflow)) throw new Error("planning_consensus_not_reached");
      const next = { ...workflow, stage: "development_approval" as const, status: "awaiting_owner" as const,
        approvedPlanVersion: planVersion, approvedPlanDigest: planDigest, approvedPlanAt: now,
        autoMode: false, version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  startMorePlanning(ownerId: string, id: string, expectedVersion: number, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.status !== "awaiting_owner" || workflow.stage !== "plan_approval") throw new Error("workflow_more_plans_not_available");
      const next: ProjectWorkflow = { ...workflow, stage: "debate", status: "running", autoMode: true,
        stopRequested: false, planningRun: (workflow.planningRun ?? 1) + 1, planningQuality: undefined, planningSession: undefined,
        planVersion: undefined, planDigest: undefined, approvedPlanVersion: undefined, approvedPlanDigest: undefined,
        approvedPlanAt: undefined, attempts: 0, retryAt: undefined, lease: undefined,
        version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  startDevelopment(ownerId: string, id: string, expectedVersion: number, approvedPlanDigest: string, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.stage !== "development_approval" || workflow.status !== "awaiting_owner") throw new Error("development_not_awaiting_approval");
      if (!workflow.approvedPlanDigest || workflow.approvedPlanDigest !== approvedPlanDigest) throw new Error("approved_plan_digest_mismatch");
      const next = { ...workflow, stage: "development" as const, status: "running" as const,
        autoMode: true, stopRequested: false, attempts: 0, version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  recordDevelopmentJob(ownerId: string, id: string, expectedVersion: number, jobId: string, now = Date.now()): ProjectWorkflow {
    return this.exclusive(() => {
      const workflow = this.requireCurrent(id, ownerId, expectedVersion);
      if (workflow.stage !== "development" || !workflow.approvedPlanDigest) throw new Error("development_not_authorized");
      if (workflow.developmentJobId && workflow.developmentJobId !== jobId) throw new Error("development_job_conflict");
      const next = { ...workflow, developmentJobId: z.string().trim().min(1).max(160).parse(jobId), version: workflow.version + 1, updatedAt: now };
      this.save(next);
      return structuredClone(next);
    });
  }

  close(): void { this.db.close(); }

  private requireCurrent(id: string, ownerId: string, expectedVersion: number): ProjectWorkflow {
    const workflow = this.get(id);
    if (!workflow) throw new Error("workflow_not_found");
    if (workflow.ownerId !== ownerId) throw new Error("owner_only");
    if (workflow.version !== expectedVersion) throw new Error("stale_workflow_version");
    return workflow;
  }

  private save(workflow: ProjectWorkflow): void {
    const clean = { ...workflow };
    if (!clean.lease) delete clean.lease;
    this.db.prepare(`INSERT INTO project_workflows (workflow_id, idempotency_key, payload, updated_at)
      VALUES (?, ?, ?, ?) ON CONFLICT(workflow_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`)
      .run(clean.id, clean.idempotencyKey, JSON.stringify(clean), clean.updatedAt);
  }

  private exclusive<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const result = operation(); this.db.exec("COMMIT"); return result; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}

export function workflowActionDigest(input: { workflowId: string; version: number; action: string; payload: unknown }): string {
  const parsed = z.object({ workflowId: z.string().min(1).max(120), version: z.number().int().positive(), action: z.string().min(1).max(80), payload: z.unknown() }).strict().parse(input);
  return `sha256:${sha256(JSON.stringify(parsed))}`;
}

function validateChannelMap(value: Record<string, string>): Record<string, string> {
  const parsed = z.record(z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/u), z.string().trim().min(1).max(120)).parse(value);
  if (Object.keys(parsed).length < 1 || Object.keys(parsed).length > 24) throw new Error("invalid_project_workflow_channels");
  return { ...parsed };
}

function sha256(value: string): string { return createHash("sha256").update(value).digest("hex"); }
function hydrateWorkflow(value: unknown): ProjectWorkflow {
  const workflow = value as ProjectWorkflow;
  if (workflow.planningSession) {
    workflow.planningSession = projectWorkflowPlanningSessionSchema.parse(workflow.planningSession);
  }
  return workflow;
}
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
function isDeepEqual(left: unknown, right: unknown): boolean { return JSON.stringify(left) === JSON.stringify(right); }
