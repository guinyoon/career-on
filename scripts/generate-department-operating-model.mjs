import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {renderDepartmentOperatingModel} from '../src/department-operating-model.mjs';

const output=fileURLToPath(new URL('../docs/department-operating-model.md',import.meta.url));
writeFileSync(output,renderDepartmentOperatingModel()+'\n',{encoding:'utf8',flag:'w'});
process.stdout.write('Generated 14 department charters and 163 planned role slots.\n');
