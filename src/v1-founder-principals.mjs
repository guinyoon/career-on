import {randomUUID} from 'node:crypto';

export const FOUNDER_COMMAND_SCOPES=Object.freeze([
 'work:read','work:write','work:review','calendar:read','calendar:write',
 'people:grant','chat:read','chat:write','chat:manage',
 'agent-account:read','agent-account:manage'
]);

export function provisionV1FounderCommandPrincipals(store,workspace){
 if(!store||typeof store.provision!=='function'||typeof store.authenticate!=='function'||typeof workspace!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(workspace))throw Error('explicit founder workspace required');
 const suffix=randomUUID();
 const commandPrincipalId='v1-founder-command-'+suffix;
 const autonomousWorkPrincipalId='v1-founder-command-autonomous-'+suffix;
 const commandToken=store.provision({workspace,id:commandPrincipalId,scopes:[...FOUNDER_COMMAND_SCOPES]});
 const autonomousWorkToken=store.provision({workspace,id:autonomousWorkPrincipalId,scopes:['work:read','work:write']});
 return {
  commandPrincipalId,
  commandPrincipal:store.authenticate(commandToken),
  commandToken,
  autonomousWorkPrincipalId,
  autonomousWorkToken
 };
}

export function revokeV1FounderCommandPrincipals(store,principals){
 if(!store||typeof store.revoke!=='function'||!principals||typeof principals!=='object')return;
 for(const id of [principals.commandPrincipalId,principals.autonomousWorkPrincipalId]){
  if(typeof id==='string'&&/^v1-founder-command(?:-autonomous)?-[0-9a-f-]{36}$/.test(id))store.revoke(id);
 }
}
