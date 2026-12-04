import {bodyDigest} from './api-v1/idempotency.mjs';
import {approvedPlanningTaskData} from './planning-curriculum.mjs';

// This binding is provided by the server operator. Approval requests cannot
// select the WorkStore workspace, writer or destination project.
export function bindPreparationWork(store, work, workspace, {principal, projectId}) {
  const writer = {id: principal?.id, workspace: principal?.workspace};
  if (!workspace || writer.workspace !== workspace) throw new Error('preparation work requires the same workspace');
  store.require(writer, 'work:write');
  const project = work.getProject(writer, projectId);
  if (!['contest', 'development'].includes(project.kind)) {
    throw new Error('preparation work requires a contest or development project');
  }

  const delivered = store.db.prepare(`
    SELECT result FROM work_request WHERE workspace=? AND actor=? AND operation='task.create' AND request_key=?
  `);
  const destination = bodyDigest([workspace, writer.id, projectId]);
  const requestKey = intentId => 'PREP-' + bodyDigest([destination, intentId]).slice(7);
  const description = ({proposalId, version}) => `기획안 ${proposalId} 버전 ${version}`;
  return {
    destination,
    find(intentId, approval) {
      store.require(writer, 'work:read');
      const receipt = delivered.get(workspace, writer.id, requestKey(intentId));
      if (!receipt) return null;
      const result = JSON.parse(receipt.result);
      if (result.projectId !== projectId || result.description !== description(approval) ||
          !/^TASK-[a-f0-9-]{36}$/u.test(result.id)) {
        throw new Error('preparation WorkStore receipt does not match its approval');
      }
      if(approval.planningKit){
        const actual=store.db.prepare('SELECT project_id,data FROM task WHERE workspace=? AND id=?').get(workspace,result.id);
        const expected=approvedPlanningTaskData(approval),data=actual?JSON.parse(actual.data):null;
        if(!data||actual.project_id!==projectId||bodyDigest(data.planningApproval)!==bodyDigest(expected.planningApproval)
            ||bodyDigest(data.developmentCurriculum)!==bodyDigest(expected.developmentCurriculum))throw Error('approved curriculum snapshot mismatch');
      }
      return result.id;
    },
    create(intentId, approval) {
      return work.createTask(writer, projectId, {
        requestKey: requestKey(intentId),
        task: {
          title: '승인된 SW 대회 기획안 개발',
          department: project.department,
          description: description(approval),
          acceptance: '승인된 기획안의 검증 단계와 결과를 기록한다.',
        },
      },approval.planningKit?approval:null).id;
    },
  };
}
