# 구인윤(career-on) ERD — 자동 생성

생성: `node scripts/generate-erd.mjs` · 테이블 125개 · 외래키 122개
실제 스키마(`src/*-schema.mjs`, `store.mjs`)로 임시 DB를 만들어 읽은 결과다. 손으로 고치지 말고 스크립트를 다시 실행한다.

대부분의 테이블은 `workspace` 열로 격리되고, JSON `data` 열에 도메인 값을 담는다. 외래키가 선언되지 않은 논리 관계(예: id 참조)는 아래 그림에 나타나지 않는다.

## 외래키 관계

```mermaid
erDiagram
  academy_enrollment ||--o{ academy_attempt : "workspace+employee_id"
  employee ||--o{ academy_enrollment : "workspace+employee_id"
  academy_review ||--o{ academy_remediation : "workspace+attempt_id"
  academy_attempt ||--o{ academy_review : "workspace+attempt_id"
  employee ||--o{ agent_provider_account : "workspace+employee_id"
  agent_provider_account ||--o{ agent_provider_account_audit : "workspace+account_id"
  draft_artifact ||--o{ artifact_context : "workspace+artifact_id"
  draft_artifact ||--o{ artifact_decision : "workspace+artifact_id"
  draft_artifact ||--o{ artifact_review : "workspace+artifact_id"
  business_hypothesis ||--o{ business_approval : "workspace+hypothesis_id"
  project ||--o{ business_intake : "workspace+project_id"
  business_hypothesis ||--o{ business_intake : "workspace+hypothesis_id"
  business_hypothesis ||--o{ business_review : "workspace+hypothesis_id"
  evidence_source ||--o{ business_signal_source : "workspace+source_id"
  market_signal ||--o{ business_signal_source : "workspace+signal_id"
  calendar ||--o{ calendar_history : "event_id"
  candidate_batch_receipt ||--o{ candidate_observation : "workspace+batch_id"
  collection_event_feed ||--o{ collection_event : "workspace"
  project ||--o{ company_channel : "workspace+project_id"
  principal ||--o{ company_channel_member : "principal_id"
  company_channel ||--o{ company_channel_member : "workspace+channel_id"
  company_message ||--o{ company_message : "workspace+reply_to_id"
  principal ||--o{ company_message : "author_id"
  company_channel ||--o{ company_message : "workspace+channel_id"
  principal ||--o{ company_message_receipt : "principal_id"
  company_message ||--o{ company_message_receipt : "workspace+message_id"
  consultation_request ||--o{ consultation_approval : "workspace+request_id"
  draft_artifact ||--o{ consultation_delivery : "workspace+artifact_id"
  run ||--o{ consultation_delivery : "workspace+run_id"
  consultation_request ||--o{ consultation_delivery : "workspace+request_id"
  task ||--o{ consultation_request : "workspace+source_task_id"
  task ||--o{ consultation_request : "workspace+task_id"
  project ||--o{ contest_brief : "workspace+project_id"
  contest_brief ||--o{ contest_brief_approval : "workspace+project_id+project_version"
  draft_artifact ||--o{ contest_plan_release : "workspace+artifact_id"
  contest_brief ||--o{ contest_plan_release : "workspace+project_id+project_version"
  contest_brief ||--o{ contest_stage : "workspace+project_id+project_version"
  task ||--o{ contest_stage : "workspace+task_id"
  task ||--o{ creative_brief : "workspace+task_id"
  draft_artifact ||--o{ creative_review : "workspace+artifact_id"
  management_issue ||--o{ department_handoff : "workspace+issue_key"
  dependency_plan ||--o{ dependency_approval : "workspace+task_id+task_version"
  task ||--o{ dependency_plan : "workspace+task_id"
  development_brief ||--o{ development_approval : "workspace+project_id+project_version"
  project ||--o{ development_brief : "workspace+project_id"
  development_brief ||--o{ development_stage : "workspace+project_id+project_version"
  task ||--o{ development_stage : "workspace+task_id"
  discord_state_migration ||--o{ discord_state_migration_row : "migration_id"
  run ||--o{ draft_artifact : "workspace+run_id"
  principal ||--o{ employee : "principal_id"
  employee ||--o{ employee_ai_assignment : "workspace+employee_id"
  employee ||--o{ employee_ai_assignment_audit : "workspace+employee_id"
  employee ||--o{ employee_assessment : "workspace+employee_id"
  task_grant ||--o{ evidence_grant : "workspace+task_grant_id"
  evidence_source ||--o{ evidence_grant : "workspace+source_id"
  evidence_source ||--o{ evidence_quarantine : "workspace+source_id"
  evidence_source ||--o{ evidence_review : "workspace+source_id"
  project ||--o{ evidence_source : "workspace+project_id"
  task ||--o{ external_link : "workspace+task_id"
  project ||--o{ finance_entry : "workspace+project_id"
  finance_entry ||--o{ finance_review : "workspace+entry_id"
  project ||--o{ gpt_handoff : "workspace+project_id"
  task ||--o{ gpt_handoff : "workspace+task_id"
  employee ||--o{ gpt_handoff : "workspace+employee_id"
  gpt_handoff ||--o{ gpt_handoff_audit : "workspace+handoff_id"
  task ||--o{ improvement_plan : "workspace+task_id"
  learning_case ||--o{ improvement_plan : "workspace+baseline_id"
  knowledge_record ||--o{ improvement_review : "workspace+candidate_id"
  improvement_plan ||--o{ improvement_review : "workspace+baseline_id"
  intake_receipt ||--o{ intake_receipt_digest : "workspace+batch_id"
  project ||--o{ integration_hook : "workspace+project_id"
  issue_delegation ||--o{ issue_decision : "workspace+grant_id"
  employee ||--o{ issue_delegation : "workspace+employee_id"
  management_issue ||--o{ issue_delegation : "workspace+issue_key"
  knowledge_record ||--o{ knowledge_quarantine : "workspace+artifact_id"
  draft_artifact ||--o{ knowledge_record : "workspace+artifact_id"
  employee ||--o{ learning_case : "workspace+employee_id"
  knowledge_record ||--o{ learning_case : "workspace+artifact_id"
  learning_case ||--o{ learning_triage : "workspace+artifact_id"
  draft_artifact ||--o{ package_inspection : "workspace+artifact_id"
  run ||--o{ pipeline_block : "workspace+run_id"
  run ||--o{ provider_activity : "workspace+run_id"
  task ||--o{ provider_activity : "workspace+task_id"
  employee ||--o{ provider_activity : "workspace+employee_id"
  agent_provider_account ||--o{ provider_activity : "workspace+account_id"
  run_authorization ||--o{ provider_reservation : "workspace+run_id+generation"
  draft_artifact ||--o{ repository_inspection : "workspace+artifact_id"
  evidence_source ||--o{ research_adoption : "workspace+source_id"
  research_capture ||--o{ research_adoption : "workspace+job_id"
  research_job ||--o{ research_approval : "workspace+job_id"
  research_job ||--o{ research_capture : "workspace+job_id"
  research_job ||--o{ research_execution : "workspace+job_id"
  project ||--o{ research_job : "workspace+project_id"
  principal ||--o{ resource_latest : "device"
  revalidation_case ||--o{ revalidation_attempt : "workspace+case_id"
  employee ||--o{ revalidation_case : "workspace+employee_id"
  revalidation_attempt ||--o{ revalidation_release : "workspace+attempt_id"
  revalidation_case ||--o{ revalidation_release : "workspace+case_id"
  revalidation_attempt ||--o{ revalidation_review : "workspace+attempt_id"
  reward_pool ||--o{ reward_approval : "workspace+task_id+task_version"
  employee ||--o{ reward_event : "workspace+employee_id"
  knowledge_record ||--o{ reward_event : "workspace+artifact_id"
  task ||--o{ reward_pool : "workspace+task_id"
  task ||--o{ run : "workspace+task_id"
  task_grant ||--o{ run_authorization : "workspace+grant_id"
  run ||--o{ run_authorization : "workspace+run_id"
  run ||--o{ run_log : "workspace+run_id"
  project ||--o{ schedule_observation : "workspace+project_id"
  employee ||--o{ service_worker : "workspace+employee_id"
  integration_source ||--o{ source_cursor : "workspace+source_id"
  project ||--o{ special_instruction : "workspace+project_id"
  special_instruction ||--o{ special_instruction_audit : "workspace+instruction_id"
  employee ||--o{ specialist_attempt : "workspace+employee_id"
  specialist_attempt ||--o{ specialist_result : "workspace+attempt_id"
  project ||--o{ task : "workspace+project_id"
  task ||--o{ task_grant : "workspace+task_id"
  employee ||--o{ task_grant : "workspace+employee_id"
  team_vote ||--o{ team_vote_ballot : "workspace+vote_id"
  tool_plan ||--o{ tool_approval : "workspace+task_id+task_version"
  task ||--o{ tool_plan : "workspace+task_id"
  run_authorization ||--o{ tool_receipt : "workspace+run_id+generation"
  unknown_review ||--o{ unknown_disposition : "workspace+kind+entity_id"
```

## 전체 테이블과 열

### academy_attempt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| stage | INTEGER |  | Y |
| attempt | INTEGER |  | Y |
| author | TEXT |  | Y |
| body | TEXT |  | Y |
| digest | TEXT |  | Y |
| submitted_at | INTEGER |  | Y |

### academy_enrollment

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| employee_id | TEXT | 2 | Y |
| curriculum | TEXT |  | Y |
| enrolled_by | TEXT |  | Y |
| enrolled_at | INTEGER |  | Y |

### academy_remediation

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| attempt_id | TEXT | 2 | Y |
| assessor | TEXT | 3 | Y |
| digest | TEXT |  | Y |
| decision | TEXT |  | Y |
| score | REAL |  |  |
| rubric | TEXT |  | Y |
| mandatory | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### academy_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| attempt_id | TEXT | 2 | Y |
| assessor | TEXT |  | Y |
| decision | TEXT |  | Y |
| score | REAL |  |  |
| rubric | TEXT |  | Y |
| mandatory | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### agent_provider_account

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| provider | TEXT |  | Y |
| account_label | TEXT |  | Y |
| account_ref | TEXT |  |  |
| auth_method | TEXT |  | Y |
| requested_scopes | TEXT |  | Y |
| status | TEXT |  | Y |
| created_by | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| verified_at | INTEGER |  |  |
| expires_at | INTEGER |  |  |
| revoked_at | INTEGER |  |  |

### agent_provider_account_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| account_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### artifact_context

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| grant_id | TEXT |  | Y |
| project_version | INTEGER |  | Y |

### artifact_decision

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| reason | TEXT |  | Y |
| digest | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| at | TEXT |  | Y |

### artifact_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| checks | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | TEXT |  | Y |

### business_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| hypothesis_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### business_hypothesis

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| fingerprint | TEXT |  | Y |
| body | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### business_intake

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| hypothesis_id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| at | INTEGER |  | Y |

### business_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| hypothesis_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| checks | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### business_signal_source

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| signal_id | TEXT | 2 | Y |
| source_id | TEXT |  | Y |
| source_digest | TEXT |  | Y |
| project_version | INTEGER |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### calendar

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | TEXT | 1 |  |
| workspace | TEXT |  | Y |
| version | INTEGER |  | Y |
| data | TEXT |  | Y |
| start_day | TEXT |  |  |
| end_day | TEXT |  |  |
| updated_at | TEXT |  | Y |

### calendar_history

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| event_id | TEXT | 1 | Y |
| workspace | TEXT |  | Y |
| version | INTEGER | 2 | Y |
| actor | TEXT |  | Y |
| at | TEXT |  | Y |
| data | TEXT |  | Y |

### calendar_sync

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| external_key | TEXT | 2 | Y |
| provider | TEXT |  | Y |
| project_id | TEXT |  | Y |
| calendar_id | TEXT |  | Y |
| event_id | TEXT |  | Y |
| source | TEXT |  | Y |
| repository | TEXT |  |  |
| number | INTEGER |  |  |

### candidate_batch_receipt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| batch_id | TEXT | 2 | Y |
| payload_digest | TEXT |  | Y |
| producer | TEXT |  | Y |
| observed_at | TEXT |  | Y |
| observed_ms | INTEGER |  | Y |
| source_health | TEXT |  | Y |
| candidate_count | INTEGER |  | Y |
| received_at | TEXT |  | Y |

### candidate_observation

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| batch_id | TEXT | 2 | Y |
| listing_id | TEXT | 3 | Y |
| producer | TEXT |  | Y |
| observed_ms | INTEGER |  | Y |
| candidate | TEXT |  | Y |

### collection_event

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| sequence | INTEGER | 2 | Y |
| recorded_ms | INTEGER |  | Y |
| event | TEXT |  | Y |

### collection_event_feed

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 |  |
| epoch | TEXT |  | Y |
| last_issued | INTEGER |  | Y |
| purged_through | INTEGER |  | Y |

### collection_failure_receipt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| producer | TEXT | 2 | Y |
| observed_ms | INTEGER | 3 | Y |
| event_id | TEXT |  | Y |

### company_channel

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| name | TEXT |  | Y |
| kind | TEXT |  | Y |
| department | TEXT |  |  |
| project_id | TEXT |  |  |
| direct_key | TEXT |  |  |
| created_by | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| archived_at | INTEGER |  |  |

### company_channel_member

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| channel_id | TEXT | 2 | Y |
| principal_id | TEXT | 3 | Y |
| member_role | TEXT |  | Y |
| joined_at | INTEGER |  | Y |
| revoked_at | INTEGER |  |  |

### company_chat_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| resource | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### company_message

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| channel_id | TEXT |  | Y |
| author_id | TEXT |  | Y |
| request_key | TEXT |  | Y |
| reply_to_id | TEXT |  |  |
| body | TEXT |  | Y |
| created_at | INTEGER |  | Y |

### company_message_receipt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| message_id | TEXT | 2 | Y |
| principal_id | TEXT | 3 | Y |
| read_at | INTEGER |  | Y |

### consultation_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| request_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### consultation_delivery

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| request_id | TEXT | 2 | Y |
| run_id | TEXT | 3 | Y |
| generation | INTEGER | 4 | Y |
| artifact_id | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### consultation_request

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| task_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| project_version | INTEGER |  | Y |
| source_task_id | TEXT |  | Y |
| source_version | INTEGER |  | Y |
| question | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### contest_brief

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| project_version | INTEGER | 3 | Y |
| body | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### contest_brief_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| project_version | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| digest | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### contest_plan_release

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| project_version | INTEGER | 3 | Y |
| artifact_id | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### contest_stage

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| project_version | INTEGER |  | Y |
| stage | TEXT |  | Y |

### coordination_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| resource | TEXT |  | Y |
| at | INTEGER |  | Y |

### creative_brief

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| project_version | INTEGER |  | Y |
| body | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### creative_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| digest | TEXT |  | Y |
| score | REAL |  |  |
| decision | TEXT |  | Y |
| checks | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### department_handoff

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| issue_key | TEXT | 2 | Y |
| issue_epoch | INTEGER | 3 | Y |
| origin_department | TEXT |  | Y |
| target_department | TEXT | 4 | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |
| acknowledged_by | TEXT |  |  |
| acknowledged_at | INTEGER |  |  |

### dependency_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### dependency_plan

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| project_version | INTEGER |  | Y |
| body | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### development_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| project_version | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| digest | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### development_brief

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| project_version | INTEGER | 3 | Y |
| body | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### development_stage

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| project_version | INTEGER |  | Y |
| stage | TEXT |  | Y |

### discord_state_migration

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| installation_id | TEXT | 2 | Y |
| migration_id | TEXT |  | Y |
| source_digest | TEXT |  | Y |
| receipt | TEXT |  | Y |
| applied_at | TEXT |  | Y |

### discord_state_migration_row

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| migration_id | TEXT | 1 | Y |
| seq | INTEGER | 2 | Y |
| table_name | TEXT |  | Y |
| row_key | TEXT |  | Y |
| row_digest | TEXT |  | Y |

### draft_artifact

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| run_id | TEXT |  | Y |
| task_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| generation | INTEGER |  | Y |
| digest | TEXT |  | Y |
| body | TEXT |  | Y |
| created_by | TEXT |  | Y |
| created_at | TEXT |  | Y |

### employee

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| role_slot | TEXT |  | Y |
| principal_id | TEXT |  | Y |
| state | TEXT |  | Y |
| registered_by | TEXT |  | Y |
| created_at | TEXT |  | Y |

### employee_ai_assignment

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| employee_id | TEXT | 2 | Y |
| provider | TEXT |  | Y |
| model | TEXT |  |  |
| mode | TEXT |  | Y |
| status | TEXT |  | Y |
| updated_by | TEXT |  | Y |
| updated_at | INTEGER |  | Y |

### employee_ai_assignment_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| employee_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### employee_assessment

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| employee_id | TEXT | 2 | Y |
| assessor | TEXT |  | Y |
| decision | TEXT |  | Y |
| criteria | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | TEXT |  | Y |

### evidence_grant

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| source_id | TEXT |  | Y |
| task_grant_id | TEXT |  | Y |
| grantor | TEXT |  | Y |
| expires_at | INTEGER |  | Y |
| revoked_at | INTEGER |  |  |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### evidence_quarantine

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| source_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### evidence_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| source_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| checks | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### evidence_source

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| source_url | TEXT |  | Y |
| title | TEXT |  | Y |
| excerpt | TEXT |  | Y |
| observed_at | INTEGER |  | Y |
| limitations | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### external_link

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| provider | TEXT | 3 | Y |
| ref | TEXT |  | Y |
| url | TEXT |  |  |

### finance_entry

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| kind | TEXT |  | Y |
| amount_krw | INTEGER |  | Y |
| evidence_ref | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### finance_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| entry_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### gpt_handoff

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| task_id | TEXT |  | Y |
| project_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| project_version | INTEGER |  | Y |
| model_label | TEXT |  | Y |
| status | TEXT |  | Y |
| prompt | TEXT |  | Y |
| prompt_digest | TEXT |  | Y |
| response | TEXT |  |  |
| response_digest | TEXT |  |  |
| created_by | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| request_key | TEXT |  | Y |
| request_hash | TEXT |  | Y |
| submit_request_key | TEXT |  |  |
| submitted_at | INTEGER |  |  |
| reviewed_by | TEXT |  |  |
| reviewed_at | INTEGER |  |  |
| review_decision | TEXT |  |  |
| review_note | TEXT |  |  |

### gpt_handoff_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| handoff_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### improvement_plan

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| baseline_id | TEXT | 2 | Y |
| task_id | TEXT |  | Y |
| target_version | INTEGER |  | Y |
| project_version | INTEGER |  | Y |
| actor | TEXT |  | Y |
| change_plan | TEXT |  | Y |
| digest | TEXT |  | Y |
| at | INTEGER |  | Y |

### improvement_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| baseline_id | TEXT | 2 | Y |
| candidate_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| decision | TEXT |  | Y |
| reason | TEXT |  | Y |
| comparison | TEXT |  | Y |
| at | INTEGER |  | Y |

### intake_receipt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| batch_id | TEXT | 2 | Y |
| imported_at | TEXT |  | Y |

### intake_receipt_digest

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| batch_id | TEXT | 2 | Y |
| payload_digest | TEXT |  | Y |

### integration_hook

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| provider | TEXT | 3 | Y |
| side | TEXT | 4 | Y |
| purpose | TEXT | 5 | Y |
| repo | TEXT |  | Y |
| hook_id | INTEGER |  | Y |
| created_at | TEXT |  | Y |

### integration_source

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| source_id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| provider | TEXT |  | Y |
| external_ref | TEXT |  |  |
| url | TEXT |  |  |

### issue_decision

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| issue_key | TEXT |  | Y |
| issue_epoch | INTEGER |  | Y |
| grant_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| request_key | TEXT |  | Y |
| action | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### issue_delegation

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| issue_key | TEXT |  | Y |
| issue_epoch | INTEGER |  | Y |
| employee_id | TEXT |  | Y |
| grantor | TEXT |  | Y |
| expires_at | INTEGER |  | Y |
| revoked_at | INTEGER |  |  |
| evidence | TEXT |  | Y |

### knowledge_quarantine

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### knowledge_record

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| task_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| digest | TEXT |  | Y |
| review_outcome | TEXT |  | Y |
| final_outcome | TEXT |  | Y |
| recorded_at | INTEGER |  | Y |

### learning_case

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| kind | TEXT |  | Y |
| at | INTEGER |  | Y |

### learning_triage

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| disposition | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### management_cycle

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| bucket | INTEGER | 2 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |
| result | TEXT |  | Y |

### management_issue

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| issue_key | TEXT | 2 | Y |
| department | TEXT |  | Y |
| kind | TEXT |  | Y |
| entity_id | TEXT |  | Y |
| state | TEXT |  | Y |
| first_at | INTEGER |  | Y |
| last_at | INTEGER |  | Y |

### market_signal

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| source_url | TEXT |  | Y |
| source_kind | TEXT |  | Y |
| observed_at | INTEGER |  | Y |
| recorded_at | INTEGER |  | Y |
| claim | TEXT |  | Y |
| limitations | TEXT |  | Y |
| actor | TEXT |  | Y |

### package_inspection

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| artifact_digest | TEXT |  | Y |
| manifest_digest | TEXT |  | Y |
| report | TEXT |  | Y |
| report_digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### people_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| resource | TEXT |  | Y |
| at | TEXT |  | Y |

### pipeline_block

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| run_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### principal

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | TEXT | 1 |  |
| workspace | TEXT |  | Y |
| token_hash | TEXT |  | Y |
| scopes | TEXT |  | Y |
| active | INTEGER |  | Y |

### project

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| version | INTEGER |  | Y |
| data | TEXT |  | Y |
| source_url | TEXT |  |  |
| updated_at | TEXT |  | Y |

### provider_activity

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| account_id | TEXT |  | Y |
| employee_id | TEXT |  | Y |
| task_id | TEXT |  |  |
| run_id | TEXT |  |  |
| provider_request_id | TEXT |  |  |
| model | TEXT |  | Y |
| action | TEXT |  | Y |
| status | TEXT |  | Y |
| input_digest | TEXT |  | Y |
| output_digest | TEXT |  |  |
| input_tokens | INTEGER |  |  |
| output_tokens | INTEGER |  |  |
| cost_micros | INTEGER |  |  |
| currency | TEXT |  |  |
| at | INTEGER |  | Y |
| metadata | TEXT |  | Y |

### provider_readiness

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| provider | TEXT | 2 | Y |
| version | TEXT |  | Y |
| checks | TEXT |  | Y |
| evidence | TEXT |  | Y |
| actor | TEXT |  | Y |
| recorded_at | INTEGER |  | Y |
| expires_at | INTEGER |  | Y |
| reviewer | TEXT |  |  |
| reviewed_at | INTEGER |  |  |

### provider_readiness_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| provider | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### provider_reservation

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| run_id | TEXT | 2 | Y |
| generation | INTEGER | 3 | Y |
| provider | TEXT |  | Y |
| state | TEXT |  | Y |
| day_kst | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| settled_at | INTEGER |  |  |

### reminder_ack

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| actor | TEXT | 2 | Y |
| reminder_key | TEXT | 3 | Y |
| acknowledged_at | TEXT |  | Y |

### repository_inspection

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| artifact_digest | TEXT |  | Y |
| manifest_digest | TEXT |  | Y |
| report | TEXT |  | Y |
| report_digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### research_adoption

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| job_id | TEXT | 2 | Y |
| source_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### research_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| job_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### research_capture

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| job_id | TEXT | 2 | Y |
| observed_at | INTEGER |  | Y |
| raw | BLOB |  | Y |
| digest | TEXT |  | Y |

### research_execution

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| job_id | TEXT | 2 | Y |
| source_key | TEXT |  | Y |
| day_kst | TEXT |  | Y |
| actor | TEXT |  | Y |
| started_at | INTEGER |  | Y |
| finished_at | INTEGER |  |  |

### research_job

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| project_version | INTEGER |  | Y |
| source_key | TEXT |  | Y |
| purpose | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| expires_at | INTEGER |  | Y |
| status | TEXT |  | Y |

### resource_latest

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| device | TEXT | 2 | Y |
| sampled_at | INTEGER |  | Y |
| received_at | INTEGER |  | Y |
| sample | TEXT |  | Y |

### revalidation_attempt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| case_id | TEXT |  | Y |
| attempt | INTEGER |  | Y |
| actor | TEXT |  | Y |
| body | TEXT |  | Y |
| digest | TEXT |  | Y |
| at | INTEGER |  | Y |

### revalidation_case

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| role_slot | TEXT |  | Y |
| contract_blob | TEXT |  | Y |
| kind | TEXT |  | Y |
| reason | TEXT |  | Y |
| requester | TEXT |  | Y |
| at | INTEGER |  | Y |
| state | TEXT |  | Y |

### revalidation_release

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| case_id | TEXT | 2 | Y |
| attempt_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### revalidation_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| attempt_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| score | REAL |  |  |
| decision | TEXT |  | Y |
| checks | TEXT |  | Y |
| evidence | TEXT |  | Y |
| at | INTEGER |  | Y |

### review_run

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| repo | TEXT | 2 | Y |
| pull_number | INTEGER | 3 | Y |
| head_sha | TEXT | 4 | Y |
| state | TEXT |  | Y |
| reviewed_at | TEXT |  | Y |

### reward_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### reward_event

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| artifact_id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| points | INTEGER |  | Y |
| at | INTEGER |  | Y |

### reward_pool

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| project_version | INTEGER |  | Y |
| points | INTEGER |  | Y |
| proposer | TEXT |  | Y |
| reason | TEXT |  | Y |
| at | INTEGER |  | Y |

### run

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| task_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| status | TEXT |  | Y |
| priority | INTEGER |  | Y |
| attempts | INTEGER |  | Y |
| generation | INTEGER |  | Y |
| lease_actor | TEXT |  |  |
| lease_until | INTEGER |  |  |
| available_at | INTEGER |  | Y |
| created_at | INTEGER |  | Y |
| updated_at | INTEGER |  | Y |
| checkpoint | TEXT |  |  |
| result | TEXT |  |  |
| last_error | TEXT |  |  |

### run_authorization

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| run_id | TEXT | 2 | Y |
| generation | INTEGER | 3 | Y |
| grant_id | TEXT |  | Y |

### run_log

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| run_id | TEXT | 2 | Y |
| seq | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  |  |

### schedule_observation

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| observation_id | TEXT | 3 | Y |
| observed_day | TEXT |  | Y |
| data | TEXT |  | Y |

### scrum_entry

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| project_id | TEXT | 2 | Y |
| member_ref | TEXT | 3 | Y |
| date_kst | TEXT | 4 | Y |
| todo | TEXT |  | Y |
| did | TEXT |  | Y |
| updated_at | TEXT |  | Y |

### service_worker

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| employee_id | TEXT | 2 | Y |
| allowed_tools | TEXT |  | Y |
| state | TEXT |  | Y |
| created_by | TEXT |  | Y |
| created_at | TEXT |  | Y |

### source_cursor

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| source_id | TEXT | 2 | Y |
| cursor_kind | TEXT | 3 | Y |
| cursor | TEXT |  | Y |
| updated_at | TEXT |  | Y |

### special_instruction

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| work_order_no | TEXT |  | Y |
| actor | TEXT |  | Y |
| request_key | TEXT |  | Y |
| request_hash | TEXT |  | Y |
| original_text | TEXT |  | Y |
| source_urls | TEXT |  | Y |
| classification | TEXT |  | Y |
| title | TEXT |  | Y |
| status | TEXT |  | Y |
| project_id | TEXT |  | Y |
| plan_json | TEXT |  | Y |
| created_at | INTEGER |  | Y |
| updated_at | INTEGER |  | Y |

### special_instruction_audit

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| workspace | TEXT |  | Y |
| instruction_id | TEXT |  | Y |
| actor | TEXT |  | Y |
| action | TEXT |  | Y |
| at | INTEGER |  | Y |
| detail | TEXT |  | Y |

### specialist_attempt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| role_slot | TEXT |  | Y |
| curriculum_digest | TEXT |  | Y |
| bank_digest | TEXT |  | Y |
| variant | INTEGER |  | Y |
| actor | TEXT |  | Y |
| issued_at | INTEGER |  | Y |

### specialist_result

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| attempt_id | TEXT | 2 | Y |
| actor | TEXT |  | Y |
| answers | TEXT |  | Y |
| feedback | TEXT |  | Y |
| correct_count | INTEGER |  | Y |
| total | INTEGER |  | Y |
| submitted_at | INTEGER |  | Y |

### task

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| project_id | TEXT |  | Y |
| version | INTEGER |  | Y |
| data | TEXT |  | Y |
| due_day | TEXT |  |  |
| status | TEXT |  | Y |
| updated_at | TEXT |  | Y |

### task_grant

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| id | TEXT | 2 | Y |
| employee_id | TEXT |  | Y |
| task_id | TEXT |  | Y |
| task_version | INTEGER |  | Y |
| project_version | INTEGER |  | Y |
| grantor | TEXT |  | Y |
| expires_at | INTEGER |  | Y |
| revoked_at | INTEGER |  |  |
| evidence | TEXT |  | Y |

### team_vote

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| vote_id | TEXT | 2 | Y |
| subject_kind | TEXT |  | Y |
| subject_id | TEXT |  | Y |
| subject_snapshot | TEXT |  | Y |
| eligible_refs | TEXT |  |  |
| majority | INTEGER |  |  |
| status | TEXT |  |  |
| finalized | INTEGER |  | Y |
| created_at | TEXT |  | Y |

### team_vote_ballot

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| vote_id | TEXT | 2 | Y |
| seq | INTEGER | 3 | Y |
| voter_ref | TEXT |  | Y |
| choice | TEXT |  | Y |

### tool_approval

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### tool_plan

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| task_id | TEXT | 2 | Y |
| task_version | INTEGER | 3 | Y |
| project_version | INTEGER |  | Y |
| tool | TEXT |  | Y |
| version | TEXT |  | Y |
| input | TEXT |  | Y |
| digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### tool_receipt

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| run_id | TEXT | 2 | Y |
| generation | INTEGER | 3 | Y |
| tool | TEXT |  | Y |
| version | TEXT |  | Y |
| input_digest | TEXT |  | Y |
| result_digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |

### unknown_disposition

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| kind | TEXT | 2 | Y |
| entity_id | TEXT | 3 | Y |
| snapshot_digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |
| reason | TEXT |  | Y |

### unknown_review

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| kind | TEXT | 2 | Y |
| entity_id | TEXT | 3 | Y |
| snapshot_digest | TEXT |  | Y |
| actor | TEXT |  | Y |
| at | INTEGER |  | Y |
| reason | TEXT |  | Y |

### v1_event

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| sequence | INTEGER | 1 |  |
| event_id | TEXT |  | Y |
| type | TEXT |  | Y |
| subject_kind | TEXT |  | Y |
| subject_id | TEXT |  | Y |
| occurred_at | TEXT |  | Y |
| recorded_ms | INTEGER |  | Y |
| event | TEXT |  | Y |

### v1_event_feed

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| id | INTEGER | 1 |  |
| epoch | TEXT |  | Y |
| purged_through | INTEGER |  | Y |

### v1_idempotency

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| scope_key | TEXT | 1 | Y |
| principal_id | TEXT |  | Y |
| body_digest | TEXT |  | Y |
| status | INTEGER |  | Y |
| response_text | TEXT |  | Y |
| response_headers | TEXT |  | Y |
| created_ms | INTEGER |  | Y |
| expires_ms | INTEGER |  | Y |

### work_history

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| entity | TEXT | 2 | Y |
| entity_id | TEXT | 3 | Y |
| version | INTEGER | 4 | Y |
| actor | TEXT |  | Y |
| at | TEXT |  | Y |
| data | TEXT |  | Y |

### work_outbox

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| event_id | TEXT | 1 |  |
| workspace | TEXT |  | Y |
| topic | TEXT |  | Y |
| entity_id | TEXT |  | Y |
| entity_version | INTEGER |  | Y |
| payload | TEXT |  | Y |
| created_at | TEXT |  | Y |

### work_request

| 열 | 타입 | PK | NOT NULL |
|---|---|---|---|
| workspace | TEXT | 1 | Y |
| actor | TEXT | 2 | Y |
| operation | TEXT | 3 | Y |
| request_key | TEXT | 4 | Y |
| request_hash | TEXT |  | Y |
| result | TEXT |  | Y |
