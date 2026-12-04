// Check published I/O fixtures and the catalog's references with the existing allowlisted validator.
import {readFileSync} from 'node:fs';
import {validateContract} from '../src/contract-validate.mjs';
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
export function checkCommandContracts(catalog, samples=read('../contracts/v1/commands/fixtures/io.json')) {
 const schema=read('../contracts/v1/command-io.schema.json'),errors=[],coverage=new Set();
 for(const branch of schema.allOf){
  const command=branch.if.properties.command.const,direction=branch.if.properties.direction.const;
  const entry=catalog.commands.find(c=>c.name===command),actual=entry?.[direction==='input'?'inputSchema':'resultSchema']?.$ref;
  if(actual!==branch.then.properties.value.$ref.replace('./','../'))errors.push(command+': '+direction+' reference differs');
 }
 for(const sample of samples){
  if(!validateContract('command-io',sample))errors.push(sample.command+': invalid '+sample.direction+' fixture');
  coverage.add(sample.command+':'+sample.direction);
 }
 for(const command of schema.properties.command.enum)for(const direction of ['input','result'])
  if(!coverage.has(command+':'+direction))errors.push(command+': missing '+direction+' fixture');
 return errors;
}
