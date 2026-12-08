import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { resolve } from "node:path";
import { DualBotDebate, SQLiteDebateStore, type DebateKind, type DebateRole } from "./dual-bot-debate.js";

const accountIds: Record<DebateRole, string> = {
  iseol: "local-demo-iseol-account",
  guinyoon: "local-demo-guinyoon-account",
};
const kinds: Record<string, DebateKind> = { 제안: "proposal", 반박: "challenge", 수정: "revision", 검토: "review" };

const databasePath = resolve(process.argv[2] && !process.argv[2].startsWith("--")
  ? process.argv[2]
  : "data/dual-bot-debate-demo.sqlite");
const resumeIdIndex = process.argv.indexOf("--session");
const resumeId = resumeIdIndex >= 0 ? process.argv[resumeIdIndex + 1] : undefined;
const store = new SQLiteDebateStore(databasePath);
const service = new DualBotDebate(store);
const prompt = createInterface({ input: stdin, output: stdout });
const input = prompt[Symbol.asyncIterator]();
async function ask(label: string): Promise<string> {
  stdout.write(label);
  const next = await input.next();
  if (next.done) throw new Error("입력이 종료되었습니다. 저장된 세션은 --session 옵션으로 다시 열 수 있습니다.");
  return next.value;
}

try {
  let session = resumeId ? store.get(resumeId) : undefined;
  if (resumeId && !session) throw new Error(`세션을 찾을 수 없습니다: ${resumeId}`);
  if (!session) {
    const title = (await ask("토론 주제: ")).trim();
    if (!title) throw new Error("토론 주제를 입력해야 합니다.");
    session = service.start({
      subject: title, taskId: `demo-${Date.now()}`, ownerId: "local-demo-owner", botUserIds: accountIds,
      guildId: "local-demo-guild", channelId: "local-demo-channel",
      sourceMessageId: "local-demo-owner-request", sourceRevision: "local-demo-brief-v1", maxRounds: 4,
    });
    console.log(`\n로컬 토론을 시작했습니다 · ${session.id}`);
    console.log(`주제: ${title}\n저장소: ${databasePath}`);
  } else {
    console.log(`저장된 토론을 이어갑니다 · ${session.id} · ${session.subject} · 상태 ${session.status}`);
  }
  console.log("실제 AI·Discord 계정·네트워크는 사용하지 않습니다. :종료 입력 시 저장하고 끝납니다.\n");

  while (session.status !== "cancelled") {
    if (session.status === "owner_decision") {
      console.log("\n공동 보고서");
      console.log(`- ${session.report?.conclusion}`);
      for (const risk of session.report?.unresolvedRisks ?? []) console.log(`- 미해결 반박: ${risk}`);
      for (const item of session.report?.resolvedChallenges ?? []) console.log(`- 답변한 반박: ${item}`);
      const choice = (await ask("오너 결정 [승인/수정/거절/종료]: ")).trim();
      if (choice === "종료") break;
      const decision = choice === "승인" ? "accept" : choice === "수정" ? "revise" : choice === "거절" ? "reject" : undefined;
      if (!decision) { console.log("승인, 수정, 거절 중 선택하세요."); continue; }
      session = service.decide(session.id, "local-demo-owner", decision);
      console.log(decision === "revise" ? "수정 토론을 다시 엽니다." : "오너 결정을 기록하고 토론을 닫았습니다.");
      continue;
    }

    const actor = session.nextActor;
    const roleLabel = actor === "iseol" ? "이설" : "구인윤";
    const selectedKind = (await ask(`${roleLabel} 발언 유형 [${Object.keys(kinds).join("/")}/:종료]: `)).trim();
    if (selectedKind === ":종료") break;
    const kind = kinds[selectedKind];
    if (!kind) { console.log("제안, 반박, 수정, 검토 중 선택하세요."); continue; }
    const body = (await ask(`${roleLabel} 발언: `)).trim();
    if (!body) { console.log("발언 내용을 입력하세요."); continue; }
    const result = service.append(session.id, {
      eventId: session.pendingEventId, taskId: session.taskId, guildId: session.guildId,
      channelId: session.channelId, sourceRevision: session.sourceRevision,
      messageId: `local-demo-message-${session.turns.length + 1}`,
      replyToMessageId: session.sourceMessageId, actor, actorUserId: accountIds[actor],
      kind, body, evidence: [],
    });
    if (!result.accepted) { console.log(`발언을 반영하지 못했습니다: ${result.reason}`); continue; }
    session = result.session;
    console.log(`${roleLabel}: ${body}`);
  }
  console.log(`\n세션 저장 완료 · ${session.id} · ${databasePath}`);
} finally {
  prompt.close();
  store.close();
}
