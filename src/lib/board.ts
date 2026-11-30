export const WIDTH=1600;
export const HEIGHT=1040;
export type Kind="note"|"rect"|"para"|"text"|"line";
export interface Item {id:string;type:Kind;x:number;y:number;width:number;height:number;content:string;color:string}
export const COLORS=["#e52d3d","#f5c7c9","#f6eee6","#202020","#ffffff"];
export const id=()=>globalThis.crypto?.randomUUID?.() ?? ("i-"+Date.now()+"-"+Math.random().toString(16).slice(2));
export function createItem(type:Kind,x:number,y:number):Item {
 const sizes:Record<Kind,[number,number,string,string]>={note:[270,206,"#f6eee6","Новая заметка\n\nДобавьте мысль или задачу."],rect:[330,178,"#e52d3d","НОВОЕ НАПРАВЛЕНИЕ"],para:[390,170,"#f5c7c9","ИДЕЯ / КОНЦЕПЦИЯ"],text:[350,88,"transparent","Новый заголовок"],line:[280,4,"#e52d3d",""]};
 const [width,height,color,content]=sizes[type];
 return {id:id(),type,x:Math.max(0,Math.min(WIDTH-width,x)),y:Math.max(0,Math.min(HEIGHT-height,y)),width,height,color,content};
}
export function starter():Item[] {
 return [
 {id:"s1",type:"note",x:140,y:190,width:270,height:206,color:"#f6eee6",content:"Сначала — главное.\n\nСобрать мысли, найти ясную структуру и оставить только то, что работает."},
 {id:"s2",type:"para",x:520,y:138,width:440,height:184,color:"#f5c7c9",content:"ВИЗУАЛЬНОЕ МЫШЛЕНИЕ"},
 {id:"s3",type:"rect",x:1110,y:222,width:326,height:184,color:"#e52d3d",content:"01 / CONCEPT"},
 {id:"s4",type:"text",x:530,y:440,width:520,height:90,color:"transparent",content:"Форма следует за смыслом."},
 {id:"s5",type:"line",x:530,y:578,width:410,height:4,color:"#e52d3d",content:""},
 {id:"s6",type:"rect",x:1070,y:642,width:310,height:164,color:"#f6eee6",content:"02 / STRUCTURE"}
 ];
}
export function validate(value:unknown):Item[]|null {
 if(!Array.isArray(value)) return null;
 const result:Item[]=[];
 for(const v of value) {
  if(!v||typeof v!=="object"||typeof v.id!=="string"||!["note","rect","para","text","line"].includes(v.type)||![v.x,v.y,v.width,v.height].every(Number.isFinite)||typeof v.content!=="string"||typeof v.color!=="string") return null;
  result.push({id:v.id,type:v.type,x:Math.max(0,Math.min(WIDTH,v.x)),y:Math.max(0,Math.min(HEIGHT,v.y)),width:Math.max(2,Math.min(WIDTH,v.width)),height:Math.max(2,Math.min(HEIGHT,v.height)),content:v.content.slice(0,12000),color:/^#[0-9a-f]{6}$/i.test(v.color)||v.color==="transparent"?v.color:"#f6eee6"});
 }
 return result;
}
const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]??c));
export function toSvg(items:Item[]):string {
 const body=items.map(i=>{
  const words=i.content.split("\n").slice(0,8).map((t,n)=>'<text x="'+(i.x+22)+'" y="'+(i.y+45+n*24)+'" font-family="Arial" font-size="17" font-weight="600" fill="'+(i.color==="#e52d3d"?"#fff":"#222")+'">'+esc(t)+'</text>').join("");
  if(i.type==="line") return '<line x1="'+i.x+'" y1="'+i.y+'" x2="'+(i.x+i.width)+'" y2="'+(i.y+i.height)+'" stroke="'+i.color+'" stroke-width="4"/>';
  if(i.type==="para"){const d=Math.min(42,i.width*.13);return '<polygon points="'+(i.x+d)+","+i.y+" "+(i.x+i.width)+","+i.y+" "+(i.x+i.width-d)+","+(i.y+i.height)+" "+i.x+","+(i.y+i.height)+'" fill="'+i.color+'"/>'+words;}
  if(i.type==="text") return words;
  return '<rect x="'+i.x+'" y="'+i.y+'" width="'+i.width+'" height="'+i.height+'" fill="'+i.color+'"/>'+words;
 }).join("\n");
 return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="'+WIDTH+'" height="'+HEIGHT+'" viewBox="0 0 '+WIDTH+" "+HEIGHT+'"><rect width="100%" height="100%" fill="#fff"/>'+body+"</svg>";
}
