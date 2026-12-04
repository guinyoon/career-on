import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SyntheticProjectProvisionExecutor } from "../src/services/project-provision.js";
const input = (workspace="fixture", kind:"channel"|"repository"="channel") => ({workspace,taskId:"TASK-fixture",kind,key:"PROVISION-"+createHash("sha256").update(JSON.stringify([workspace,"TASK-fixture",kind])).digest("hex")});
test("synthetic resource creation is idempotent per workspace/task/kind",async()=>{
 const driver=new SyntheticProjectProvisionExecutor();
 const first=await driver.create(input());assert.deepEqual(await driver.create(input()),first);
 assert.deepEqual(await driver.lookup(input()),{state:"found",receipt:first.receipt});
 await driver.create(input("fixture","repository"));await driver.create(input("other"));
 assert.deepEqual(driver.createCounts,{channel:2,repository:1});
 first.receipt.id="modified caller copy";assert.notEqual((await driver.create(input())).receipt.id,first.receipt.id);
});
test("synthetic boundary refuses extra credentials, arbitrary keys and invalid kinds",async()=>{
 const driver=new SyntheticProjectProvisionExecutor();
 await assert.rejects(driver.create({...input(),token:"forbidden"}));
 await assert.rejects(driver.create({...input(),key:"PROVISION-"+"a".repeat(64)}));
 await assert.rejects(driver.create({...input(),kind:"webhook"}));
 assert.deepEqual(driver.createCounts,{channel:0,repository:0});
});

test("synthetic Discord executor accepts the core worker identity and produces exactly two receipts",async()=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {readFileSync}=await import("node:fs");
 const {ProjectProvisionWorker}=await import("../../../src/project-provision-worker.mjs");
 const event=JSON.parse(readFileSync(new URL("../../../contracts/v1/fixtures/valid/project-provision-request/d26.json",import.meta.url),"utf8")),p=event.payload;
 const approved={id:p.taskId,developmentCurriculum:p.curriculum,planningApproval:{policy:"D26",decisionId:p.decisionId,proposalId:p.proposalId,proposalVersion:p.proposalVersion,proposalDigest:p.proposalDigest,approvedAt:p.consent.approvedAt,projectName:p.projectName,components:p.components}};
 const db=new DatabaseSync(":memory:"),driver=new SyntheticProjectProvisionExecutor();
 try{const worker=new ProjectProvisionWorker(db,{workspace:"fixture",loadApprovedTask:async()=>approved,executor:driver,simulationEnabled:true});await worker.enqueue(approved.id);await worker.tick();await worker.tick();await worker.tick();assert.deepEqual(driver.createCounts,{channel:1,repository:1});assert.equal(worker.status(approved.id).state,"completed");}finally{db.close();}
});
