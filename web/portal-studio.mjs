/** Navigation only. Studio owns its session and all private data. */
export function studioURL(value){
 if(typeof value!=='string'||!/^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/?$/.test(value))return null;
 const port=Number(/^http:\/\/127\.0\.0\.1:([0-9]+)/.exec(value)[1]);
 return port<=65535?`http://127.0.0.1:${port}/`:null;
}
export function createStudioLaunch({root}){
 const doc=root.ownerDocument;
 const make=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
 root.replaceChildren();
 const heading=make('h2','Portfolio Studio 열기');
 const description=make('p','이 PC에서 실행한 Studio를 별도 탭으로 엽니다. Studio에서 로컬 인증을 진행하세요. 경험·문서·로그인 정보는 포털로 전달하지 않습니다.');
 const label=make('label','로컬 Studio 주소'),input=make('input');input.type='text';input.inputMode='url';input.autocomplete='off';input.spellcheck=false;input.placeholder='http://127.0.0.1:포트';input.maxLength=32;label.append(input);
 const link=make('a','로컬 Studio 열기');link.className='button button-primary';link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';link.setAttribute('aria-disabled','true');link.tabIndex=-1;
 const status=make('p','Studio를 먼저 로컬에서 실행한 뒤 주소를 입력하세요.');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const help=make('p','연결되지 않으면 새 탭에서 실행 주소와 서버 상태를 확인하세요. 포털은 Studio 연결을 자동 점검하거나 서버를 실행하지 않습니다.');
 function clearLink(){link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.tabIndex=-1;}
 input.addEventListener('input',()=>{
  const url=studioURL(input.value);clearLink();
  if(url){link.href=url;link.setAttribute('aria-disabled','false');link.tabIndex=0;status.textContent='로컬 주소를 확인했습니다. 열기를 누른 뒤 Studio에서 인증하세요.';}
  else status.textContent='http://127.0.0.1:포트 형식의 주소만 입력하세요. 경로·쿼리·인증 정보는 허용하지 않습니다.';
 });
 link.addEventListener('click',event=>{if(!studioURL(input.value)){event.preventDefault();clearLink();}else status.textContent='별도 탭에서 Studio를 확인하세요. 이 화면으로 데이터나 인증 정보는 돌아오지 않습니다.';});
 root.append(heading,description,label,make('p'),link,status,help);
 return {reset(){input.value='';clearLink();status.textContent='Studio를 먼저 로컬에서 실행한 뒤 주소를 입력하세요.';}};
}
