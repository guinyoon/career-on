// Minimal genuine one-page PDF with classic xref; generated only for local tests.
export function syntheticPdf(){
 let s='%PDF-1.4\n';const offsets=[];
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> >>'];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(s,'ascii'));s+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const xref=Buffer.byteLength(s,'ascii');
 s+='xref\n0 4\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(s,'ascii');
}
