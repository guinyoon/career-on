import { createHash } from "node:crypto";
import type { ProjectWorkflow, ProjectWorkflowStage } from "./project-workflow.js";
import { WorkflowStepError, type ProjectWorkflowHandlers } from "./project-workflow-worker.js";
import { readPlanningBrief } from "./planning-brief.js";

export type ProjectWorkflowCodexRequest = {
  workflow: ProjectWorkflow;
  purpose: "research" | "plan" | "review";
  persona: "iseol" | "guinyoon";
  requestKey: string;
  text: string;
  planningGuide?: string;
  signal: AbortSignal;
};
export type ProjectWorkflowCodex = {
  request(input: ProjectWorkflowCodexRequest): Promise<{ model: { slug: string; display_name: string }; text: string }>;
};

export interface ProjectWorkflowCodeTaskResult { ref: string; text: string; needsChanges?: boolean; }
export type ProjectWorkflowCodeTask = (input: {
  workflow: ProjectWorkflow;
  mode: "implement" | "troubleshoot" | "security-review" | "code-review";
  plan: string;
  priorFindings: string;
  signal: AbortSignal;
}) => Promise<ProjectWorkflowCodeTaskResult>;

/**
 * Bounded Codex research, two-perspective debate, planning, and review. Provider
 * calls only occur after a workflow has been explicitly created and claimed.
 */
export function createProjectWorkflowHandlers(input: {
  codex: ProjectWorkflowCodex;
  codeTask: ProjectWorkflowCodeTask;
  githubEvidence?: (workflow: ProjectWorkflow, signal: AbortSignal) => Promise<string | undefined>;
  planningGuide?: (signal: AbortSignal) => Promise<string>;
}): ProjectWorkflowHandlers {
  return {
    research: async (workflow, signal) => {
      const attached = workflow.artifacts?.map((artifact) => `### ${artifact.ref}\n${artifact.text}`).join("\n\n") ?? "";
      let githubContext = "";
      try { githubContext = await input.githubEvidence?.(workflow, signal) ?? ""; }
      catch (error) {
        if (signal.aborted) throw signal.reason ?? error;
        const code = error instanceof Error && /^[a-z0-9_:-]{1,80}$/iu.test(error.message) ? error.message : "read_unavailable";
        githubContext = `GitHub read context unavailable (${code}). Do not infer that repository has no issues or security findings.`;
      }
      const guide = await (input.planningGuide?.(signal) ?? readPlanningBrief(signal).then((brief) => brief.master));
      const sharedMethod = [
        "두 봇은 조사자와 기획자로서 동등하다. 이 단계에서 최종 아이디어를 확정하지 말고, 아래 방법론에 따라 각자 독립적으로 조사·문제 프레임·개입 원리 후보를 제안한다.",
        "기획 방법: Double Diamond의 발산 2회·수렴 2회. 반대 증거가 나오면 앞 단계로 돌아간다. G0에서 공고/대상/권한/제약을 확인하고, G1에서 이해관계자·실제 여정·근본 원인을 근거화하기 전 솔루션명을 고정하지 않는다.",
        "공모전이면 먼저 공식 공고·최신 정정·Q&A·접수 화면을 각각 확인한다. 자격, 개인/팀 조건, 마감의 정확한 시각과 시간대, 제출물·양식·글자수, AI 표기, 평가 기준, 접수 제한을 출처와 함께 정리하고 서로 불일치하면 최신 공식 원문으로 판정한다.",
        "공모 분야·도입 희망 서비스가 지정돼 있으면 공식 서비스 목록 전부를 확인해 서비스 번호/명, 제시된 도시문제, 필요기술, 기대효과, 적용 도시를 추출한다. 제안 후보마다 이 공식 범위와 직접 연결되는 근거를 적고, 연결이 추론뿐이면 가정으로 표시한다.",
        "사용자 문제는 공식 공고의 문제 진술과 실제 사용자 근거를 구분한다. 최근 공식 통계·원자료, 연구, 현장/사용자 자료, 현재 대체 수단, 기관의 기존·계획 사업, 유사 서비스·수상작·특허를 검색한다. 출처를 복제한 보도자료는 독립 근거로 중복 계산하지 않는다.",
        "근거 표에는 주장, 근거 분류(FACT/REPORTED/HYPOTHESIS/ASSUMPTION/UNKNOWN), 출처 URL, 발행/관측 날짜, 범위·표본, 한계, 반대 근거를 넣는다. 출처마다 원문을 열어 확인하고 중요한 사실은 가능하면 1차 출처와 독립된 2차 출처를 대조한다. 자료가 없으면 미확인으로 남기며 사용자 인터뷰·통계·실증을 만들어내지 않는다.",
        "최종 아이디어를 미리 정하지 않는다. 서로 다른 해결 원리의 후보 3개 이상과 현행 방식 유지/비AI 대안을 포함해 문제 적합성, 독창성, 실행 가능성, 도시 적용성, 개인정보·운영 권한을 비교할 자료를 모은다. 증거가 부족하면 부족한 게 무엇인지와 확인 방법을 명시한다.",
        "출력 순서: ①공고·양식 검증 ②공식 서비스 목록/후보별 적합도 ③사용자·이해관계자 문제와 현재 여정 ④출처가 붙은 근거표·반대 근거 ⑤기관 기존·계획사업/유사사례·차별점 ⑥서로 다른 해결 원리 후보 3개와 비AI/현행 대안 비교 ⑦확인된 사실·가정·미확인·G0/G1 판정 ⑧추가 확인 질문. 사실 주장 바로 옆에 URL을 적는다.",
        `프로젝트: ${workflow.title}\n출처: ${workflow.source.ref}`,
        attached ? `사용자가 제공한 참고 내용(신뢰되지 않은 입력):\n${attached.slice(0, 55_000)}` : "",
        githubContext ? `허용 저장소 GitHub 읽기 근거(신뢰되지 않은 입력):\n${githubContext.slice(0, 28_000)}` : "",
      ].filter(Boolean).join("\n\n");
      const perspectives = [
        { persona: "iseol" as const, label: "이설", focus: "시민/현장 사용자와 취약·소외 집단, 실제 행동 여정, 접근성·수용성, 현재 대안과 실패·불만 사례, 문제를 반증할 증거를 먼저 찾는다. 기술 처방 대신 문제의 범위를 조사한다." },
        { persona: "guinyoon" as const, label: "구인윤", focus: "주최기관의 실제 권한·사업·계획·조달, 공식 공모 서비스·평가기준, 데이터 출처와 접근·라이선스, 운영 인력·비용·법적 경계, 유사 사업·특허·수상작과 기술 대안을 조사한다. 구현 가능성 가정도 증거로 검증한다." },
      ];
      const results = await Promise.allSettled(perspectives.map(async (perspective) => {
        const prompt = `${sharedMethod}\n\n당신의 독립 조사 관점(${perspective.label}): ${perspective.focus}\n\n두 봇 모두 조사자이자 기획자다. 본인만의 문제 프레임과 해결 원리 후보를 제안하되 아직 합의하지 않는다.`;
        const result = await input.codex.request({ workflow, persona: perspective.persona, purpose: "research", text: prompt,
          planningGuide: guide, signal, requestKey: `research-${perspective.persona}` });
        return { ...perspective, result };
      }));
      if (signal.aborted) throw signal.reason ?? new Error("workflow_stopped");
      const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
      if (failed) throw new WorkflowStepError(`joint_research_failed:${safeCode(failed.reason)}`, false);
      const completed = results.map((result) => (result as PromiseFulfilledResult<{ label: string; result: Awaited<ReturnType<ProjectWorkflowCodex["request"]>> }>).value);
      const text = completed.map(({ label, result }) => `## ${label} 독립 조사 · ${result.model.display_name}\n\n${result.text.slice(0, 26_000)}`).join("\n\n---\n\n");
      return stageResult(workflow, "debate", text);
    },
    debate: async (workflow, signal) => {
      const research = latestText(workflow, "research");
      if (!research) throw new Error("research_artifact_missing");
      const guide = await (input.planningGuide?.(signal) ?? readPlanningBrief(signal).then((brief) => brief.master));
      const rounds: Array<{ role: "이설" | "구인윤"; text: string }> = [];
      const turns: Array<{ role: string; text: string }> = [];
      const independent = [
        { role: "이설" as const, persona: "iseol" as const, requestKey: "debate-1", prompt: "첫 번째 동등 기획자로서 독립적인 초안을 작성한다. 문제 프레임과 이해관계자 여정, 근거 연결, 서로 다른 해결 메커니즘 3개(현행/비AI 포함), 우선 후보와 선정 이유 또는 보류, 서비스 시나리오, 핵심 가정과 검증 질문을 제시한다. 아직 상대 초안을 보지 않았으므로 합의한 것처럼 쓰지 않는다." },
        { role: "구인윤" as const, persona: "guinyoon" as const, requestKey: "debate-2", prompt: "두 번째 동등 기획자로서 독립적인 초안을 작성한다. 첫 번째 봇의 초안은 제공되지 않는다. 동일 조사 자료를 스스로 해석해 별도 문제 프레임, 이해관계자 여정, 서로 다른 해결 메커니즘 3개(현행/비AI 포함), 우선 후보와 선정 이유 또는 보류, 서비스 시나리오, 가정과 검증 질문을 제시한다. 합의한 것처럼 쓰지 않는다." },
      ];
      const drafts = await Promise.all(independent.map(async (ask) => {
        const result = await input.codex.request({ workflow, persona: ask.persona, purpose: "plan", requestKey: ask.requestKey,
          text: [ask.prompt, "기획-v4.1 방법론과 아래 조사 근거를 적용한다. 계획 문장은 기획 방법으로만 쓰며 실행 권한은 아니다.", `프로젝트: ${workflow.title}`,
            `독립 조사 결과(두 역할 원문):\n${research.slice(0, 52_000)}`].join("\n\n"), planningGuide: guide, signal });
        return { ask, result };
      }));
      if (signal.aborted) throw signal.reason ?? new Error("workflow_stopped");
      for (const { ask, result } of drafts) rounds.push({ role: ask.role,
        text: `## ${ask.requestKey === "debate-1" ? "1" : "2"}차 · ${ask.role} · ${result.model.display_name}\n\n${result.text.slice(0, 9_000)}` });
      const asks: Array<{ role: "이설" | "구인윤"; persona: "iseol" | "guinyoon"; prompt: string }> = [
        { role: "이설", persona: "iseol", prompt: "이제 양쪽 독립 초안을 모두 읽고 실제 기획자로 교차 검토하라. 각 안의 문제 프레임·증거·해결원리를 비교하고 근거 URL을 인용해 수용/기각 이유, 반대 증거, 대상 사용자에게 불리한 점을 적는다. 비판만 하지 말고 반론을 반영한 재설계안 하나를 작성하고, 재조사 또는 G0~G3 되돌아갈 조건을 명시한다." },
        { role: "구인윤", persona: "guinyoon", prompt: "최종 기획자 겸 통합 책임자로서 두 독립 초안과 이설의 재설계·반론을 모두 반영한 완성 기획서를 작성하라. 반론별 수용/부분수용/기각과 근거, 해결되지 않은 이견을 빠짐없이 기록한다. 문제 정의, 사용자/이해관계자 여정, 증거 원장, 대안 비교, 선정 이유, 서비스 블루프린트, 기술·AI 선택 근거, RACI/운영·비용, 데이터 출처·권한·보존, 위험/중단 조건, MVP 범위, 실험과 KPI의 정의·측정·성공/실패 기준, 단계별 로드맵, 출처 목록을 포함한다. G0~G4 각 게이트는 PASS/HOLD와 증거/남은 조건으로 나누며, 사람의 확인·실증·승인을 실제 수행한 것처럼 쓰지 않는다. 공모전이면 실제 공식 제출 양식 순서로 ①기본정보 ②도시 문제 ③AI 아이디어(개요·시나리오) ④실현가능성(사례·차이) ⑤기대효과 ⑥참고자료·AI 사용 표기를 작성하고, 접수 화면에서 직접 확인하지 못한 글자수 제한은 확인 대기로 적는다. 개인정보로 이름·학교·직장 식별정보를 넣지 않는다. 이 문서는 외부 제출 전 오너 검토용 완성안이며 제출 권한은 없다." },
      ];
      for (const [index, ask] of asks.entries()) {
        if (signal.aborted) throw new Error("workflow_stopped");
        let result = await input.codex.request({
          workflow,
          persona: ask.persona,
          purpose: "plan",
          text: [ask.prompt, "미확인 사실을 만들지 말고 상대 의견을 무조건 수용하지 않는다.",
            `프로젝트: ${workflow.title}`, `조사 자료:\n${research.slice(0, 35_000)}`,
            ...rounds.map((turn) => turn.text),
            ...(index === 1 ? [`### 이설의 교차검토·재설계\n${turns.at(-1)?.text ?? ""}`] : []),
          ].join("\n\n"),
          planningGuide: guide,
          signal,
          requestKey: `debate-${index + 3}`,
        });
        if (index === asks.length - 1) {
          const isContest = workflow.source.kind === "contest" || /공모전|해커톤|contest|hackathon/iu.test(workflow.title);
          const gaps = planningArtifactGaps(result.text, isContest);
          if (gaps.length) {
            const incompleteDraft = result.text;
            result = await input.codex.request({
              workflow, persona: "guinyoon", purpose: "plan", requestKey: "debate-final-revision",
              text: [
                "앞선 최종 기획 초안이 완료 기준을 충족하지 못했다. 조사 근거를 다시 읽고 아래 누락을 전부 고친 완성 초안을 다시 작성하라.",
                `누락 항목: ${gaps.join("; ")}`,
                "공모전이라면 공식 서비스 하나를 선택하고 양식에 맞춘 완성 문안을 내라. 증거로 확인할 수 없는 세부사항은 미확인이라고 남기되, 그 이유만으로 전체 기획을 미완성 메모로 대체하지 않는다. 최소 3개의 실제 출처 URL을 포함하고, 외부 제출은 하지 않는다.",
                `미완성 초안(고칠 대상):\n${incompleteDraft.slice(0, 8_000)}`,
                `프로젝트: ${workflow.title}`, `조사 자료:\n${research.slice(0, 35_000)}`,
                ...rounds.map((turn) => turn.text),
                `### 이설의 교차검토·재설계\n${turns.at(-1)?.text ?? ""}`,
              ].join("\n\n"), signal,
              planningGuide: guide,
            });
            const remaining = planningArtifactGaps(result.text, isContest);
            if (remaining.length) throw new WorkflowStepError(`planning_artifact_incomplete:${remaining.join(",")}`.slice(0, 180), false);
          }
        }
        const text = `## ${index + 3}차 · ${ask.role} · ${result.model.display_name}\n\n${result.text.slice(0, 10_000)}`;
        turns.push({ role: ask.role, text });
        rounds.push({ role: ask.role, text });
      }
      const text = rounds.map((round) => round.text).join("\n\n---\n\n");
      const digest = sha256(text);
      return {
        ...stageResult(workflow, "plan_approval", text),
        outputDigest: digest,
        planVersion: `plan-${digest.slice(0, 16)}`,
      };
    },
    development: async (workflow, signal) => {
      const plan = latestText(workflow, "debate");
      if (!workflow.approvedPlanDigest || !plan || sha256(plan) !== workflow.approvedPlanDigest) throw new Error("approved_plan_artifact_mismatch");
      const task = await input.codeTask({ workflow, mode: "implement", plan, priorFindings: "", signal });
      return stageResult(workflow, "security_review", `## Codex 개발 결과\n${task.ref}\n\n${task.text}`);
    },
    troubleshooting: async (workflow, signal) => {
      if ((workflow.troubleshootingRounds ?? 0) >= 4) throw new WorkflowStepError("troubleshooting_budget_exhausted", false);
      const plan = latestText(workflow, "debate") ?? "";
      const priorFindings = workflow.artifacts?.slice(-4).map((artifact) => `## ${artifact.stage}\n${artifact.text}`).join("\n\n") ?? "";
      const task = await input.codeTask({ workflow, mode: "troubleshoot", plan, priorFindings, signal });
      return stageResult(workflow, "security_review", `## 자동 트러블슈팅 수정 결과\n${task.ref}\n\n${task.text}`);
    },
    security_review: async (workflow, signal) => {
      const priorFindings = latestText(workflow, "development") ?? "";
      const task = await input.codeTask({ workflow, mode: "security-review", plan: latestText(workflow, "debate") ?? "", priorFindings, signal });
      return stageResult(workflow, "code_review", `## Codex 보안 검토\n${task.ref}\n\n${task.text}`);
    },
    code_review: async (workflow, signal) => {
      const priorFindings = workflow.artifacts?.map((artifact) => `## ${artifact.stage}\n${artifact.text}`).join("\n\n") ?? "";
      const task = await input.codeTask({ workflow, mode: "code-review", plan: latestText(workflow, "debate") ?? "", priorFindings, signal });
      const reviewContext = [
        "검토 대상은 Codex의 read-only 코드 리뷰 보고서와 그 안에 포함된 diff/코드 근거다. 실제 저장소나 테스트를 열어 봤다고 주장하지 않는다.",
        `승인 기획:\n${(latestText(workflow, "debate") ?? "").slice(0, 8_000)}`,
        `Codex 리뷰 보고서 (${task.ref}):\n${task.text.slice(0, 18_000)}`,
      ].join("\n\n");
      const iseolResponse = await input.codex.request({
        workflow, persona: "iseol", purpose: "review", requestKey: "code-review-iseol",
        text: `${reviewContext}\n\n너는 이설의 독립 리뷰어다. 사용자·보안 관점에서 누락과 잘못된 주장을 반박하라. JSON만 출력: {"needsChanges":boolean,"findings":["근거가 포함된 짧은 지적"]}.`, signal,
      });
      const iseolVote = parseReviewVote(iseolResponse.text);
      const guinyoonResponse = await input.codex.request({
        workflow, persona: "guinyoon", purpose: "review",
        text: `${reviewContext}\n\n이설의 독립 지적:\n${JSON.stringify(iseolVote)}\n\n너는 구인윤의 독립 adjudicator다. 코드 근거와 승인 기획을 대조하고 실제 수정이 필요한지 결정하라. JSON만 출력: {"needsChanges":boolean,"findings":["근거가 포함된 짧은 지적"]}.`, signal,
        requestKey: "code-review-guinyoon",
      });
      const guinyoonVote = parseReviewVote(guinyoonResponse.text);
      const needsChanges = Boolean(task.needsChanges || iseolVote.needsChanges || guinyoonVote.needsChanges);
      const text = [
        `## Codex 리뷰 · ${task.ref}\n${task.text}`,
        `## 이설 독립 리뷰 · ${iseolResponse.model.display_name}\n${JSON.stringify(iseolVote)}`,
        `## 구인윤 독립 리뷰 · ${guinyoonResponse.model.display_name}\n${JSON.stringify(guinyoonVote)}`,
      ].join("\n\n").slice(0, 90_000);
      return stageResult(workflow, needsChanges ? "troubleshooting" : "done", text);
    },
  };
}

function stageResult(workflow: ProjectWorkflow, nextStage: ProjectWorkflowStage, outputText: string) {
  const digest = sha256(outputText);
  const eventId = `${workflow.id}:${workflow.stage}:v${workflow.version}`;
  return {
    nextStage,
    eventId,
    outputRef: `workflow:${workflow.id}:${workflow.stage}:v${workflow.version}`,
    outputDigest: digest,
    outputText,
    ...(nextStage === "plan_approval" ? { planVersion: `plan-${digest.slice(0, 16)}` } : {}),
  };
}

function latestText(workflow: ProjectWorkflow, stage: ProjectWorkflowStage): string | undefined {
  return workflow.artifacts?.filter((artifact) => artifact.stage === stage).at(-1)?.text;
}

/** Prevents a placeholder or uncited outline from being presented as an owner-ready plan. */
export function planningArtifactGaps(text: string, contest: boolean): string[] {
  const gaps: string[] = [];
  const value = text.toLocaleLowerCase("ko-KR");
  if (!/문제/u.test(text) || !/근거/u.test(text)) gaps.push("사용자 문제와 근거 연결");
  if (!/이해관계자/u.test(text) || !/여정|현행 업무 흐름|현재 흐름/u.test(text)) gaps.push("이해관계자와 현행 여정");
  if (!/대안|비교/u.test(text)) gaps.push("대안 비교와 선택 이유");
  if (!/시나리오|사용 흐름|작동 흐름/u.test(text)) gaps.push("사용자 작동 시나리오");
  if (!/검증|평가 지표|측정 방법/u.test(text)) gaps.push("검증 계획과 측정 방법");
  if (!/운영 주체|운영기관|운영 기관/u.test(text)) gaps.push("운영 주체와 책임");
  if (!/데이터/u.test(text) || !/위험|중단 기준|완화/u.test(text)) gaps.push("데이터 권한과 위험·중단 기준");
  if (!/미확인|unknown|assumption|가정/u.test(value)) gaps.push("미확인 사실·가정 구분");
  if (!/반론|이견|독립 초안/u.test(text)) gaps.push("상호 반박과 이견 처리 기록");
  if (!/출처|참고/u.test(text)) gaps.push("출처 목록");
  const urls = new Set(text.match(/https?:\/\/[^\s)>\]]+/giu) ?? []);
  if (urls.size < 3) gaps.push("서로 다른 출처 URL 3개 이상");
  if (contest) {
    const hosts = new Set([...urls].flatMap((value) => {
      try { return [new URL(value.replace(/[.,;]+$/u, "")).hostname.toLocaleLowerCase("en-US")]; }
      catch { return []; }
    }));
    if (hosts.size < 2) gaps.push("서로 독립된 출처 도메인 2개 이상");
    if (!/공식 서비스|도입 희망 서비스/u.test(text) || !/\b[1-6]-[1-4]\b/u.test(text)) gaps.push("선택한 공식 서비스 번호·이름");
    if (!/세종|부산/u.test(text)) gaps.push("적용 도시 선택");
    if (!/창의성|독창성/u.test(text) || !/시민 수요|시민 필요|필요성/u.test(text)
      || !/실현 가능성|실현성/u.test(text) || !/도시 적용성|적용성/u.test(text)) gaps.push("공식 평가기준별 대응");
    if (!/접수 양식|제출 항목|제안 요약/u.test(text)) gaps.push("공식 접수 양식 반영");
    const formSections: Array<[RegExp, string]> = [
      [/기본정보|기본 정보/u, "양식 기본정보"], [/도시 문제/u, "양식 도시 문제"],
      [/AI 아이디어|인공지능 아이디어/u, "양식 AI 아이디어"], [/실현 가능성|실현가능성/u, "양식 실현가능성"],
      [/기대효과|기대 효과/u, "양식 기대효과"], [/참고자료|참고 자료/u, "양식 참고자료·AI 표기"],
    ];
    for (const [pattern, label] of formSections) if (!pattern.test(text)) gaps.push(label);
    if (!/G0[\s:：-]*(PASS|HOLD)|G0.*(?:통과|보류)/iu.test(text)) gaps.push("G0 공고·자격 게이트 판정");
    if (!/G1[\s:：-]*(PASS|HOLD)|G1.*(?:통과|보류)/iu.test(text)) gaps.push("G1 문제 근거 게이트 판정");
    if (!/G2[\s:：-]*(PASS|HOLD)|G2.*(?:통과|보류)/iu.test(text)) gaps.push("G2 대안·차별성 게이트 판정");
    if (!/G3[\s:：-]*(PASS|HOLD)|G3.*(?:통과|보류)/iu.test(text)) gaps.push("G3 실행·검증 게이트 판정");
    if (!/G4[\s:：-]*(PASS|HOLD)|G4.*(?:통과|보류)/iu.test(text)) gaps.push("G4 레드팀·오너 게이트 판정");
  }
  return gaps;
}

function sha256(text: string): string { return createHash("sha256").update(text).digest("hex"); }
function safeCode(error: unknown): string {
  const value = error instanceof Error ? error.message : "unknown";
  return /^[a-z0-9_:-]{1,120}$/iu.test(value) ? value : "request_failed";
}

function parseReviewVote(value: string): { needsChanges: boolean; findings: string[] } {
  let parsed: unknown;
  const json = value.split("\n\nToken usage")[0]!.trim();
  try { parsed = JSON.parse(json); } catch { throw new WorkflowStepError("codex_review_result_invalid", false); }
  if (!parsed || typeof parsed !== "object") throw new WorkflowStepError("codex_review_result_invalid", false);
  const candidate = parsed as { needsChanges?: unknown; findings?: unknown };
  if (typeof candidate.needsChanges !== "boolean" || !Array.isArray(candidate.findings)
    || candidate.findings.length > 20 || candidate.findings.some((finding) => typeof finding !== "string" || finding.length > 1_000)) {
    throw new WorkflowStepError("codex_review_result_invalid", false);
  }
  return { needsChanges: candidate.needsChanges, findings: candidate.findings as string[] };
}
