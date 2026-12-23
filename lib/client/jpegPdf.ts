/** Embed browser-rendered report pages in an A4 PDF without external services. */
export async function jpegPagesPdf(pages:readonly Blob[],width:number,height:number):Promise<Blob>{
  if(!pages.length||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw new Error('报告页面无效。');
  const parts:BlobPart[]=[],offsets:number[]=[0],encoder=new TextEncoder();let position=0;
  const append=(value:string|Uint8Array)=>{const bytes=typeof value==='string'?encoder.encode(value):value;parts.push(bytes.slice().buffer);position+=bytes.byteLength;};
  const object=(id:number,body:string,data?:Uint8Array)=>{
    offsets[id]=position;append(`${id} 0 obj\n${body}`);
    if(data){append('\nstream\n');append(data);append('\nendstream');}
    append('\nendobj\n');
  };
  append('%PDF-1.4\n');append(new Uint8Array([37,255,255,255,255,10]));
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`);
  for(let index=0;index<pages.length;index++){
    const bytes=new Uint8Array(await pages[index].arrayBuffer());
    if(bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw new Error('报告页面编码失败，请重新导出。');
    const page=3+index*3,image=page+1,content=page+2;
    const scale=Math.min(595.28/width,841.89/height),w=width*scale,h=height*scale;
    const command=encoder.encode(`q\n${w.toFixed(3)} 0 0 ${h.toFixed(3)} ${((595.28-w)/2).toFixed(3)} ${((841.89-h)/2).toFixed(3)} cm\n/ReportPage Do\nQ\n`);
    object(page,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /ReportPage ${image} 0 R >> >> /Contents ${content} 0 R >>`);
    object(image,`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`,bytes);
    object(content,`<< /Length ${command.length} >>`,command);
  }
  const xref=position;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for(const offset of offsets.slice(1))append(`${String(offset).padStart(10,'0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts,{type:'application/pdf'});
}
