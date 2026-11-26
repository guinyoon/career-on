// Bounded syntactic cross-reference check, not a PDF parser or render/content certification.
const ws='[\\x00\\x09\\x0a\\x0c\\x0d\\x20]';
export function inspectPdfStructure(bytes){
 const result=(pass,error=null,kind=null)=>({pass,referenceKind:kind,fullDocumentParsed:false,pageCountVerified:false,errors:error?[error]:[]});
 if(!Buffer.isBuffer(bytes)||bytes.length<32||bytes.length>64*1024*1024||!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r\n|\r|\n)/.test(bytes.subarray(0,16).toString('latin1')))return result(false,'pdf_version_or_header_invalid');
 const tailStart=Math.max(0,bytes.length-65536),tail=bytes.subarray(tailStart).toString('latin1');
 const match=new RegExp('(?:^|[\\r\\n])startxref'+ws+'+([0-9]{1,12})'+ws+'+%%EOF'+ws+'*$').exec(tail);
 if(!match)return result(false,'pdf_trailer_missing');
 const offset=Number(match[1]),trailer=tailStart+match.index;
 if(!Number.isSafeInteger(offset)||offset<9||offset>=trailer)return result(false,'pdf_reference_offset_invalid');
 const ref=bytes.subarray(offset,Math.min(trailer,offset+4096)).toString('latin1');
 const classic=new RegExp('^xref'+ws+'+[0-9]{1,10}'+ws+'+[1-9][0-9]{0,9}'+ws+'+[0-9]{10}'+ws+'+[0-9]{5}'+ws+'+[fn](?='+ws+')');
 if(classic.test(ref))return result(true,null,'classic_table');
 // Accept common xref-stream header syntax, but do not decode its stream.
 const stream=/^[1-9][0-9]{0,9}\s+[0-9]{1,5}\s+obj\s*<<([\s\S]*?)>>\s*stream(?:\r\n|\r|\n)/.exec(ref);
 if(stream&&/\/Type\s*\/XRef(?=[\s/<>\[\]()])/.test(stream[1]+' '))return result(true,null,'xref_stream');
 return result(false,'pdf_reference_header_invalid');
}
