import {V1Error} from '../api-v1/errors.mjs';
import {assertNoPersonalData} from '../api-v1/personal-data.mjs';
import {GitHubWait, publicGitHubTarget} from './devlog-github.mjs';

const recordKey = record => JSON.stringify([record.activityId,record.digest,record.url]);
const ciLabel = value => ({success:'성공',failure:'실패',pending:'진행 중',waiting:'대기',unknown:'미확인',neutral:'중립 또는 건너뜀'})[value] ?? value;

/** Authorize/read first, finish SQLite transactions, then perform bounded public GETs only. */
export function publicDevlogRoute(base, github, {clock = Date.now} = {}) {
  return {...base, asyncRead:true, async handler(context) {
    const initial = base.handler(context);
    if (!['devlog.pr_summary','devlog.ci_status'].includes(context.body.intent)
        || initial.body.data.needsProject || !initial.body.data.records.length) return initial;
    const results = new Map(), requests = {left:12}, deadline = clock() + 2300;
    for (const record of initial.body.data.records) {
      const target = publicGitHubTarget(record.url);
      const key = recordKey(record);
      if (!target || target.kind !== record.kind || record.source !== 'github'
          || typeof record.repo !== 'string' || record.repo.toLowerCase() !== target.repo.toLowerCase()) {
        results.set(key,{lookup:'unavailable'}); continue;
      }
      try { results.set(key,{lookup:'verified',...await github.read(record.url,{deadline,requests})}); }
      catch (error) { results.set(key,error instanceof GitHubWait
        ? {lookup:'waiting',retryAt:error.retryAt} : {lookup:'unavailable'}); }
    }
    // A project/user may lose access, or the selected activity may change during network I/O.
    const result = base.handler(context);
    if (result.body.data.needsProject) return result;
    const records = result.body.data.records.map(record => ({...record,
      github:results.get(recordKey(record)) ?? {lookup:'waiting',retryAt:clock()+30_000}}));
    result.body.data.records = records;
    const waiting = records.filter(record => record.github.lookup === 'waiting' || record.github.ci?.state === 'waiting').length;
    const unavailable = records.filter(record => record.github.lookup === 'unavailable' || record.github.ci?.cacheStatus === 'unavailable').length;
    const cached = records.filter(record => record.github.cacheStatus === 'stale-cache'
      || record.github.ci?.cacheStatus === 'stale-cache').length;
    const lines = [`기록 ${records.length}건의 GitHub 공개 조회예요.`];
    const verified = records.filter(record => record.github.lookup === 'verified');
    for (const [index,record] of verified.entries()) {
      const info = record.github;
      if (record.kind === 'pr') {
        Object.assign(record,{authorRef:info.authorRef,state:info.state,headSha:info.headSha});
        if (index < 3) lines.push(`PR ${publicGitHubTarget(record.url).number} 작성자 ${info.authorRef}, 상태 ${info.state}예요. PR 확인 시각 ${info.asOf}. CI는 ${ciLabel(info.ci.state)}예요. CI 확인 시각 ${info.ci.asOf ?? '미확인'}${info.ci.cacheStatus === 'stale-cache' ? '의 이전 캐시' : ''}.`);
      } else {
        Object.assign(record,{headSha:info.headSha});
        if (index < 3) lines.push(`CI 실행 상태 ${info.status}, 결과 ${info.conclusion ?? '미확인'}예요. 확인 시각 ${info.asOf}.`);
      }
    }
    if (verified.length > 3) lines.push(`추가 ${verified.length-3}건도 조회했으며 음성 세부 안내는 앞 3건까지만 했어요.`);
    if (cached) lines.push(`이 중 ${cached}건은 한도 대기 중의 이전 공개 확인 캐시예요. 현재 상태는 재확인 대기예요.`);
    if (waiting) lines.push(`${waiting}건은 공개 API 한도 또는 조회 시간 상한으로 대기 중이에요.`);
    if (unavailable) lines.push(`${unavailable}건은 공개 GitHub 자료의 일부를 확인하지 못했어요.`);
    const retryAt = Math.max(0,...records.map(record=>record.github.retryAt ?? 0));
    result.body.data.github = {waiting,unavailable,cached,retryAt:retryAt ? new Date(retryAt).toISOString() : null};
    result.body.speech = lines.join(' ');
    assertNoPersonalData(result.body,{location:'response'});
    if (result.body.speech.length > 1300 || Buffer.byteLength(JSON.stringify(result.body),'utf8') > 60*1024) {
      throw new V1Error('unavailable','public GitHub response exceeds safe size');
    }
    return result;
  }};
}
