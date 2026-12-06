import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { withFileLock, writeJsonAtomic } from "../storage/atomic-file.js";

/**
 * F-13 팀원 모집 (team recruitment) domain.
 *
 * A project lead posts a recruitment (roles, skills, deadline, optional backend project id). Members
 * apply with a role and a short optional note; only the lead decides. Accepting is idempotent and
 * never creates a second membership for the same person in the same project.
 *
 * Privacy (risk: privacy):
 * - Stored identity is the Discord user id only, because membership needs it. No profile, nickname,
 *   avatar, DM or message content is read or stored.
 * - An applicant's note is visible only to the lead (ephemeral review panel). It is erased as soon
 *   as the lead decides and with the recruitment purge.
 * - Applicants can withdraw (delete) their own application at any time and erase everything about
 *   themselves in a guild (`forgetUser`).
 * - Closed recruitments and their applications are purged after RETENTION_DAYS.
 * - Contact details (e-mail, phone numbers) are rejected in all free text.
 * - Discord ids never leave this module towards the backend; see team-recruit-backend.ts.
 *
 * Every state transition here is a pure function over RecruitState so it can be tested without
 * Discord or the file system. TeamRecruitStore applies them under the per-file lock.
 */

export const RETENTION_DAYS = 30;
export const MAX_DEADLINE_DAYS = 90;
export const MAX_ROLES = 10;
export const MAX_SKILLS = 15;
export const MAX_ITEM_LENGTH = 40;
export const MAX_NOTE_LENGTH = 300;
export const MAX_SLOTS = 20;
const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;

export type RecruitmentStatus = "open" | "closed";
export type CloseReason = "deadline" | "lead" | "full";
export type ApplicationStatus = "pending" | "accepted" | "declined";
export type BackendVerification = "verified" | "unverified" | "not_configured" | "none";
export type BackendLinkStatus = "no_backend_project" | "needs_actor_binding" | "needs_backend";

export type Recruitment = {
  id: string;
  guildId: string;
  localProjectId: string;
  channelId: string;
  messageId: string | null;
  leadUserId: string;
  roles: string[];
  skills: string[];
  slots: number | null;
  deadlineAt: string;
  backendProjectId: string | null;
  backendVerification: BackendVerification;
  status: RecruitmentStatus;
  closedAt: string | null;
  closedReason: CloseReason | null;
  createdAt: string;
};

export type Application = {
  id: string;
  recruitmentId: string;
  guildId: string;
  userId: string;
  role: string;
  /** Lead-only. Erased on decision and on purge. */
  note: string | null;
  status: ApplicationStatus;
  createdAt: string;
  decidedAt: string | null;
};

export type Membership = {
  guildId: string;
  localProjectId: string;
  backendProjectId: string | null;
  userId: string;
  recruitmentId: string;
  role: string;
  acceptedAt: string;
  /** Opaque actorRef only; a Discord id is never stored here or sent to the backend. */
  backendLink: { status: BackendLinkStatus; actorRef: string | null };
};

export type RecruitState = {
  schemaVersion: 1;
  recruitments: Recruitment[];
  applications: Application[];
  memberships: Membership[];
};

export const emptyRecruitState = (): RecruitState => ({ schemaVersion: 1, recruitments: [], applications: [], memberships: [] });

export class RecruitError extends Error {
  constructor(readonly code: RecruitErrorCode, message: string) {
    super(message);
    this.name = "RecruitError";
  }
}

export type RecruitErrorCode =
  | "invalid_input"
  | "personal_data"
  | "not_found"
  | "closed"
  | "not_lead"
  | "lead_cannot_apply"
  | "already_member"
  | "declined"
  | "already_decided"
  | "full";

const localId = /^[A-Za-z0-9_-]{1,80}$/u;
const email = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/u;
const phone = /(?:01[016789][-. ]?\d{3,4}[-. ]?\d{4}|\+82[-. ]?1[016789][-. ]?\d{3,4}[-. ]?\d{4}|\b0\d{1,2}[-. ]\d{3,4}[-. ]\d{4}\b)/u;
const recruitmentIdPattern = /^rc_[0-9a-f]{12}$/u;
const applicationIdPattern = /^ap_[0-9a-f]{12}$/u;

export const isRecruitmentId = (value: string) => recruitmentIdPattern.test(value);
export const isApplicationId = (value: string) => applicationIdPattern.test(value);

/** True when text carries an e-mail address or a phone number. */
export function containsContactData(text: string): boolean {
  return email.test(text) || phone.test(text);
}

function cleanText(value: string, field: string, max: number): string {
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "").trim();
  if (text.length > max) throw new RecruitError("invalid_input", `${field}은(는) ${max}자 이내로 적어 주세요.`);
  if (containsContactData(text)) {
    throw new RecruitError("personal_data", `${field}에 이메일·전화번호 같은 연락처를 넣지 마세요.`);
  }
  return text;
}

/** Splits "a, b\nc" into trimmed unique items. */
export function splitItems(raw: string, field: string, maxItems: number): string[] {
  const items: string[] = [];
  for (const part of raw.split(/[,\n]/u)) {
    const item = cleanText(part.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, ""), field, MAX_ITEM_LENGTH);
    if (item && !items.some((existing) => existing.toLowerCase() === item.toLowerCase())) items.push(item);
  }
  if (items.length > maxItems) throw new RecruitError("invalid_input", `${field}은(는) ${maxItems}개까지 적을 수 있어요.`);
  return items;
}

/**
 * Parses a KST deadline: "YYYY-MM-DD" (end of that day) or "YYYY-MM-DD HH:mm".
 * Must be in the future and at most MAX_DEADLINE_DAYS away.
 */
export function parseDeadline(raw: string, now: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/u.exec(raw.trim());
  if (!match) throw new RecruitError("invalid_input", "마감은 2026-12-20 또는 2026-12-20 18:00 형식으로 적어 주세요.");
  const [, y, mo, d, h, mi] = match;
  const year = Number(y), month = Number(mo), day = Number(d);
  const hour = h === undefined ? 23 : Number(h);
  const minute = mi === undefined ? 59 : Number(mi);
  const utc = Date.UTC(year, month - 1, day, hour, minute, h === undefined ? 59 : 0) - KST_OFFSET_MS;
  const check = new Date(utc + KST_OFFSET_MS);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day
      || hour > 23 || minute > 59) {
    throw new RecruitError("invalid_input", "존재하지 않는 날짜나 시각이에요.");
  }
  if (utc <= now) throw new RecruitError("invalid_input", "마감은 지금보다 뒤여야 해요.");
  if (utc - now > MAX_DEADLINE_DAYS * DAY_MS) {
    throw new RecruitError("invalid_input", `마감은 ${MAX_DEADLINE_DAYS}일 이내로 정해 주세요.`);
  }
  return new Date(utc).toISOString();
}

export function formatKst(iso: string): string {
  const date = new Date(Date.parse(iso) + KST_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} KST`;
}

export type IdSource = (prefix: "rc" | "ap") => string;
export const randomRecruitId: IdSource = (prefix) => `${prefix}_${randomBytes(6).toString("hex")}`;

export type CreateRecruitmentInput = {
  guildId: string;
  localProjectId: string;
  channelId: string;
  leadUserId: string;
  roles: string;
  skills?: string;
  deadline: string;
  slots?: string;
  backendProjectId?: string;
};

/** Validates modal input without touching state (so backend verification can run before the write). */
export function validateRecruitmentInput(input: CreateRecruitmentInput, now: number) {
  for (const [field, value] of [["guildId", input.guildId], ["channelId", input.channelId], ["leadUserId", input.leadUserId]] as const) {
    if (!localId.test(value)) throw new RecruitError("invalid_input", `${field} 형식이 올바르지 않아요.`);
  }
  if (!localId.test(input.localProjectId)) throw new RecruitError("invalid_input", "프로젝트 id 형식이 올바르지 않아요.");
  const roles = splitItems(input.roles, "모집 역할", MAX_ROLES);
  if (!roles.length) throw new RecruitError("invalid_input", "모집 역할을 한 개 이상 적어 주세요.");
  const skills = splitItems(input.skills ?? "", "필요 기술", MAX_SKILLS);
  const deadlineAt = parseDeadline(input.deadline, now);
  const rawSlots = input.slots?.trim() ?? "";
  let slots: number | null = null;
  if (rawSlots) {
    if (!/^\d{1,2}$/u.test(rawSlots) || Number(rawSlots) < 1 || Number(rawSlots) > MAX_SLOTS) {
      throw new RecruitError("invalid_input", `모집 인원은 1~${MAX_SLOTS} 사이 숫자로 적어 주세요.`);
    }
    slots = Number(rawSlots);
  }
  const backendRaw = input.backendProjectId?.trim() ?? "";
  if (backendRaw && !localId.test(backendRaw)) {
    throw new RecruitError("invalid_input", "백엔드 프로젝트 id는 영문·숫자·-·_ 80자 이내예요 (예: PRJ-1).");
  }
  return { roles, skills, deadlineAt, slots, backendProjectId: backendRaw || null };
}

type Result<T> = { state: RecruitState; result: T };

function findRecruitment(state: RecruitState, guildId: string, recruitmentId: string): Recruitment {
  const recruitment = state.recruitments.find((item) => item.id === recruitmentId && item.guildId === guildId);
  if (!recruitment) throw new RecruitError("not_found", "모집 글을 찾을 수 없어요. 이미 정리되었을 수 있어요.");
  return recruitment;
}

// Membership is per Discord project; a backend project id is an attribute of that project.
const projectKey = (item: { guildId: string; localProjectId: string }) => `${item.guildId}:${item.localProjectId}`;

function replaceRecruitment(state: RecruitState, next: Recruitment): RecruitState {
  return { ...state, recruitments: state.recruitments.map((item) => (item.id === next.id ? next : item)) };
}

function isExpired(recruitment: Recruitment, now: number) {
  return Date.parse(recruitment.deadlineAt) <= now;
}

function closeInState(state: RecruitState, recruitment: Recruitment, reason: CloseReason, now: number): RecruitState {
  if (recruitment.status === "closed") return state;
  return replaceRecruitment(state, { ...recruitment, status: "closed", closedAt: new Date(now).toISOString(), closedReason: reason });
}

export function createRecruitment(
  state: RecruitState,
  input: CreateRecruitmentInput,
  backendVerification: BackendVerification,
  now: number,
  nextId: IdSource = randomRecruitId,
): Result<Recruitment> {
  const valid = validateRecruitmentInput(input, now);
  const recruitment: Recruitment = {
    id: nextId("rc"),
    guildId: input.guildId,
    localProjectId: input.localProjectId,
    channelId: input.channelId,
    messageId: null,
    leadUserId: input.leadUserId,
    roles: valid.roles,
    skills: valid.skills,
    slots: valid.slots,
    deadlineAt: valid.deadlineAt,
    backendProjectId: valid.backendProjectId,
    backendVerification: valid.backendProjectId ? backendVerification : "none",
    status: "open",
    closedAt: null,
    closedReason: null,
    createdAt: new Date(now).toISOString(),
  };
  if (!isRecruitmentId(recruitment.id)) throw new Error("invalid generated recruitment id");
  return { state: { ...state, recruitments: [...state.recruitments, recruitment] }, result: recruitment };
}

export function setRecruitmentMessage(state: RecruitState, guildId: string, recruitmentId: string, messageId: string): Result<Recruitment> {
  const recruitment = findRecruitment(state, guildId, recruitmentId);
  const next = { ...recruitment, messageId };
  return { state: replaceRecruitment(state, next), result: next };
}

/** Removes a recruitment that could not be posted. Only the lead's own fresh record is affected. */
export function discardRecruitment(state: RecruitState, guildId: string, recruitmentId: string): Result<boolean> {
  const exists = state.recruitments.some((item) => item.id === recruitmentId && item.guildId === guildId);
  return {
    state: {
      ...state,
      recruitments: state.recruitments.filter((item) => item.id !== recruitmentId),
      applications: state.applications.filter((item) => item.recruitmentId !== recruitmentId),
    },
    result: exists,
  };
}

export type ApplyInput = { guildId: string; recruitmentId: string; userId: string; role: string; note?: string };
export type ApplyResult = { application: Application; updated: boolean };

export function applyToRecruitment(state: RecruitState, input: ApplyInput, now: number, nextId: IdSource = randomRecruitId): Result<ApplyResult> {
  if (!localId.test(input.userId)) throw new RecruitError("invalid_input", "사용자 id 형식이 올바르지 않아요.");
  const recruitment = findRecruitment(state, input.guildId, input.recruitmentId);
  if (recruitment.status === "closed" || isExpired(recruitment, now)) {
    throw new RecruitError("closed", "마감된 모집이에요.");
  }
  if (recruitment.leadUserId === input.userId) throw new RecruitError("lead_cannot_apply", "모집한 리드는 지원할 수 없어요.");
  const role = recruitment.roles.find((item) => item === input.role);
  if (!role) throw new RecruitError("invalid_input", "모집 중인 역할을 골라 주세요.");
  const key = projectKey(recruitment);
  if (state.memberships.some((item) => item.userId === input.userId && item.guildId === input.guildId && projectKey(item) === key)) {
    throw new RecruitError("already_member", "이미 이 프로젝트의 팀원이에요.");
  }
  const note = cleanText(input.note ?? "", "한 줄 소개", MAX_NOTE_LENGTH) || null;
  const existing = state.applications.find((item) => item.recruitmentId === recruitment.id && item.userId === input.userId);
  if (existing) {
    if (existing.status === "accepted") throw new RecruitError("already_member", "이미 합류가 확정됐어요.");
    if (existing.status === "declined") throw new RecruitError("declined", "이 모집에는 다시 지원할 수 없어요.");
    const application = { ...existing, role, note };
    return {
      state: { ...state, applications: state.applications.map((item) => (item.id === existing.id ? application : item)) },
      result: { application, updated: true },
    };
  }
  const application: Application = {
    id: nextId("ap"),
    recruitmentId: recruitment.id,
    guildId: input.guildId,
    userId: input.userId,
    role,
    note,
    status: "pending",
    createdAt: new Date(now).toISOString(),
    decidedAt: null,
  };
  if (!isApplicationId(application.id)) throw new Error("invalid generated application id");
  return { state: { ...state, applications: [...state.applications, application] }, result: { application, updated: false } };
}

/**
 * Deletes the caller's own application (any status) and the membership it produced.
 * Returns whether anything was removed.
 */
export function withdrawApplication(state: RecruitState, guildId: string, recruitmentId: string, userId: string): Result<{ removed: boolean; wasAccepted: boolean }> {
  const application = state.applications.find((item) => item.recruitmentId === recruitmentId && item.guildId === guildId && item.userId === userId);
  if (!application) return { state, result: { removed: false, wasAccepted: false } };
  return {
    state: {
      ...state,
      applications: state.applications.filter((item) => item.id !== application.id),
      memberships: state.memberships.filter((item) => !(item.recruitmentId === recruitmentId && item.userId === userId)),
    },
    result: { removed: true, wasAccepted: application.status === "accepted" },
  };
}

export type DecideInput = {
  guildId: string;
  recruitmentId: string;
  applicationId: string;
  actorUserId: string;
  decision: "accept" | "decline";
  /** Opaque backend actor for the applicant, resolved by the caller (never a Discord id). */
  actorRef?: string | null;
};
export type DecideResult = {
  outcome: "accepted" | "declined" | "already_accepted" | "already_declined";
  application: Application;
  membership: Membership | null;
  closedAsFull: boolean;
};

function requireLead(recruitment: Recruitment, actorUserId: string) {
  if (recruitment.leadUserId !== actorUserId) throw new RecruitError("not_lead", "모집한 리드만 할 수 있어요.");
}

export function backendLinkFor(backendProjectId: string | null, actorRef: string | null | undefined): Membership["backendLink"] {
  if (!backendProjectId) return { status: "no_backend_project", actorRef: null };
  if (!actorRef) return { status: "needs_actor_binding", actorRef: null };
  return { status: "needs_backend", actorRef };
}

export function decideApplication(state: RecruitState, input: DecideInput, now: number): Result<DecideResult> {
  const recruitment = findRecruitment(state, input.guildId, input.recruitmentId);
  requireLead(recruitment, input.actorUserId);
  const application = state.applications.find((item) => item.id === input.applicationId && item.recruitmentId === recruitment.id);
  if (!application) throw new RecruitError("not_found", "지원서를 찾을 수 없어요. 지원자가 취소했을 수 있어요.");
  const membershipOf = () => state.memberships.find((item) => item.recruitmentId === recruitment.id && item.userId === application.userId) ?? null;

  if (application.status === "accepted") {
    if (input.decision === "decline") throw new RecruitError("already_decided", "이미 합류가 확정된 지원자예요.");
    return { state, result: { outcome: "already_accepted", application, membership: membershipOf(), closedAsFull: false } };
  }
  if (application.status === "declined") {
    if (input.decision === "accept") throw new RecruitError("already_decided", "이미 거절한 지원자예요.");
    return { state, result: { outcome: "already_declined", application, membership: null, closedAsFull: false } };
  }

  const decidedAt = new Date(now).toISOString();
  if (input.decision === "decline") {
    const declined: Application = { ...application, status: "declined", note: null, decidedAt };
    return {
      state: { ...state, applications: state.applications.map((item) => (item.id === application.id ? declined : item)) },
      result: { outcome: "declined", application: declined, membership: null, closedAsFull: false },
    };
  }

  const accepted = state.applications.filter((item) => item.recruitmentId === recruitment.id && item.status === "accepted").length;
  if (recruitment.slots !== null && accepted >= recruitment.slots) throw new RecruitError("full", "모집 인원이 이미 찼어요.");
  const acceptedApplication: Application = { ...application, status: "accepted", note: null, decidedAt };
  let next: RecruitState = { ...state, applications: state.applications.map((item) => (item.id === application.id ? acceptedApplication : item)) };
  const key = projectKey(recruitment);
  const existingMember = next.memberships.find((item) => item.userId === application.userId && item.guildId === recruitment.guildId && projectKey(item) === key);
  let membership: Membership | null = existingMember ?? null;
  if (!existingMember) {
    membership = {
      guildId: recruitment.guildId,
      localProjectId: recruitment.localProjectId,
      backendProjectId: recruitment.backendProjectId,
      userId: application.userId,
      recruitmentId: recruitment.id,
      role: application.role,
      acceptedAt: decidedAt,
      backendLink: backendLinkFor(recruitment.backendProjectId, input.actorRef),
    };
    next = { ...next, memberships: [...next.memberships, membership] };
  }
  let closedAsFull = false;
  if (recruitment.slots !== null && accepted + 1 >= recruitment.slots && recruitment.status === "open") {
    next = closeInState(next, recruitment, "full", now);
    closedAsFull = true;
  }
  return { state: next, result: { outcome: "accepted", application: acceptedApplication, membership, closedAsFull } };
}

export function closeRecruitment(state: RecruitState, guildId: string, recruitmentId: string, actorUserId: string, now: number): Result<{ changed: boolean; recruitment: Recruitment }> {
  const recruitment = findRecruitment(state, guildId, recruitmentId);
  requireLead(recruitment, actorUserId);
  if (recruitment.status === "closed") return { state, result: { changed: false, recruitment } };
  const next = closeInState(state, recruitment, "lead", now);
  return { state: next, result: { changed: true, recruitment: findRecruitment(next, guildId, recruitmentId) } };
}

/**
 * Closes recruitments whose deadline passed and purges recruitments closed more than
 * RETENTION_DAYS ago together with all of their applications (notes included).
 * Memberships are project data and stay until the member leaves or is forgotten.
 */
export function sweepRecruitments(state: RecruitState, now: number, retentionDays = RETENTION_DAYS): Result<{ closed: Recruitment[]; purged: number }> {
  let next = state;
  const closed: Recruitment[] = [];
  for (const recruitment of state.recruitments) {
    if (recruitment.status === "open" && isExpired(recruitment, now)) {
      next = closeInState(next, recruitment, "deadline", now);
      closed.push(next.recruitments.find((item) => item.id === recruitment.id)!);
    }
  }
  const cutoff = now - retentionDays * DAY_MS;
  const purgeIds = new Set(next.recruitments
    .filter((item) => item.status === "closed" && item.closedAt !== null && Date.parse(item.closedAt) <= cutoff)
    .map((item) => item.id));
  if (purgeIds.size) {
    next = {
      ...next,
      recruitments: next.recruitments.filter((item) => !purgeIds.has(item.id)),
      applications: next.applications.filter((item) => !purgeIds.has(item.recruitmentId)),
    };
  }
  return { state: next, result: { closed, purged: purgeIds.size } };
}

/**
 * Erases everything stored about one person in one guild: their applications, memberships, and
 * recruitments they lead (with the applications to those recruitments).
 */
export function forgetUser(state: RecruitState, guildId: string, userId: string): Result<{ applications: number; memberships: number; recruitments: number }> {
  const led = new Set(state.recruitments.filter((item) => item.guildId === guildId && item.leadUserId === userId).map((item) => item.id));
  const applications = state.applications.filter((item) => led.has(item.recruitmentId) || (item.guildId === guildId && item.userId === userId));
  const memberships = state.memberships.filter((item) => item.guildId === guildId && item.userId === userId);
  return {
    state: {
      ...state,
      recruitments: state.recruitments.filter((item) => !led.has(item.id)),
      applications: state.applications.filter((item) => !applications.includes(item)),
      memberships: state.memberships.filter((item) => !memberships.includes(item)),
    },
    result: { applications: applications.length, memberships: memberships.length, recruitments: led.size },
  };
}

/** Guild reset: removes every recruitment record of a guild. */
export function purgeGuild(state: RecruitState, guildId: string): Result<number> {
  const count = state.recruitments.filter((item) => item.guildId === guildId).length
    + state.applications.filter((item) => item.guildId === guildId).length
    + state.memberships.filter((item) => item.guildId === guildId).length;
  return {
    state: {
      ...state,
      recruitments: state.recruitments.filter((item) => item.guildId !== guildId),
      applications: state.applications.filter((item) => item.guildId !== guildId),
      memberships: state.memberships.filter((item) => item.guildId !== guildId),
    },
    result: count,
  };
}

/** Public counts only: no applicant ids, roles of applicants or notes. */
export function publicSummary(state: RecruitState, recruitment: Recruitment) {
  const applications = state.applications.filter((item) => item.recruitmentId === recruitment.id);
  return {
    applicants: applications.filter((item) => item.status !== "declined").length,
    accepted: applications.filter((item) => item.status === "accepted").length,
  };
}

/** Lead-only view. Throws not_lead for anyone else. */
export function leadView(state: RecruitState, guildId: string, recruitmentId: string, actorUserId: string) {
  const recruitment = findRecruitment(state, guildId, recruitmentId);
  requireLead(recruitment, actorUserId);
  const applications = state.applications.filter((item) => item.recruitmentId === recruitment.id);
  return {
    recruitment,
    pending: applications.filter((item) => item.status === "pending"),
    accepted: applications.filter((item) => item.status === "accepted"),
    declined: applications.filter((item) => item.status === "declined").length,
  };
}

/** The caller's own applications in a guild; other people's data is never included. */
export function ownApplications(state: RecruitState, guildId: string, userId: string) {
  return state.applications
    .filter((item) => item.guildId === guildId && item.userId === userId)
    .map((application) => ({ application, recruitment: state.recruitments.find((item) => item.id === application.recruitmentId) ?? null }));
}

export function validateRecruitState(value: unknown): RecruitState {
  const state = value as RecruitState;
  if (!state || typeof state !== "object" || state.schemaVersion !== 1
      || !Array.isArray(state.recruitments) || !Array.isArray(state.applications) || !Array.isArray(state.memberships)) {
    throw new Error("team-recruit 저장 파일 형식이 올바르지 않습니다.");
  }
  return state;
}

const DEFAULT_FILE = resolve(process.cwd(), "data", "team-recruit.json");

/**
 * File-backed store (data/team-recruit.json, mode 0600). A missing file is an empty state; a
 * corrupt file fails closed instead of being silently replaced.
 */
export class TeamRecruitStore {
  constructor(readonly path: string = DEFAULT_FILE) {}

  async read(): Promise<RecruitState> {
    try {
      return validateRecruitState(JSON.parse(await readFile(this.path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyRecruitState();
      throw error;
    }
  }

  async update<T>(transition: (state: RecruitState) => { state: RecruitState; result: T }): Promise<T> {
    return withFileLock(this.path, async () => {
      const current = await this.read();
      const { state, result } = transition(current);
      if (state !== current) await writeJsonAtomic(this.path, state, { mode: 0o600 });
      return result;
    });
  }
}
