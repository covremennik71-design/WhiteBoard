<script lang="ts">
 import {onMount,untrack} from "svelte";
 import VaultExplorer from "./components/VaultExplorer.svelte";
 import {COLORS,MAX_ITEMS,BRUSH_STYLES,DEFAULT_IMAGE_WIDTH,createItem,createStroke,createImageItem,createId,starter,validate,loadImageFile,type BrushKind,type StrokePoint,type Item,type Kind} from "./lib/board";
 type Tool="select"|"draw"|"image"|Exclude<Kind,"stroke"|"image">;
 type Project={id:string;title:string;items:Item[];updatedAt:number};
 type RecentEntry={kind:"project"|"document";id:string;title:string;path?:string;subtitle?:string};
 type OpenRequest={path:string;token:number};
 const tools:{id:Tool;glyph:string;label:string}[]=[
  {id:"select",glyph:"↖",label:"Выбор"},{id:"draw",glyph:"✎",label:"Рисование"},{id:"image",glyph:"🖼",label:"Изображение"},{id:"note",glyph:"▤",label:"Заметка"},{id:"rect",glyph:"▰",label:"Прямоугольник"},{id:"para",glyph:"▱",label:"Параллелограмм"},{id:"text",glyph:"T",label:"Текст"},{id:"line",glyph:"／",label:"Линия"}
 ];
 const DRAW_COLORS=["#202020","#858585","#ffffff","#e52d3d","#ed9ba6","#f2a65a","#f2d45c","#7fa887","#6f94d4"] as const;
 const brushes:{id:BrushKind;glyph:string;label:string}[]=[
  {id:"pencil",glyph:"／",label:"Карандаш"},{id:"marker",glyph:"━",label:"Маркер"},{id:"highlighter",glyph:"▰",label:"Текстовыделитель"}
 ];
 const key="fallmuz2.board.v1",projectsKey="fallmuz2.projects.v1",activeKey="fallmuz2.active-project";
 function load():Item[]{try{const raw=localStorage.getItem(key);if(raw)return validate(JSON.parse(raw))??starter();}catch{}return starter();}
 function loadTitle():string{try{return (localStorage.getItem("fallmuz2.title")||"Новая доска").slice(0,80);}catch{return "Новая доска";}}
 function loadProjects():Project[]{
  try{const raw=localStorage.getItem(projectsKey);if(raw){const parsed=JSON.parse(raw);if(Array.isArray(parsed)){const valid=parsed.filter((p:any)=>p&&typeof p.id==="string"&&typeof p.title==="string"&&validate(p.items));if(valid.length)return valid;}}}catch{}
  return [{id:createId(),title:loadTitle(),items:load(),updatedAt:Date.now()}];
 }
 const initialProjects=loadProjects();
 const storedActive=localStorage.getItem(activeKey);
 const initialProject=initialProjects.find(p=>p.id===storedActive)??initialProjects[0];
 const recentKey="fallmuz2.recent-opened.v1";
 function loadRecent():RecentEntry[]{try{const raw=localStorage.getItem(recentKey);const parsed=raw?JSON.parse(raw):[];return Array.isArray(parsed)?parsed.filter((v:any)=>v&&["project","document"].includes(v.kind)&&typeof v.id==="string"&&typeof v.title==="string").slice(0,8):[];}catch{return [];}}
 let recentEntries=$state<RecentEntry[]>(loadRecent());
 let vaultOpenRequest=$state<OpenRequest|null>(null);
 let standaloneDoc=$state(false);
 let recentToken=0;
 function rememberRecent(entry:RecentEntry){recentEntries=[entry,...recentEntries.filter(v=>!(v.kind===entry.kind&&v.id===entry.id))].slice(0,8);try{localStorage.setItem(recentKey,JSON.stringify(recentEntries));}catch{}}
 function rememberDocument(entry:{path:string;title:string;kind:string}){rememberRecent({kind:"document",id:entry.path,path:entry.path,title:entry.title,subtitle:entry.kind.toUpperCase()});}
 function openRecent(entry:RecentEntry){if(entry.kind==="project"){standaloneDoc=false;const p=projects.find(v=>v.id===entry.id);if(p)openProject(p);}else if(entry.path){standaloneDoc=false;vaultOpenRequest={path:entry.path,token:++recentToken};view="vault";selectedId=null;}}
 let projects=$state<Project[]>(initialProjects);
 let activeProjectId=$state(initialProject.id);
 let activeProject=$derived(projects.find(p=>p.id===activeProjectId)??projects[0]);
 let items=$state<Item[]>([...initialProject.items]);
 let title=$state(initialProject.title);
 let selectedId=$state<string|null>(null),selected=$derived(items.find(i=>i.id===selectedId)??null);
 let undoStack=$state<Item[][]>([]),redoStack=$state<Item[][]>([]);
 let tool=$state<Tool>("select"),zoom=$state(.82),query=$state(""),saved=$state("Сохранено локально");
 let activeBrush=$state<BrushKind>("pencil"),activeDrawColor=$state<string>(DRAW_COLORS[0]);
 let drawing=$state(false),drawPointerId:number|null=null,drawPoints=$state<StrokePoint[]>([]);
 let view=$state<"board"|"library"|"vault">("board"),noteMenuId=$state<string|null>(null),toast=$state(""),help=$state(false);
 let board=$state<HTMLDivElement>();
 let fileInput=$state<HTMLInputElement>();
 let imageInput=$state<HTMLInputElement>();
 let searchInput=$state<HTMLInputElement>();

 // ── Infinite canvas camera ──
 let camX=$state(0),camY=$state(0);
 let isPanning=$state(false),panStartX=0,panStartY=0,panCamStartX=0,panCamStartY=0;
 let spaceHeld=$state(false);

 let viewportEl=$state<HTMLDivElement>();
 function screenToWorld(sx:number,sy:number):{x:number;y:number}{
  const el=viewportEl??board;
  if(!el)return{x:0,y:0};
  const r=el.getBoundingClientRect();
  return {
   x:(sx-r.left)/zoom+camX,
   y:(sy-r.top)/zoom+camY
  };
 }

 let pointer:{mode:"drag"|"resize";id:string;px:number;py:number;x:number;y:number;width:number;height:number;before:Item[];changed:boolean}|null=null;
 let timer:ReturnType<typeof setTimeout>|undefined;
 let shown=$derived(query.trim()?items.filter(i=>i.content.toLowerCase().includes(query.trim().toLowerCase())):items);
 $effect(()=>{
  const currentTitle=title,currentId=activeProjectId;
  const serializedItems=JSON.stringify(items);
  untrack(()=>{
   const currentItems=JSON.parse(serializedItems) as Item[];
   const nextProjects=projects.map(p=>p.id===currentId?{...p,title:currentTitle,items:currentItems,updatedAt:Date.now()}:p);
   projects=nextProjects;
   try{localStorage.setItem(projectsKey,JSON.stringify(nextProjects));localStorage.setItem(activeKey,currentId);localStorage.setItem(key,serializedItems);localStorage.setItem("fallmuz2.title",currentTitle);saved="Сохранено локально";}catch{saved="Ошибка сохранения";}
  });
 });
 onMount(()=>{
  const keys=(e:KeyboardEvent)=>{
   if(e.code==="Space"&&!spaceHeld){const editing=e.target instanceof HTMLElement&&(e.target.tagName==="INPUT"||e.target.tagName==="TEXTAREA"||e.target.isContentEditable);if(!editing){spaceHeld=true;e.preventDefault();}}
   if((e.ctrlKey||e.metaKey)&&["s","S"].includes(e.key)){e.preventDefault();if(view!=="vault")saveLocal();return;}
   if((e.ctrlKey||e.metaKey)&&(e.key==="+"||e.key==="="||e.key==="-")){e.preventDefault();zoomBy(e.key==="-"?-.08:.08);return;}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();searchInput?.focus();searchInput?.select();return;}
   const editing=e.target instanceof HTMLElement&&(e.target.tagName==="INPUT"||e.target.tagName==="TEXTAREA"||e.target.isContentEditable);
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&!editing&&view==="board"){e.preventDefault();if(e.shiftKey)redo();else undo();return;}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="y"&&!editing&&view==="board"){e.preventDefault();redo();return;}
   if(editing)return;
   if(e.key==="Delete"||e.key==="Backspace")remove();else if(["v","n","r","p","t","b","i"].includes(e.key.toLowerCase()))tool=({v:"select",n:"note",r:"rect",p:"para",t:"text",b:"draw",i:"image"} as Record<string,Tool>)[e.key.toLowerCase()];else if(e.key==="Escape"){tool="select";selectedId=null;noteMenuId=null;}
  };
  const keysUp=(e:KeyboardEvent)=>{
   if(e.code==="Space")spaceHeld=false;
  };
  window.addEventListener("keydown",keys);
  window.addEventListener("keyup",keysUp);
  rememberRecent({kind:"project",id:activeProjectId,title});
  if(!window.__TAURI_INTERNALS__&&"serviceWorker" in navigator&&import.meta.env.PROD)navigator.serviceWorker.register("/sw.js").catch(()=>{});
  return()=>{window.removeEventListener("keydown",keys);window.removeEventListener("keyup",keysUp);if(timer)clearTimeout(timer);};
 });
 function notify(s:string){toast=s;if(timer)clearTimeout(timer);timer=setTimeout(()=>toast="",2100);}
 function saveLocal(){try{const serializedItems=JSON.stringify(items);const currentItems=JSON.parse(serializedItems) as Item[];const nextProjects=projects.map(p=>p.id===activeProjectId?{...p,title,items:currentItems,updatedAt:Date.now()}:p);projects=nextProjects;localStorage.setItem(projectsKey,JSON.stringify(nextProjects));localStorage.setItem(activeKey,activeProjectId);localStorage.setItem(key,serializedItems);localStorage.setItem("fallmuz2.title",title);notify("Проект сохранён на этом устройстве");}catch{notify("Не удалось сохранить проект");}}
 function kind(s:Kind){return ({note:"Заметка",rect:"Прямоугольник",para:"Параллелограмм",text:"Текст",line:"Линия",stroke:"Рисунок",image:"Изображение"})[s];}
 function cloneItems(source:Item[]):Item[]{return source.map(item=>({...item,...(item.points?{points:item.points.map(point=>({...point}))}:{})}));}
 function rememberUndo(snapshot:Item[]=items){const copy=cloneItems(snapshot);const last=undoStack[undoStack.length-1];if(last&&JSON.stringify(last)===JSON.stringify(copy))return;undoStack=[...undoStack.slice(-99),copy];redoStack=[];}
 function undo(){if(!undoStack.length)return;const previous=undoStack[undoStack.length-1];redoStack=[...redoStack,cloneItems(items)];undoStack=undoStack.slice(0,-1);items=cloneItems(previous);selectedId=null;}
 function redo(){if(!redoStack.length)return;const next=redoStack[redoStack.length-1];undoStack=[...undoStack,cloneItems(items)];redoStack=redoStack.slice(0,-1);items=cloneItems(next);selectedId=null;}
 function editContent(id:string,value:string){const current=items.find(item=>item.id===id);if(!current||current.content===value)return;rememberUndo();items=items.map(item=>item.id===id?{...item,content:value}:item);}
 function place(e:PointerEvent){
  const vp=viewportEl??board;
  if(!vp)return;
  // Middle-click or space+click → start pan
  if(e.button===1||(spaceHeld&&e.button===0)){isPanning=true;panStartX=e.clientX;panStartY=e.clientY;panCamStartX=camX;panCamStartY=camY;vp.setPointerCapture(e.pointerId);e.preventDefault();return;}
  if(tool==="select"){selectedId=null;return;}
  const world=screenToWorld(e.clientX,e.clientY);
  if(tool==="draw"){e.preventDefault();drawing=true;drawPointerId=e.pointerId;drawPoints=[{x:world.x,y:world.y}];vp.setPointerCapture(e.pointerId);selectedId=null;return;}
  if(tool==="image"){imageInput?.click();return;}
  const i=createItem(tool,world.x-24,world.y-24);rememberUndo();items=[...items,i];selectedId=i.id;tool="select";
 }
 function appendDrawPoint(point:StrokePoint){const previous=drawPoints[drawPoints.length-1];if(!previous||Math.hypot(point.x-previous.x,point.y-previous.y)>=1.2){if(drawPoints.length<5000)drawPoints=[...drawPoints,point];}}
 function drawMove(e:PointerEvent){
  if(isPanning){const dx=(e.clientX-panStartX)/zoom,dy=(e.clientY-panStartY)/zoom;camX=panCamStartX-dx;camY=panCamStartY-dy;return;}
  if(!drawing||drawPointerId!==e.pointerId)return;
  const world=screenToWorld(e.clientX,e.clientY);
  appendDrawPoint({x:world.x,y:world.y});
 }
 function finishDraw(e:PointerEvent){
  if(isPanning){isPanning=false;return;}
  if(!drawing||drawPointerId!==e.pointerId)return;
  const world=screenToWorld(e.clientX,e.clientY);
  appendDrawPoint({x:world.x,y:world.y});
  drawing=false;drawPointerId=null;
  const stroke=createStroke(drawPoints,activeDrawColor,activeBrush);drawPoints=[];
  if(!stroke)return;
  if(items.length>=MAX_ITEMS){notify("Достигнут лимит объектов на доске");return;}
  rememberUndo();items=[...items,stroke];selectedId=null;
 }
 function cancelDraw(e:PointerEvent){if(isPanning){isPanning=false;return;}if(drawPointerId!==e.pointerId)return;drawing=false;drawPointerId=null;drawPoints=[];}
 function startPointer(e:PointerEvent,i:Item,mode:"drag"|"resize"){if(e.button!==0||tool==="draw"||spaceHeld)return;e.stopPropagation();selectedId=i.id;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);pointer={mode,id:i.id,px:e.clientX,py:e.clientY,x:i.x,y:i.y,width:i.width,height:i.height,before:cloneItems(items),changed:false};}
 function move(e:PointerEvent){
  if(isPanning){const dx=(e.clientX-panStartX)/zoom,dy=(e.clientY-panStartY)/zoom;camX=panCamStartX-dx;camY=panCamStartY-dy;return;}
  if(!pointer)return;const p=pointer,dx=(e.clientX-p.px)/zoom,dy=(e.clientY-p.py)/zoom;
  if(!p.changed&&(Math.abs(dx)>.01||Math.abs(dy)>.01)){rememberUndo(p.before);pointer={...p,changed:true};}
  items=items.map(i=>{if(i.id!==p.id)return i;if(p.mode==="drag")return {...i,x:p.x+dx,y:p.y+dy};const width=Math.max(40,p.width+dx),height=Math.max(40,p.height+dy);return {...i,width,height};});
 }
 function stop(){pointer=null;}
 function update<K extends keyof Item>(k:K,v:Item[K]){if(!selectedId)return;const current=items.find(i=>i.id===selectedId);if(!current||current[k]===v)return;rememberUndo();items=items.map(i=>i.id===selectedId?{...i,[k]:v}:i);}
 function updateGeometry(k:"x"|"y"|"width"|"height",value:number){if(!selected||!Number.isFinite(value))return;rememberUndo();items=items.map(i=>i.id===selectedId?{...i,[k]:Math.max(k==="width"||k==="height"?40:-Infinity,value)}:i);}
 function remove(){if(!selectedId)return;rememberUndo();items=items.filter(i=>i.id!==selectedId);selectedId=null;notify("Объект удалён");}
 function duplicate(){if(!selected)return;const copy={...selected,id:createId(),x:selected.x+26,y:selected.y+26};rememberUndo();items=[...items,copy];selectedId=copy.id;}
 function importJson(e:Event){const input=e.currentTarget as HTMLInputElement,file=input.files?.[0];if(!file)return;if(file.size>2*1024*1024){notify("Файл слишком большой (максимум 2 МБ)");input.value="";return;}const reader=new FileReader();reader.onload=()=>{try{const data=JSON.parse(String(reader.result)),parsed=validate(data?.items??data);if(!parsed)throw Error("invalid board");rememberUndo();items=parsed;if(typeof data?.title==="string")title=data.title.slice(0,80);selectedId=null;notify("Доска импортирована");}catch{notify("Некорректный JSON");}};reader.onerror=()=>notify("Не удалось прочитать файл");reader.readAsText(file);input.value="";}

 // ── Image insertion ──
 async function addImageFromFile(file:File){
  const result=await loadImageFile(file);
  if(!result){notify("Не удалось загрузить изображение");return;}
  const aspect=result.naturalHeight/result.naturalWidth;
  const w=DEFAULT_IMAGE_WIDTH,h=w*aspect;
  // Center on current viewport center
  const vp=viewportEl??board;
  const vw=vp?.clientWidth??800,vh=vp?.clientHeight??600;
  const cx=camX+vw/2/zoom;
  const cy=camY+vh/2/zoom;
  const img=createImageItem(cx-w/2,cy-h/2,w,h,result.src,result.naturalWidth,result.naturalHeight);
  rememberUndo();items=[...items,img];selectedId=img.id;tool="select";
  notify("Изображение добавлено");
 }
 function onImageInput(e:Event){const input=e.currentTarget as HTMLInputElement;const file=input.files?.[0];if(file)addImageFromFile(file);input.value="";}
 async function onPaste(e:ClipboardEvent){
  if(view!=="board")return;
  const editing=e.target instanceof HTMLElement&&(e.target.tagName==="INPUT"||e.target.tagName==="TEXTAREA"||e.target.isContentEditable);
  if(editing)return;
  const clipItems=e.clipboardData?.items;if(!clipItems)return;
  for(const item of clipItems){
   if(item.type.startsWith("image/")){
    const file=item.getAsFile();if(file){e.preventDefault();await addImageFromFile(file);}
    break;
   }
  }
 }
 function onDrop(e:DragEvent){
  e.preventDefault();
  const files=e.dataTransfer?.files;if(!files?.length)return;
  for(const file of files){if(file.type.startsWith("image/")){addImageFromFile(file);break;}}
 }
 function onDragOver(e:DragEvent){e.preventDefault();}

 function zoomBy(v:number){zoom=Math.max(.1,Math.min(5,Number((zoom+v).toFixed(2))));}
 function canvasWheel(e:WheelEvent){
  if(e.ctrlKey||e.metaKey){e.preventDefault();zoomBy(e.deltaY>0?-.06:.06);return;}
  // Scroll to pan when not ctrl-zooming
  camX+=e.deltaX/zoom;camY+=e.deltaY/zoom;
 }
 function resetView(){camX=0;camY=0;zoom=.82;}
 function createProject(){const p:Project={id:createId(),title:"Новый проект",items:[],updatedAt:Date.now()};projects=[...projects,p];activeProjectId=p.id;items=[];title=p.title;selectedId=null;undoStack=[];redoStack=[];view="board";rememberRecent({kind:"project",id:p.id,title:p.title});notify("Создан новый проект");}
 function openProject(p:Project){activeProjectId=p.id;items=[...p.items];title=p.title;selectedId=null;undoStack=[];redoStack=[];view="board";rememberRecent({kind:"project",id:p.id,title:p.title});}
 function deleteProject(id:string){if(projects.length===1){notify("Нельзя удалить единственный проект");return;}if(!confirm("Удалить этот проект и его содержимое?"))return;const rest=projects.filter(p=>p.id!==id);projects=rest;if(activeProjectId===id){activeProjectId=rest[0].id;items=[...rest[0].items];title=rest[0].title;selectedId=null;undoStack=[];redoStack=[];}notify("Проект удалён");}
</script>
<svelte:head><title>fallmuz2 — Whiteboard</title><meta name="theme-color" content="#f7f7f5"/></svelte:head>
<div class="app" onpaste={onPaste}>
 <header class="topbar"><div class="brand"><div class="mark">f<i></i></div><div><b>fallmuz<span>2</span></b><small>VISUAL WORKSPACE</small></div></div><div class="crumb">ПРОСТРАНСТВО <b>/</b> {view==="library"?"БИБЛИОТЕКА":view==="vault"?"ДОКУМЕНТЫ":"WHITEBOARD"}</div><div class="grow"></div><div class="save" title="Автоматическое сохранение"><i></i>{saved}</div><button class="help" title="Горячие клавиши" aria-label="Горячие клавиши" onclick={()=>help=!help}>?</button></header>
 <div class="layout">
  <aside class="left"><div class="cap">WORKSPACE <span>01</span></div><button class:active={view==="library"} class="nav" onclick={()=>{standaloneDoc=false;view="library";selectedId=null;}}><i>01</i><b>▦</b>Библиотека</button><button class:active={view==="vault"} class="nav" onclick={()=>{standaloneDoc=false;view="vault";selectedId=null;}}><i>02</i><b>▤</b>Документы</button><div class="rule"></div><div class="recent-block"><div class="cap">НЕДАВНО ОТКРЫТЫЕ</div>{#if recentEntries.length}{#each recentEntries as entry}<button class="recent-item" title={entry.title} onclick={()=>openRecent(entry)}><i>{entry.kind==="project"?"▦":(entry.title.split(".").pop()??"DOC").slice(0,4).toUpperCase()}</i><span>{entry.title}<small>{entry.kind==="project"?"ПРОЕКТ":entry.subtitle??"ДОКУМЕНТ"}</small></span></button>{/each}{:else}<div class="recent-empty">Пока ничего не открыто</div>{/if}</div><div class="profile"><b>F2</b><span><strong>Локальное пространство</strong><small>Данные на этом устройстве</small></span></div></aside>
  <main class="center">
   <div class="vault-screen" hidden={view!=="vault"&&!standaloneDoc}><VaultExplorer onClose={()=>{standaloneDoc=false;view="board";}} onRecentlyOpened={rememberDocument} openRequest={vaultOpenRequest} standalone={standaloneDoc} onStandaloneChange={value=>standaloneDoc=value}/></div>
   {#if view==="library"}
    <div class="library-head"><div><small>WORKSPACE / PROJECTS</small><h1>Библиотека проектов</h1><p>Все доски хранятся локально на этом устройстве.</p></div><span>{projects.length.toString().padStart(2,"0")} ПРОЕКТА</span></div>
    <div class="project-grid">{#each projects as p,i}<article class="project-card"><button class="project-open" onclick={()=>openProject(p)}><div class="project-preview"><span>{(i+1).toString().padStart(2,"0")} / PROJECT</span><b>{p.title}</b><i></i><small>{p.items.length} ОБЪЕКТОВ</small></div><strong>{p.title}</strong><small>Изменён: {new Date(p.updatedAt).toLocaleDateString("ru-RU")}</small></button><button class="project-delete" aria-label={"Удалить "+p.title} title="Удалить проект" onclick={()=>deleteProject(p.id)}>×</button></article>{/each}<button class="new-project" onclick={createProject}><b>＋</b><strong>Создать новый</strong><small>Пустая доска</small></button></div>
   {:else if view==="board"}
    <div class="heading"><div><small>01 — CANVAS / OVERVIEW</small><input class="title" bind:value={title} aria-label="Название доски" maxlength="80"><div class="sub">{items.length.toString().padStart(2,"0")} ОБЪЕКТОВ <i></i> АВТОСОХРАНЕНИЕ ВКЛЮЧЕНО</div></div><div class="heading-right"><label class="search">⌕ <input bind:this={searchInput} aria-label="Найти на доске" bind:value={query} placeholder="Найти на доске"><kbd>CTRL K</kbd></label><button class="square" title="Импорт JSON" onclick={()=>fileInput?.click()}>↑</button><input bind:this={fileInput} class="hidden" type="file" accept=".json,application/json" onchange={importJson}></div></div>
    <div class="tools">{#each tools as t}<button class:chosen={tool===t.id} title={t.label} aria-label={t.label} onclick={()=>tool=t.id}>{t.glyph}</button>{/each}{#if tool==="draw"}<div class="drawing-controls" aria-label="Параметры рисования">{#each brushes as brush}<button class:brush-active={activeBrush===brush.id} title={brush.label} aria-label={"Кисть "+brush.label} onclick={()=>activeBrush=brush.id}>{brush.glyph}</button>{/each}<i class="palette-divider"></i>{#each DRAW_COLORS as color}<button class:color-active={activeDrawColor===color} style={"--draw-color:"+color} title={"Цвет "+color} aria-label={"Цвет "+color} onclick={()=>activeDrawColor=color}></button>{/each}</div>{/if}<i></i><span>{tools.find(t=>t.id===tool)?.label}</span><div class="grow"></div><button class="history-button" title="Отменить (Ctrl+Z)" aria-label="Отменить действие" disabled={undoStack.length===0} onclick={undo}>↶</button><button class="history-button" title="Повторить (Ctrl+Shift+Z)" aria-label="Повторить действие" disabled={redoStack.length===0} onclick={redo}>↷</button><button class="zoom" onclick={()=>zoomBy(-.1)}>−</button><b class="percent">{Math.round(zoom*100)}%</b><button class="zoom" onclick={()=>zoomBy(.1)}>＋</button><button class="resetzoom" onclick={resetView}>СБРОС</button></div>
    <div class="viewport" class:panning={isPanning||spaceHeld} bind:this={viewportEl} onwheel={canvasWheel} onpointerdown={place} onpointermove={drawMove} onpointerup={finishDraw} onpointercancel={cancelDraw} ondrop={onDrop} ondragover={onDragOver}><div class="stage" style={"transform-origin:0 0;transform:translate("+Math.round(-camX*zoom)+"px,"+Math.round(-camY*zoom)+"px) scale("+zoom+")"}><div class="board" bind:this={board} class:drawing={tool==="draw"} class:panning={isPanning||spaceHeld} role="application" aria-label="Холст доски"><div class="grid"></div><div class="watermark"><small>F2 / ∞</small><b>IDEAS<br>IN FORM.</b><i></i></div><div class="coords top">BOARD / {activeProjectId.slice(0,6).toUpperCase()}</div><div class="coords bottom">∞ × ∞ <i>•</i> INFINITE CANVAS</div>
     {#each shown.filter(item=>item.type!=="stroke") as item,n}
      <div class={"object "+item.type+(selectedId===item.id?" selected":"")} class:red={item.color==="#e52d3d"} style={"left:"+item.x+"px;top:"+item.y+"px;width:"+item.width+"px;height:"+item.height+"px;--tone:"+item.color} role="group" aria-label={kind(item.type)+": "+(item.type==="image"?"изображение":item.content)} onpointerdown={e=>startPointer(e,item,"drag")} onpointermove={move} onpointerup={stop} onpointercancel={stop}>
       {#if item.type==="image"}
        <img src={item.src} alt="Вставленное изображение" draggable="false" style="width:100%;height:100%;object-fit:contain;pointer-events:none;display:block;">
       {:else if item.type==="note"}<div class="meta"><i></i>NOTE / {(n+1).toString().padStart(2,"0")}<button class="note-menu-trigger" aria-label="Меню заметки" title="Настройки заметки" onclick={e=>{e.stopPropagation();noteMenuId=noteMenuId===item.id?null:item.id;}}>•••</button></div><textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit note-edit" aria-label="Текст заметки" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}} onwheel={e=>e.stopPropagation()}></textarea>{#if noteMenuId===item.id}<div class="note-menu" role="menu"><button role="menuitem" onclick={()=>{selectedId=item.id;noteMenuId=null;notify("Настройки заметки открыты в инспекторе");}}>Настройки заметки</button><button role="menuitem" onclick={()=>{const copy={...item,id:createId(),x:item.x+22,y:item.y+22};rememberUndo();items=[...items,copy];selectedId=copy.id;noteMenuId=null;}}>Дублировать</button><button role="menuitem" onclick={()=>{selectedId=item.id;remove();noteMenuId=null;}}>Удалить заметку</button></div>{/if}
       {:else if item.type==="text"}<textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit text-edit" aria-label="Заголовок" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea>
       {:else if item.type==="line"}<div class="line-inner"></div>
       {:else}<div class="meta">0{n+1} / {item.type==="para"?"FORM":"BLOCK"}</div><textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit shape-edit" aria-label="Текст фигуры" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea>{/if}
       {#if selectedId===item.id&&item.type!=="stroke"}<button class="resize-handle" aria-label="Изменить размер объекта" title="Потяните, чтобы изменить размер" onpointerdown={e=>startPointer(e,item,"resize")} onpointermove={move} onpointerup={stop} onpointercancel={stop}></button>{/if}
      </div>
     {/each}
     {#each shown.filter(item=>item.type==="stroke") as stroke}<svg class="stroke-layer" style={"left:"+stroke.x+"px;top:"+stroke.y+"px;width:"+stroke.width+"px;height:"+stroke.height+"px"} viewBox={"0 0 "+stroke.width+" "+stroke.height} aria-hidden="true"><path d={(stroke.points??[]).map((point,index)=>(index===0?"M ":"L ")+point.x+" "+point.y).join(" ")} fill="none" stroke={stroke.color} stroke-width={BRUSH_STYLES[stroke.brush??"pencil"].width} stroke-opacity={BRUSH_STYLES[stroke.brush??"pencil"].opacity} stroke-linecap="round" stroke-linejoin="round"/></svg>{/each}
     {#if drawing&&drawPoints.length>0}<svg class="drawing-preview" style="position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible" aria-hidden="true"><path d={drawPoints.map((point,index)=>(index===0?"M ":"L ")+point.x+" "+point.y).join(" ")} fill="none" stroke={activeDrawColor} stroke-width={BRUSH_STYLES[activeBrush].width} stroke-opacity={BRUSH_STYLES[activeBrush].opacity} stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
     {#if shown.length===0}<div class="no-results">Ничего не найдено.<small>Измените запрос поиска.</small></div>{/if}
    </div></div></div><footer class="foot"><span><i></i> ИЗМЕНЕНИЯ СОХРАНЯЮТСЯ АВТОМАТИЧЕСКИ</span><span>CANVAS <b>∞</b> | {Math.round(zoom*100)}% | X:{Math.round(camX)} Y:{Math.round(camY)}</span></footer>
    <input bind:this={imageInput} class="hidden" type="file" accept="image/*" onchange={onImageInput}>
   {/if}
  </main>
  {#if view==="board"}<aside class="right"><div class="inspector-head"><div><small>PROPERTIES / 02</small><h2>Инспектор</h2></div><b>＋</b></div>{#if selected}<div class="tag"><i></i>{kind(selected.type).toUpperCase()}<span>/{selected.id.slice(0,6).toUpperCase()}</span></div>{#if selected.type==="stroke"}<section><div class="section-title">ПАРАМЕТРЫ РИСУНКА <span>01</span></div><p class="stroke-info">{BRUSH_STYLES[selected.brush??"pencil"].label} · {(selected.points??[]).length} точек</p></section>{:else if selected.type==="image"}<section><div class="section-title">ИЗОБРАЖЕНИЕ <span>01</span></div><p class="stroke-info">{selected.naturalWidth??0} × {selected.naturalHeight??0} px</p></section>{:else}<section><div class="section-title">СОДЕРЖИМОЕ <span>01</span></div><label>Текст объекта<textarea rows="4" value={selected.content} oninput={e=>update("content",e.currentTarget.value)}></textarea></label></section>{/if}<section><div class="section-title">РАЗМЕР И ПОЗИЦИЯ <span>02</span></div><div class="fields"><label>X<input type="number" value={Math.round(selected.x)} oninput={e=>updateGeometry("x",Number(e.currentTarget.value))}></label><label>Y<input type="number" value={Math.round(selected.y)} oninput={e=>updateGeometry("y",Number(e.currentTarget.value))}></label><label>ШИРИНА<input type="number" min="40" value={Math.round(selected.width)} oninput={e=>updateGeometry("width",Number(e.currentTarget.value))}></label><label>ВЫСОТА<input type="number" min="40" value={Math.round(selected.height)} oninput={e=>updateGeometry("height",Number(e.currentTarget.value))}></label></div></section>{#if selected.type!=="image"}<section><div class="section-title">ЦВЕТ <span>03</span></div><div class="swatches">{#each (selected.type==="stroke"?DRAW_COLORS:COLORS) as color}<button class:swatch-on={selected.color===color} style={"--swatch:"+color} title={color} aria-label={"Цвет "+color} onclick={()=>update("color",color)}></button>{/each}</div></section>{/if}<div class="actions"><button onclick={duplicate}>Дублировать ＋</button><button class="delete" onclick={remove}>Удалить ×</button></div>{:else}<div class="empty"><div class="sample"><i></i><b></b><em></em></div><strong>Ничего не выбрано</strong><p>Выберите объект на холсте, чтобы изменить текст, размеры, положение и цвет.</p><p style="margin-top:12px;font-size:12px;opacity:.6">💡 Вставьте изображение из буфера (Ctrl+V) или перетащите файл на холст.</p></div>{/if}<div class="layers"><div class="section-title">СЛОИ <span>{items.filter(item=>item.type!=="stroke").length.toString().padStart(2,"0")}</span></div>{#each items.filter(item=>item.type!=="stroke").reverse() as item}<button class:layer-on={selectedId===item.id} onclick={()=>selectedId=item.id}><i class={"layer-icon "+item.type}></i><span>{item.type==="image"?"🖼 Изображение":(item.content.trim().split("\n")[0]||kind(item.type))}</span><small>{item.type.toUpperCase()}</small></button>{/each}</div></aside>{/if}
 </div>
 {#if help}<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-label="Горячие клавиши" tabindex="-1"><div class="dialog-top">WORKFLOW / SHORTCUTS <button onclick={()=>help=false}>×</button></div><h2>Работайте быстрее.</h2>{#each [["V","Выбор"],["B","Рисование"],["I","Изображение"],["N","Заметка"],["R","Прямоугольник"],["P","Параллелограмм"],["T","Текст"],["ПРОБЕЛ + Drag","Панорамирование"],["Ctrl + Колёсико","Масштаб"],["Ctrl + V","Вставить изображение"],["Перетаскивание файла","Вставить изображение"],["CTRL / CMD + Z","Отменить действие"],["CTRL / CMD + SHIFT + Z","Повторить действие"],["DEL","Удалить выбранное"],["ESC","Снять выделение"],["CTRL / CMD + S","Сохранить"]] as row}<div class="shortcut"><span>{row[1]}</span><kbd>{row[0]}</kbd></div>{/each}</div></div>{/if}{#if toast}<div class="toast">{toast}</div>{/if}
</div>
