// The official pages were reviewed on 2026-12-03. These are manually mapped
// facts, with state and verification timestamps set to the isolated replay
// clock so an archived notice can exercise its original application window.
export const publicReplayAt = '2026-09-08T10:00:00+09:00';

function notice({id, title, category, url, evidenceRef, date, datetime = null, extraEligibility = []}) {
  return {
    schemaVersion: 1,
    opportunityId: id,
    revision: 1,
    state: 'open',
    category,
    title,
    sourceRefs: [{kind: 'official', url, checkedAt: publicReplayAt}],
    observedAt: publicReplayAt,
    verifiedAt: publicReplayAt,
    eligibility: [
      {condition: 'school_level', value: 'high_school', verification: 'verified', evidenceRefs: [evidenceRef]},
      ...extraEligibility.map(([condition, value]) =>
        ({condition, value, verification: 'verified', evidenceRefs: [evidenceRef]})),
    ],
    deadlines: [{
      deadlineId: 'DL-application', type: 'application', date, datetime,
      timezone: 'Asia/Seoul', precision: datetime ? 'minute' : 'date',
      evidenceRefs: [evidenceRef], state: 'confirmed', changedAtRevision: 1,
    }],
    revisionReason: 'initial',
    updatedAt: publicReplayAt,
  };
}

export const publicNotices = [
  notice({
    id: 'OPP-P5-SUWON-2026-FALL',
    title: '수원시장학재단 2026년도 하반기 고등학생 장학생 선발',
    category: 'scholarship',
    url: 'https://suwon4u.or.kr/?p=14&page=1&reqIdx=202608260849367889&viewMode=view',
    evidenceRef: 'ev:suwon-20260827',
    date: '2026-09-14',
    datetime: '2026-09-14T18:00:00+09:00',
    extraEligibility: [['school_nomination_required', true]],
  }),
  notice({
    id: 'OPP-P5-KOSA-66137',
    title: '제5회 2026 대한민국 고등학생 AI·SW 개발 공모전',
    category: 'sw_contest',
    url: 'https://www.sw.or.kr/site/sw/ex/board/View.do?bcIdx=66137&cbIdx=292&searchExt1=',
    evidenceRef: 'ev:kosa-66137',
    date: '2026-09-27',
    extraEligibility: [['team_size_max', 4]],
  }),
];
