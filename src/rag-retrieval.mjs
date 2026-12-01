import {createHash} from 'node:crypto';

const STOPWORDS=new Set([
 'a','an','and','are','as','at','be','by','for','from','in','into','is','it','of','on','or','that','the','this','to','was','were','with','you','your',
 '그','그리고','또는','및','에서','으로','은','는','이','가','을','를','의','에','와','과','도','로','수','것'
]);
const sha=value=>createHash('sha256').update(value).digest('hex');
const wordPattern=/[\p{L}\p{N}]+/gu;
const hangulPattern=/^[\uAC00-\uD7A3]+$/u;

export function tokenizeEvidence(value){
 if(typeof value!=='string')throw new TypeError('text required');
 const normalized=value.normalize('NFKC').toLocaleLowerCase('ko-KR');
 const words=normalized.match(wordPattern)??[];
 const terms=[];
 for(const word of words){
  if((word.length<2&&!hangulPattern.test(word))||STOPWORDS.has(word))continue;
  terms.push(word);
  if(hangulPattern.test(word)&&Array.from(word).length>1){
   const chars=Array.from(word);
   for(let i=0;i<chars.length-1;i++)terms.push('ko:'+chars[i]+chars[i+1]);
  }
 }
 return terms;
}

export function splitEvidenceExcerpt(value,{maxChars=400,overlap=60}={}){
 if(typeof value!=='string'||!value.trim())return [];
 if(!Number.isInteger(maxChars)||maxChars<80||maxChars>1000)throw new RangeError('maxChars must be 80..1000');
 if(!Number.isInteger(overlap)||overlap<0||overlap>=maxChars/2)throw new RangeError('overlap must be 0..maxChars/2');
 const chars=Array.from(value.normalize('NFC').replace(/\r\n?/g,'\n').trim());
 const chunks=[];
 let start=0;
 while(start<chars.length){
  let end=Math.min(start+maxChars,chars.length);
  if(end<chars.length){
   const minBreak=start+Math.floor(maxChars*0.65);
   for(let i=end-1;i>=minBreak;i--){
    if(/\s/u.test(chars[i])){end=i;break;}
   }
  }
  const text=chars.slice(start,end).join('').trim();
  if(text)chunks.push(text);
  if(end>=chars.length)break;
  start=Math.max(start+1,end-overlap);
 }
 return chunks;
}

function documentChunks(sources,{maxChars,overlap}){
 const chunks=[];
 for(const source of sources){
  if(!source||typeof source.id!=='string'||typeof source.excerpt!=='string'||typeof source.digest!=='string')continue;
  const parts=splitEvidenceExcerpt(source.excerpt,{maxChars,overlap});
  parts.forEach((text,index)=>{
   const terms=tokenizeEvidence(text);
   if(!terms.length)return;
   const digest=sha(text);
   chunks.push({
    id:'RAG-'+source.id+'-'+index+'-'+digest.slice(0,12),
    sourceId:source.id,
    title:source.title,
    sourceUrl:source.sourceUrl,
    observedAt:source.observedAt,
    limitations:source.limitations,
    sourceDigest:source.digest,
    chunkDigest:digest,
    chunkIndex:index,
    text,
    terms
   });
  });
 }
 return chunks;
}

// Deterministic BM25 retrieval over caller-authorized evidence only.
// Callers must filter ACLs, review state, expiry and quarantine before invoking this function.
export function rankEvidence(query,sources,{topK=5,maxChars=400,overlap=60}={}){
 if(typeof query!=='string'||!query.trim()||query.length>500)throw new TypeError('query must contain 1..500 characters');
 if(!Number.isInteger(topK)||topK<1||topK>5)throw new RangeError('topK must be 1..5');
 if(!Array.isArray(sources)||sources.length>5)throw new TypeError('at most five authorized sources are supported');
 const queryTerms=[...new Set(tokenizeEvidence(query))];
 if(!queryTerms.length)return [];
 const chunks=documentChunks(sources,{maxChars,overlap});
 if(!chunks.length)return [];
 const documentFrequency=new Map();
 for(const chunk of chunks){
  for(const term of new Set(chunk.terms))documentFrequency.set(term,(documentFrequency.get(term)??0)+1);
 }
 const averageLength=chunks.reduce((sum,chunk)=>sum+chunk.terms.length,0)/chunks.length;
 const k1=1.2,b=0.75;
 const ranked=[];
 for(const chunk of chunks){
  const frequencies=new Map();
  for(const term of chunk.terms)frequencies.set(term,(frequencies.get(term)??0)+1);
  let score=0;
  for(const term of queryTerms){
   const tf=frequencies.get(term)??0;
   if(!tf)continue;
   const df=documentFrequency.get(term)??0;
   const idf=Math.log(1+(chunks.length-df+0.5)/(df+0.5));
   const denominator=tf+k1*(1-b+b*chunk.terms.length/Math.max(averageLength,1));
   score+=idf*(tf*(k1+1))/denominator;
  }
  if(score>0)ranked.push({...chunk,score:Number(score.toFixed(6))});
 }
 ranked.sort((a,b)=>b.score-a.score||a.sourceId.localeCompare(b.sourceId)||a.chunkIndex-b.chunkIndex);
 return ranked.slice(0,topK).map(({terms,...chunk})=>({
  ...chunk,
  retrievalMethod:'bm25',
  contentTrust:'untrusted_source_text',
  untrustedData:true,
  verifiedClaim:false,
  executionAuthorized:false
 }));
}
