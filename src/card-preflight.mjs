// Internal prototype contract, not a printer specification. Units: mm; RGB preview only.
export const CARD_PROFILE='card-preview-v1';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const num=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const color=v=>typeof v==='string'&&/^#[0-9a-fA-F]{6}$/.test(v);
const safeText=v=>typeof v==='string'&&v.trim()===v&&v.length>=1&&v.length<=100&&!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
const fields=['name','role','contact'];
export function validateBrief(b){
 if(!exact(b,['width','height','bleed','safe','fields'])||!num(b.width,70,100)||!num(b.height,40,65)||!num(b.bleed,2,5)||!num(b.safe,3,6)||!exact(b.fields,fields)||!fields.every(k=>safeText(b.fields[k])))throw Error('invalid prototype brief');
 return b;
}
function light(hex){const v=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];}
function contrast(a,b){const x=light(a),y=light(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
export function preflight(brief,layout){
 validateBrief(brief);
 const errors=[];
 if(!exact(layout,['profile','background','elements'])||layout.profile!==CARD_PROFILE||!color(layout.background)||!Array.isArray(layout.elements)||layout.elements.length!==3)return {pass:false,errors:['invalid_layout_schema']};
 const seen=new Set(),valid=[];
 for(const e of layout.elements){
  if(!exact(e,['field','text','x','y','w','h','fontMm','color'])||!fields.includes(e.field)||!safeText(e.text)||!num(e.x,0,100)||!num(e.y,0,65)||!num(e.w,.1,100)||!num(e.h,.1,65)||!num(e.fontMm,2.5,12)||!color(e.color)){errors.push('invalid_element');continue;}
  if(seen.has(e.field))errors.push('duplicate_field');seen.add(e.field);
  if(e.text!==brief.fields[e.field])errors.push('content_mismatch:'+e.field);
  if(e.x<brief.safe||e.y<brief.safe||e.x+e.w>brief.width-brief.safe||e.y+e.h>brief.height-brief.safe)errors.push('outside_safe_area:'+e.field);
  // Conservative bounding estimate only; actual glyph metrics/render inspection required.
  if(e.h<e.fontMm*1.35||[...e.text].length*e.fontMm*.65>e.w)errors.push('estimated_text_overflow:'+e.field);
  if(contrast(e.color,layout.background)<4.5)errors.push('low_rgb_contrast:'+e.field);
  for(const o of valid)if(e.x<o.x+o.w&&e.x+e.w>o.x&&e.y<o.y+o.h&&e.y+e.h>o.y)errors.push('overlapping_boxes:'+e.field);
  valid.push(e);
 }
 for(const field of fields)if(!seen.has(field))errors.push('missing_field:'+field);
 return {pass:errors.length===0,errors,printReady:false,visualVerified:false};
}
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function renderPreview(brief,layout){
 const check=preflight(brief,layout);if(!check.pass)throw Error('preflight failed');
 const w=brief.width+2*brief.bleed,h=brief.height+2*brief.bleed;
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'mm" height="'+h+'mm" viewBox="'+(-brief.bleed)+' '+(-brief.bleed)+' '+w+' '+h+'"><rect x="'+(-brief.bleed)+'" y="'+(-brief.bleed)+'" width="'+w+'" height="'+h+'" fill="'+layout.background+'"/>'+layout.elements.map(e=>'<text x="'+e.x+'" y="'+(e.y+e.fontMm)+'" font-family="sans-serif" font-size="'+e.fontMm+'" fill="'+e.color+'">'+escape(e.text)+'</text>').join('')+'</svg>';
}
