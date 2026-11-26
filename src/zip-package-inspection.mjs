import {inflateRawSync,crc32} from 'node:zlib';
import {TextDecoder} from 'node:util';
const MAX_ENTRIES=512,MAX_EXPANDED=128*1024*1024,MAX_ENTRY=32*1024*1024;
const zipKinds=new Set(['zip','docx','xlsx','pptx','hwpx']);
export const isZipPackage=format=>zipKinds.has(format);
const must=(ok,code)=>{if(!ok)throw Error(code);};
const nameOf=bytes=>{
 const name=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 must(name.length>0&&name.length<=512&&name===name.normalize('NFC')&&!/[\x00-\x1f\x7f\\:]/.test(name)&&!name.startsWith('/'),'unsafe_archive_path');
 const parts=name.replace(/\/$/,'').split('/');
 must(parts.every(p=>p&&p!=='.'&&p!=='..'&&!/[. ]$/.test(p)&&! /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(p)),'unsafe_archive_path');
 return name;
};
const required={docx:['[Content_Types].xml','_rels/.rels','word/document.xml'],xlsx:['[Content_Types].xml','_rels/.rels','xl/workbook.xml'],pptx:['[Content_Types].xml','_rels/.rels','ppt/presentation.xml'],hwpx:['mimetype','Contents/content.hpf','META-INF/container.xml']};
// Restricted single-disk ZIP subset. Never write or execute members. CRC and size are checked in memory.
export function inspectZipPackage(bytes,format,{expandedBudget=MAX_EXPANDED}={}){
 if(!Buffer.isBuffer(bytes)||!zipKinds.has(format)||!Number.isSafeInteger(expandedBudget)||expandedBudget<0||expandedBudget>MAX_EXPANDED)throw Error('invalid archive inspection input');
 let expanded=0;
 try{
  const u16=p=>bytes.readUInt16LE(p),u32=p=>bytes.readUInt32LE(p);
  let end=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
  must(end>=0,'archive_end_missing');
  const count=u16(end+10),size=u32(end+12),offset=u32(end+16);
  must(u16(end+4)===0&&u16(end+6)===0&&u16(end+8)===count&&count>0&&count<=MAX_ENTRIES&&offset+size===end,'unsupported_archive_directory');
  const rows=[],names=new Set(),files=new Set(),ranges=[];
  let p=offset;
  for(let i=0;i<count;i++){
   must(p+46<=end&&u32(p)===0x02014b50,'invalid_central_entry');
   const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),plain=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),disk=u16(p+34),attrs=u32(p+38),local=u32(p+42);
   must(p+46+nl+xl+cl<=end&&nl>0&&disk===0&&!(flags&~0x080e)&&[0,8].includes(method),'unsupported_archive_entry');
   const nameBytes=bytes.subarray(p+46,p+46+nl);
   must((flags&0x800)!==0||nameBytes.every(x=>x<128),'unsupported_archive_encoding');
   const name=nameOf(nameBytes),dir=name.endsWith('/'),key=name.replace(/\/$/,'').toLowerCase();
   must(!names.has(key),'duplicate_archive_path');names.add(key);
   const unixType=(attrs>>>16)&0xf000;
   must(unixType===0||unixType===(dir?0x4000:0x8000),'non_regular_archive_entry');
   must(plain<=MAX_ENTRY&&expanded+plain<=expandedBudget,'archive_expansion_limit');
   expanded+=plain;
   if(!dir)files.add(name);else must(plain===0,'invalid_archive_directory_entry');
   must(local+30<=offset&&u32(local)===0x04034b50,'invalid_local_header');
   const lnl=u16(local+26),lxl=u16(local+28),start=local+30+lnl+lxl,finish=start+compressed;
   must(start<=offset&&finish<=offset&&u16(local+6)===flags&&u16(local+8)===method&&bytes.subarray(local+30,local+30+lnl).equals(nameBytes),'archive_header_mismatch');
   let tail=finish;
   if(flags&8){
    const signature=finish+4<=offset&&u32(finish)===0x08074b50;
    const desc=finish+(signature?4:0);tail=desc+12;
    must(tail<=offset&&u32(desc)===crc&&u32(desc+4)===compressed&&u32(desc+8)===plain,'archive_descriptor_mismatch');
   }else must(u32(local+14)===crc&&u32(local+18)===compressed&&u32(local+22)===plain,'archive_header_mismatch');
   ranges.push([local,tail]);rows.push({name,method,start,finish,plain,crc});
   p+=46+nl+xl+cl;
  }
  must(p===end,'archive_directory_size_mismatch');
  ranges.sort((a,b)=>a[0]-b[0]);let cursor=0;
  for(const [start,end] of ranges){must(start===cursor&&end>=start,'archive_overlap_or_gap');cursor=end;}
  must(cursor===offset,'archive_overlap_or_gap');
  const lowerFiles=new Set([...files].map(n=>n.toLowerCase()));
  for(const key of names){const parts=key.split('/');for(let i=1;i<parts.length;i++)must(!lowerFiles.has(parts.slice(0,i).join('/')),'archive_path_conflict');}
  must((required[format]??[]).every(n=>files.has(n)),'required_package_part_missing');
  for(const row of rows){
   const compressed=bytes.subarray(row.start,row.finish);
   let plain;
   try{plain=row.method===0?compressed:inflateRawSync(compressed,{maxOutputLength:Math.max(1,row.plain),info:true});}catch{throw Error('archive_decompression_failed');}
   if(row.method===8){must(plain.engine.bytesWritten===compressed.length,'archive_trailing_compressed_data');plain=plain.buffer;}
   must(plain.length===row.plain&&crc32(plain)===row.crc,'archive_crc_or_size_mismatch');
   if(format==='hwpx'&&row.name==='mimetype')must(plain.equals(Buffer.from('application/hwp+zip')),'package_mimetype_mismatch');
  }
  return {pass:true,entryCount:count,expandedBytes:expanded,requiredPartsPresent:true,crcVerified:true,contentSemanticsVerified:false,errors:[]};
 }catch(e){const code=/^[a-z_]+$/.test(e.message)?e.message:'invalid_archive_structure';return {pass:false,expandedBytes:expanded,requiredPartsPresent:false,crcVerified:false,contentSemanticsVerified:false,errors:[code]};}
}
