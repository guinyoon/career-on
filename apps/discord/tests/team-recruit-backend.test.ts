import assert from "node:assert/strict";
import test from "node:test";
import { backendLinkLabel, membershipLinkRequest, resolveActorRef, verifyBackendProject } from "../src/services/team-recruit-backend.js";

// F-13 backend link. Fake fetch only; synthetic ids; the token is a placeholder, not a real secret.
const env = {
  TEAM_RECRUIT_API_URL: "http://127.0.0.1:5186",
  TEAM_RECRUIT_API_TOKEN: "T".repeat(40),
  TEAM_RECRUIT_ACTOR_BINDINGS: JSON.stringify([
    { guildId: "guild-a", userId: "member-1", actorRef: "opaque:actor-1" },
    { guildId: "guild-a", userId: "member-2", actorRef: "opaque:actor-2" },
  ]),
};

test("verify uses the existing team:read tasks route and sends no Discord identity", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ schemaVersion: 1, projectId: "PRJ-1", tasks: [], nextCursor: null }));
  };
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl }), "verified");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, "http://127.0.0.1:5186/v1/projects/PRJ-1/tasks?limit=1");
  assert.equal(calls[0]!.init?.redirect, "error");
  assert.equal(calls[0]!.init?.method, "GET");
  assert.equal(calls[0]!.init?.body, undefined);
  assert.ok(!JSON.stringify(calls).includes("member-1"));
});

test("verify maps 404, other statuses, wrong identity and errors without throwing", async () => {
  const respond = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: respond(404) }), "not_found");
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: respond(403) }), "unverified");
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: respond(503) }), "unverified");
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: respond(200, { schemaVersion: 1, projectId: "PRJ-2" }) }), "unverified");
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: async () => { throw new Error("down"); } }), "unverified");
  const stalled: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });
  assert.equal(await verifyBackendProject("PRJ-1", { env, fetchImpl: stalled, timeoutMs: 20 }), "unverified");
});

test("verify is off without configuration and refuses non-loopback URLs or bad ids", async () => {
  const fetchImpl: typeof fetch = async () => { throw new Error("must not fetch"); };
  assert.equal(await verifyBackendProject("PRJ-1", { env: {}, fetchImpl }), "not_configured");
  assert.equal(await verifyBackendProject("PRJ-1", { env: { ...env, TEAM_RECRUIT_API_URL: "https://example.invalid" }, fetchImpl }), "not_configured");
  assert.equal(await verifyBackendProject("PRJ-1", { env: { ...env, TEAM_RECRUIT_API_TOKEN: "short" }, fetchImpl }), "not_configured");
  assert.equal(await verifyBackendProject("../x", { env, fetchImpl }), "not_found");
});

test("actorRef comes only from the operator mapping and fails closed on defects", () => {
  assert.equal(resolveActorRef("guild-a", "member-1", env), "opaque:actor-1");
  assert.equal(resolveActorRef("guild-a", "member-9", env), null);
  assert.equal(resolveActorRef("guild-b", "member-1", env), null);
  const bad = (entries: unknown) => resolveActorRef("guild-a", "member-1", { TEAM_RECRUIT_ACTOR_BINDINGS: JSON.stringify(entries) });
  assert.equal(bad([{ guildId: "guild-a", userId: "member-1", actorRef: "discord-member-1" }]), null, "actorRef containing the Discord id");
  assert.equal(bad([{ guildId: "guild-a", userId: "member-1", actorRef: "a" }, { guildId: "guild-a", userId: "member-1", actorRef: "b" }]), null);
  assert.equal(bad([{ guildId: "guild-a", userId: "member-1", actorRef: "same" }, { guildId: "guild-a", userId: "member-2", actorRef: "same" }]), null);
  assert.equal(bad([{ guildId: "guild-a", userId: "member-1", actorRef: "x@example.invalid" }]), null);
  assert.equal(bad([{ guildId: "guild-a", userId: "member-1", actorRef: "opaque:a", extra: 1 }]), null);
  assert.equal(resolveActorRef("guild-a", "member-1", { TEAM_RECRUIT_ACTOR_BINDINGS: "nope" }), null);
  assert.equal(resolveActorRef("guild-a", "member-1", {}), null);
});

test("membership link request carries only project, opaque actor and role; it is never sent", () => {
  const request = membershipLinkRequest({ backendProjectId: "PRJ-1", role: "디자이너", backendLink: { status: "needs_backend", actorRef: "opaque:actor-1" } });
  assert.deepEqual(request, {
    method: "PUT",
    path: "/v1/projects/PRJ-1/members/opaque%3Aactor-1",
    body: { schemaVersion: 1, role: "디자이너", source: "discord_recruit" },
    sent: false,
  });
  assert.equal(membershipLinkRequest({ backendProjectId: null, role: "x", backendLink: { status: "no_backend_project", actorRef: null } }), null);
  assert.equal(membershipLinkRequest({ backendProjectId: "PRJ-1", role: "x", backendLink: { status: "needs_actor_binding", actorRef: null } }), null);
  assert.match(backendLinkLabel("needs_backend"), /Needs backend/);
});
