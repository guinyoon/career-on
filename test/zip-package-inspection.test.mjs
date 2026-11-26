import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32,deflateRawSync} from 'node:zlib';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectZipPackage} from '../src/zip-package-inspection.mjs';
import {preflightDelivery} from '../src/delivery-preflight.mjs';
// Real ZIP byte construction, including local and central headers.
function zip(entries){
 let offset=0;const locals=[],central=[];
 for(const [name,value,method=0] of entries){
  const n=Buffer.from(name),b=Buffer.from(value),c=method===8?deflateRawSync(b):b,l=Buffer.alloc(30),h=Buffer.alloc(46),crc=crc32(b);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);l.writeUInt16LE(method,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(c.length,18);l.writeUInt32LE(b.length,22);l.writeUInt16LE(n.length,26);
  h.writeUInt32LE(0x02014b50);h.writeUInt16LE(20,4);h.writeUInt16LE(20,6);h.writeUInt16LE(0x800,8);h.writeUInt16LE(method,10);h.writeUInt32LE(crc,16);h.writeUInt32LE(c.length,20);h.writeUInt32LE(b.length,24);h.writeUInt16LE(n.length,28);h.writeUInt32LE(offset,42);
  locals.push(l,n,c);central.push(h,n);offset+=l.length+n.length+c.length;
 }
 const cd=Buffer.concat(central),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(entries.length,8);e.writeUInt16LE(entries.length,10);e.writeUInt32LE(cd.length,12);e.writeUInt32LE(offset,16);return Buffer.concat([...locals,cd,e]);
}
const doc=[['[Content_Types].xml','<Types/>'],['_rels/.rels','<Relationships/>'],['word/document.xml','<document/>',8]];
test('actual stored and deflated entries, required parts and CRC checked, not document validity',t=>{
 const bytes=zip(doc),r=inspectZipPackage(bytes,'docx');assert.equal(r.pass,true);assert.equal(r.crcVerified,true);assert.equal(r.entryCount,3);assert.equal(r.contentSemanticsVerified,false);
 const root=mkdtempSync(join(tmpdir(),'zip-preflight-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const plan={files:[{name:'report.docx',format:'docx',maxBytes:4096,expectedSha256:null}]};writeFileSync(join(root,'report.docx'),bytes);
 const p=preflightDelivery(root,plan);assert.equal(p.pass,true);assert.equal(p.archiveIntegrityVerified,true);assert.equal(p.archiveContentsVerified,false);assert.equal(p.documentLayoutVerified,false);
 writeFileSync(join(root,'report.docx'),zip([['fake.txt','fake']]));const f=preflightDelivery(root,plan);assert.equal(f.pass,false);assert.ok(f.files[0].errors.includes('required_package_part_missing'));
});
test('unsafe paths, duplicates, corrupt CRC, bad structure and expansion budget fail closed',()=>{
 for(const name of ['../secret.txt','/absolute','folder\\evil','a/../b','CON.txt','a:stream'])assert.equal(inspectZipPackage(zip([[name,'x']]),'zip').pass,false);
 assert.equal(inspectZipPackage(zip([['A.txt','a'],['a.txt','b']]),'zip').pass,false);
 assert.equal(inspectZipPackage(zip([['a','a'],['a/b','b']]),'zip').pass,false);
 const bad=zip([['a.txt','abc']]);bad[35]^=1;assert.ok(inspectZipPackage(bad,'zip').errors.includes('archive_crc_or_size_mismatch'));
 const incomplete=zip(doc).subarray(0,-1);assert.equal(inspectZipPackage(incomplete,'docx').pass,false);
 assert.ok(inspectZipPackage(zip([['large.txt','a'.repeat(1000),8]]),'zip',{expandedBudget:999}).errors.includes('archive_expansion_limit'));
 assert.equal(inspectZipPackage(zip([['mimetype','wrong'],['Contents/content.hpf','x'],['META-INF/container.xml','x']]),'hwpx').pass,false);
});
