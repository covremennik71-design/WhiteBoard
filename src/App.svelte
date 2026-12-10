<script lang="ts">
 import {onMount,untrack} from "svelte";
 import {invoke} from "@tauri-apps/api/core";
 import VaultExplorer from "./components/VaultExplorer.svelte";
 import {renderMarkdown} from "./lib/markdown";
 import {WIDTH,HEIGHT,COLORS,MAX_ITEMS,BRUSH_STYLES,createItem,createImageItem,createSticker,createStroke,eraseStrokes,createId,starter,validate,type BrushKind,type StrokePoint,type Item,type Kind,type StickerFileKind} from "./lib/board";
 import {keyboardAction,mouseButtonAction} from "./lib/shortcuts";
 import {loadImageAsset,saveImageAsset} from "./lib/image-store";
 type Tool="select"|"draw"|"erase"|Exclude<Kind,"stroke"|"image"|"sticker">;
 type StickerRequest={path:string;title:string;kind:StickerFileKind};
 type StickerPreview={state:"loading"|"ready"|"error";content?:string;asset?:string;message?:string};
 type Project={id:string;title:string;items:Item[];updatedAt:number};
 type RecentEntry={kind:"project"|"document";id:string;title:string;path?:string;subtitle?:string};
 type OpenRequest={path:string;token:number};
 const tools:{id:Tool;glyph:string;label:string}[]=[
  {id:"select",glyph:"↖",label:"Выбор"},{id:"draw",glyph:"✎",label:"Рисование"},{id:"erase",glyph:"⌫",label:"Ластик"},{id:"note",glyph:"▤",label:"Создать заметку"},{id:"text",glyph:"T",label:"Текст"},{id:"line",glyph:"／",label:"Линия"}
 ];
 const shapeOptions:{id:"rect"|"square"|"para"|"trapezoid"|"hexagon"|"octagon";label:string;glyph:string}[]=[
  {id:"rect",label:"Прямоугольник",glyph:"▰"},{id:"square",label:"Квадрат",glyph:"□"},{id:"para",label:"Параллелограмм",glyph:"▱"},{id:"trapezoid",label:"Трапеция",glyph:"⏢"},{id:"hexagon",label:"Шестиугольник",glyph:"⬡"},{id:"octagon",label:"Восьмиугольник",glyph:"⯄"}
 ];
 const DRAW_COLORS=["#202020","#858585","#ffffff","#e52d3d","#ed9ba6","#f2a65a","#f2d45c","#7fa887","#6f94d4"] as const;
 const brushes:{id:BrushKind;glyph:string;label:string}[]=[
  {id:"pencil",glyph:"／",label:"Карандаш"},{id:"marker",glyph:"━",label:"Маркер"},{id:"highlighter",glyph:"▰",label:"Текстовыделитель"}
 ];
 const STORAGE_PREFIX="whiteboardmbc";
 const LEGACY_STORAGE_PREFIX=["fall","muz2"].join("");
 function storageKey(name:string){return `${STORAGE_PREFIX}.${name}`;}
 function readStorage(name:string):string|null{
  try{
   const current=localStorage.getItem(storageKey(name));
   if(current!==null)return current;
   const legacy=localStorage.getItem(`${LEGACY_STORAGE_PREFIX}.${name}`);
   if(legacy!==null){try{localStorage.setItem(storageKey(name),legacy);}catch{/* Storage may be read-only. */}}
   return legacy;
  }catch{
   // A blocked WebView storage origin must not stop the whole Svelte app from mounting.
   return null;
  }
 }
 const key=storageKey("board.v1"),projectsKey=storageKey("projects.v1"),activeKey=storageKey("active-project");
 function load():Item[]{try{const raw=readStorage("board.v1");if(raw)return validate(JSON.parse(raw))??starter();}catch{}return starter();}
 function loadTitle():string{try{return (readStorage("title")||"Новая доска").slice(0,80);}catch{return "Новая доска";}}
 function loadProjects():Project[]{
  try{const raw=readStorage("projects.v1");if(raw){const parsed=JSON.parse(raw);if(Array.isArray(parsed)){const valid=parsed.filter((p:any)=>p&&typeof p.id==="string"&&typeof p.title==="string"&&validate(p.items));if(valid.length)return valid;}}}catch{}
  return [{id:createId(),title:loadTitle(),items:load(),updatedAt:Date.now()}];
 }
 const initialProjects=loadProjects();
 const storedActive=readStorage("active-project");
 const initialProject=initialProjects.find(p=>p.id===storedActive)??initialProjects[0];
 const recentKey=storageKey("recent-opened.v1");
 const MAX_CANVAS_IMAGES=4,MAX_IMAGE_FILE_BYTES=20*1024*1024,MAX_CANVAS_IMAGE_BYTES=8*1024*1024;
 function loadRecent():RecentEntry[]{try{const raw=readStorage("recent-opened.v1");const parsed=raw?JSON.parse(raw):[];return Array.isArray(parsed)?parsed.filter((v:any)=>v&&["project","document"].includes(v.kind)&&typeof v.id==="string"&&typeof v.title==="string").slice(0,8):[];}catch{return [];}}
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
 let brushSizes=$state<Record<BrushKind,number>>({pencil:BRUSH_STYLES.pencil.width,marker:BRUSH_STYLES.marker.width,highlighter:BRUSH_STYLES.highlighter.width});
 let activeDrawSize=$derived(brushSizes[activeBrush]),activeEraserSize=$state(24);
 let drawing=$state(false),erasing=$state(false),dropActive=$state(false),drawPointerId:number|null=null,drawPoints=$state<StrokePoint[]>([]),erasePoints=$state<StrokePoint[]>([]),eraserCursor=$state<StrokePoint|null>(null);
 let eraseChanged=false,eraseLimitNotified=false;
 let hoveredStickerId=$state<string|null>(null),stickerPreviewPosition=$state({x:16,y:16});
 let stickerPreviews=$state<Record<string,StickerPreview>>({});
 const stickerPreviewTasks=new Map<string,Promise<void>>();
 let view=$state<"board"|"library"|"vault">("board"),noteMenuId=$state<string|null>(null),shapeMenuOpen=$state(false),toast=$state(""),help=$state(false);
 let board=$state<HTMLDivElement>();
 let fileInput=$state<HTMLInputElement>();
 let imageInput=$state<HTMLInputElement>();
 let imageSources=$state<Record<string,string>>({});
 let hoveredSticker=$derived(items.find(i=>i.id===hoveredStickerId&&i.type==="sticker")??null);
 let hoveredStickerPreview=$derived(hoveredSticker?stickerPreviews[hoveredSticker.id]:undefined);
 const imageSourcePromises=new Map<string,Promise<string|null>>();
 const legacyImageMigrations=new Set<string>();
 let searchInput=$state<HTMLInputElement>();
 let pointer:{mode:"drag"|"resize";id:string;px:number;py:number;x:number;y:number;width:number;height:number;before:Item[];changed:boolean}|null=null;
 let timer:ReturnType<typeof setTimeout>|undefined;
 let shown=$derived(query.trim()?items.filter(i=>i.content.toLowerCase().includes(query.trim().toLowerCase())):items);
 $effect(()=>{
  const currentTitle=title,currentId=activeProjectId;
  // Stringify inside the effect so edits to nested note fields also trigger autosave.
  const serializedItems=JSON.stringify(items);
  untrack(()=>{
   const currentItems=JSON.parse(serializedItems) as Item[];
   const nextProjects=projects.map(p=>p.id===currentId?{...p,title:currentTitle,items:currentItems,updatedAt:Date.now()}:p);
   projects=nextProjects;
   try{localStorage.setItem(projectsKey,JSON.stringify(nextProjects));localStorage.setItem(activeKey,currentId);localStorage.setItem(key,serializedItems);localStorage.setItem(storageKey("title"),currentTitle);saved="Сохранено локально";}catch{saved="Ошибка сохранения";}
  });
 });
 $effect(()=>{
  const imageItems=items.filter(item=>item.type==="image");
  for(const image of imageItems){
   if(image.imageId){
    if(imageSources[image.id])continue;
    let sourcePromise=imageSourcePromises.get(image.imageId);
    if(!sourcePromise){
     sourcePromise=loadImageAsset(image.imageId).then(blob=>blob?URL.createObjectURL(blob):null).catch(error=>{
      imageSourcePromises.delete(image.imageId!);
      throw error;
     });
     imageSourcePromises.set(image.imageId,sourcePromise);
    }
    void sourcePromise.then(source=>{
     if(source&&items.some(item=>item.id===image.id)&&!imageSources[image.id])imageSources={...imageSources,[image.id]:source};
    }).catch(error=>notify(error instanceof Error?error.message:"Не удалось восстановить изображение"));
   }else if(image.imageData&&!legacyImageMigrations.has(image.id)){
    legacyImageMigrations.add(image.id);
    void (async()=>{
     const response=await fetch(image.imageData!);
     if(!response.ok)throw new Error("Не удалось перенести старое изображение");
     const blob=await response.blob();
     const imageId=await saveImageAsset(blob);
     const source=URL.createObjectURL(blob);
     imageSourcePromises.set(imageId,Promise.resolve(source));
     items=items.map(entry=>entry.id===image.id?{...entry,imageId,imageData:undefined}:entry);
     imageSources={...imageSources,[image.id]:source};
    })().catch(error=>notify(error instanceof Error?error.message:"Не удалось перенести старое изображение"));
   }
  }
 });
 onMount(()=>{
  const isEditingTarget=(target:EventTarget|null)=>target instanceof HTMLElement&&(["INPUT","TEXTAREA"].includes(target.tagName)||target.isContentEditable);
  const keys=(e:KeyboardEvent)=>{
   const action=keyboardAction(e);
   const editing=isEditingTarget(e.target);
   if(action==="save"){e.preventDefault();if(view!=="vault"&&!standaloneDoc)saveLocal();return;}
   if(action==="search"){e.preventDefault();searchInput?.focus();searchInput?.select();return;}
   if(action==="zoom-in"||action==="zoom-out"){e.preventDefault();zoomBy(action==="zoom-in" ? .08 : -.08);return;}
   if(action==="undo"||action==="redo"){
    if(!editing&&view==="board"&&!standaloneDoc){e.preventDefault();if(action==="undo")undo();else redo();}
    return;
   }
   if(editing)return;
   if(action==="delete")remove();
   else if(action?.startsWith("tool:"))tool=action.slice(5) as Tool;
   else if(action==="deselect"){tool="select";selectedId=null;noteMenuId=null;}
  };
  const mouseButtons=(e:PointerEvent)=>{
   if(e.pointerType!=="mouse")return;
   const action=mouseButtonAction(e.button);
   if(!action||view!=="board"||standaloneDoc||isEditingTarget(e.target))return;
   e.preventDefault();
   if(action==="undo")undo();else redo();
  };
  const blockAuxNavigation=(e:MouseEvent)=>{
   if(mouseButtonAction(e.button)&&view==="board"&&!standaloneDoc&&!isEditingTarget(e.target))e.preventDefault();
  };
  window.addEventListener("keydown",keys);
  window.addEventListener("paste",pasteImage);
  window.addEventListener("pointerdown",mouseButtons,true);
  window.addEventListener("auxclick",blockAuxNavigation,true);
  rememberRecent({kind:"project",id:activeProjectId,title});
  if(!window.__TAURI_INTERNALS__&&"serviceWorker" in navigator&&import.meta.env.PROD)navigator.serviceWorker.register("/sw.js").catch(()=>{});
  return()=>{window.removeEventListener("keydown",keys);window.removeEventListener("paste",pasteImage);window.removeEventListener("pointerdown",mouseButtons,true);window.removeEventListener("auxclick",blockAuxNavigation,true);if(timer)clearTimeout(timer);};
 });
 function stickerVaultRoot():string{try{return localStorage.getItem(storageKey("vault.root"))??localStorage.getItem(`${LEGACY_STORAGE_PREFIX}.vault.root`)??"";}catch{return "";}}
 async function showStickerPreview(item:Item,e:PointerEvent){
  if(item.type!=="sticker"||!item.filePath||!item.fileKind)return;
  hoveredStickerId=item.id;
  const popupWidth=360,popupHeight=300;
  stickerPreviewPosition={x:Math.max(12,Math.min(e.clientX+18,window.innerWidth-popupWidth-12)),y:Math.max(12,Math.min(e.clientY+18,window.innerHeight-popupHeight-12))};
  if(stickerPreviews[item.id]||stickerPreviewTasks.has(item.id))return;
  stickerPreviews={...stickerPreviews,[item.id]:{state:"loading"}};
  const task=(async()=>{
   try{
    if(!window.__TAURI_INTERNALS__)throw new Error("Предпросмотр доступен в настольной версии WhiteBoardMBC.");
    const root=stickerVaultRoot();
    if(!root)throw new Error("Корневое хранилище документов не выбрано.");
    const isAsset=item.fileKind==="image"||item.fileKind==="pdf";
    const data=await invoke<string>(isAsset?"vault_read_asset":"vault_read_file",{root,relativePath:item.filePath});
    stickerPreviews={...stickerPreviews,[item.id]:{state:"ready",...(isAsset?{asset:data}:{content:data})}};
   }catch(error){
    stickerPreviews={...stickerPreviews,[item.id]:{state:"error",message:error instanceof Error?error.message:String(error)}};
   }
  })();
  stickerPreviewTasks.set(item.id,task);
  await task;
  stickerPreviewTasks.delete(item.id);
 }
 function hideStickerPreview(item:Item){if(item.id===hoveredStickerId)hoveredStickerId=null;}
 function addDocumentSticker(entry:StickerRequest){
  if(items.length>=MAX_ITEMS){notify("Достигнут лимит объектов на доске");return;}
  const offset=(items.filter(item=>item.type==="sticker").length%6)*24;
  const sticker=createSticker(entry.path,entry.kind,entry.title,190+offset,170+offset);
  rememberUndo();items=[...items,sticker];selectedId=sticker.id;standaloneDoc=false;view="board";hoveredStickerId=null;
  notify("Стикер документа добавлен на холст");
 }
 function notify(s:string){toast=s;if(timer)clearTimeout(timer);timer=setTimeout(()=>toast="",2100);}
 function saveLocal(){try{const serializedItems=JSON.stringify(items);const currentItems=JSON.parse(serializedItems) as Item[];const nextProjects=projects.map(p=>p.id===activeProjectId?{...p,title,items:currentItems,updatedAt:Date.now()}:p);projects=nextProjects;localStorage.setItem(projectsKey,JSON.stringify(nextProjects));localStorage.setItem(activeKey,activeProjectId);localStorage.setItem(key,serializedItems);localStorage.setItem(storageKey("title"),title);notify("Проект сохранён на этом устройстве");}catch{notify("Не удалось сохранить проект");}}
 function kind(s:Kind){return ({note:"Заметка",rect:"Прямоугольник",para:"Параллелограмм",square:"Квадрат",trapezoid:"Трапеция",hexagon:"Шестиугольник",octagon:"Восьмиугольник",text:"Текст",line:"Линия",stroke:"Рисунок",image:"Изображение",sticker:"Стикер"})[s];}
 function cloneItems(source:Item[]):Item[]{return source.map(item=>({...item,...(item.points?{points:item.points.map(point=>({...point}))}:{})}));}
 function rememberUndo(snapshot:Item[]=items){const copy=cloneItems(snapshot);const last=undoStack[undoStack.length-1];if(last&&JSON.stringify(last)===JSON.stringify(copy))return;undoStack=[...undoStack.slice(-99),copy];redoStack=[];}
 function undo(){if(!undoStack.length)return;const previous=undoStack[undoStack.length-1];redoStack=[...redoStack,cloneItems(items)];undoStack=undoStack.slice(0,-1);items=cloneItems(previous);selectedId=null;}
 function redo(){if(!redoStack.length)return;const next=redoStack[redoStack.length-1];undoStack=[...undoStack,cloneItems(items)];redoStack=redoStack.slice(0,-1);items=cloneItems(next);selectedId=null;}
 function editContent(id:string,value:string){const current=items.find(item=>item.id===id);if(!current||current.content===value)return;rememberUndo();items=items.map(item=>item.id===id?{...item,content:value}:item);}
 function canvasPoint(e:PointerEvent):StrokePoint{const r=board!.getBoundingClientRect();const width=Math.max(1,r.width),height=Math.max(1,r.height);return {x:Math.max(0,Math.min(WIDTH,(e.clientX-r.left)*WIDTH/width)),y:Math.max(0,Math.min(HEIGHT,(e.clientY-r.top)*HEIGHT/height))};}
 function place(e:PointerEvent){
  if(!board||e.button!==0)return;
  const target=e.target instanceof Element?e.target:null;
  if(!target||!board.contains(target))return;
  // Pointer events from existing objects and their controls must never place a new item.
  if(target.closest(".object,button,input,textarea,select,a,[contenteditable=true]"))return;
  if(tool==="select"){selectedId=null;return;}if(tool==="draw"){e.preventDefault();drawing=true;drawPointerId=e.pointerId;drawPoints=[canvasPoint(e)];board.setPointerCapture(e.pointerId);selectedId=null;return;}if(tool==="erase"){e.preventDefault();erasing=true;eraseChanged=false;eraseLimitNotified=false;drawPointerId=e.pointerId;const start=canvasPoint(e);erasePoints=[start];eraserCursor=start;const initialErase=eraseStrokes(items,[start],activeEraserSize/2);if(initialErase.changed){if(initialErase.items.length>MAX_ITEMS){notify("Стирание остановлено: достигнут лимит объектов");eraseLimitNotified=true;}else{rememberUndo();eraseChanged=true;items=initialErase.items;}}board.setPointerCapture(e.pointerId);selectedId=null;return;}const point=canvasPoint(e);const i=createItem(tool,point.x-24,point.y-24);rememberUndo();items=[...items,i];selectedId=i.id;tool="select";}
 function appendDrawPoint(point:StrokePoint){const previous=drawPoints[drawPoints.length-1];if(!previous||Math.hypot(point.x-previous.x,point.y-previous.y)>=1.2){if(drawPoints.length<5000)drawPoints=[...drawPoints,point];}}
 function eraseTo(point:StrokePoint){
  const previous=erasePoints[erasePoints.length-1];
  eraserCursor=point;
  if(!previous){erasePoints=[point];return;}
  if(Math.hypot(point.x-previous.x,point.y-previous.y)<.35)return;
  const result=eraseStrokes(items,[previous,point],activeEraserSize/2);
  erasePoints=[point];
  if(!result.changed)return;
  if(result.items.length>MAX_ITEMS){if(!eraseLimitNotified){notify("Стирание остановлено: достигнут лимит объектов");eraseLimitNotified=true;}return;}
  if(!eraseChanged){rememberUndo();eraseChanged=true;}
  items=result.items;selectedId=null;
 }
 function drawMove(e:PointerEvent){if(!board)return;if(!drawing&&!erasing){if(tool==="erase"&&e.pointerType==="mouse")eraserCursor=canvasPoint(e);return;}if(drawPointerId!==e.pointerId)return;const p=canvasPoint(e);if(drawing)appendDrawPoint(p);else eraseTo(p);}
 function finishDraw(e:PointerEvent){if(drawPointerId!==e.pointerId)return;if(erasing){eraseTo(canvasPoint(e));erasing=false;drawPointerId=null;eraserCursor=null;erasePoints=[];if(eraseChanged)notify("Участки штрихов стёрты");eraseChanged=false;eraseLimitNotified=false;return;}if(!drawing)return;appendDrawPoint(canvasPoint(e));drawing=false;drawPointerId=null;const stroke=createStroke(drawPoints,activeDrawColor,activeBrush,activeDrawSize);drawPoints=[];if(!stroke)return;if(items.length>=MAX_ITEMS){notify("Достигнут лимит объектов на доске");return;}rememberUndo();items=[...items,stroke];selectedId=null;}
 function cancelDraw(e:PointerEvent){if(drawPointerId!==e.pointerId)return;drawing=false;erasing=false;drawPointerId=null;drawPoints=[];erasePoints=[];eraserCursor=null;eraseChanged=false;eraseLimitNotified=false;}
 function startPointer(e:PointerEvent,i:Item,mode:"drag"|"resize"){if(e.button!==0||tool==="draw")return;e.stopPropagation();selectedId=i.id;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);pointer={mode,id:i.id,px:e.clientX,py:e.clientY,x:i.x,y:i.y,width:i.width,height:i.height,before:cloneItems(items),changed:false};}
 function move(e:PointerEvent){if(!pointer)return;const p=pointer,dx=(e.clientX-p.px)/zoom,dy=(e.clientY-p.py)/zoom;if(!p.changed&&(Math.abs(dx)>.01||Math.abs(dy)>.01)){rememberUndo(p.before);pointer={...p,changed:true};}items=items.map(i=>{if(i.id!==p.id)return i;if(p.mode==="drag")return {...i,x:Math.max(0,Math.min(WIDTH-i.width,p.x+dx)),y:Math.max(0,Math.min(HEIGHT-i.height,p.y+dy))};if(i.type==="image"){const desired=Math.abs(dx)>=Math.abs(dy)?(p.width+dx)/p.width:(p.height+dy)/p.height;const scale=Math.max(.15,Math.min((WIDTH-p.x)/p.width,(HEIGHT-p.y)/p.height,desired));return {...i,width:p.width*scale,height:p.height*scale};}if(i.type==="square"){const size=Math.max(90,Math.min(WIDTH-p.x,HEIGHT-p.y,Math.max(p.width+dx,p.height+dy)));return {...i,width:size,height:size};}const width=Math.max(120,Math.min(WIDTH-p.x,p.width+dx)),height=Math.max(90,Math.min(HEIGHT-p.y,p.height+dy));return {...i,width,height};});}
 function stop(){pointer=null;}
 function update<K extends keyof Item>(k:K,v:Item[K]){if(!selectedId)return;const current=items.find(i=>i.id===selectedId);if(!current||current[k]===v)return;rememberUndo();items=items.map(i=>i.id===selectedId?{...i,[k]:v}:i);}
 function updateGeometry(k:"x"|"y"|"width"|"height",value:number){if(!selected||!Number.isFinite(value))return;if(k==="x")update("x",Math.max(0,Math.min(WIDTH-selected.width,value)));else if(k==="y")update("y",Math.max(0,Math.min(HEIGHT-selected.height,value)));else if(selected.type==="square"&&(k==="width"||k==="height")){const size=Math.max(90,Math.min(WIDTH-selected.x,HEIGHT-selected.y,value));rememberUndo();items=items.map(i=>i.id===selected.id?{...i,width:size,height:size}:i);}else if(k==="width")update("width",Math.max(120,Math.min(WIDTH-selected.x,value)));else update("height",Math.max(90,Math.min(HEIGHT-selected.y,value)));}
 function remove(){if(!selectedId)return;rememberUndo();items=items.filter(i=>i.id!==selectedId);selectedId=null;notify("Объект удалён");}
 function clearCanvas(){if(!items.length||!confirm("Полностью очистить текущий холст? Все объекты, изображения и рисунки будут удалены. Действие можно отменить."))return;rememberUndo();items=[];selectedId=null;noteMenuId=null;drawing=false;erasing=false;drawPoints=[];erasePoints=[];eraserCursor=null;notify("Холст полностью очищен");}
 function duplicate(){if(!selected)return;const copy={...selected,id:createId(),x:Math.min(WIDTH-selected.width,selected.x+26),y:Math.min(HEIGHT-selected.height,selected.y+26)};rememberUndo();items=[...items,copy];selectedId=copy.id;}
 function importJson(e:Event){const input=e.currentTarget as HTMLInputElement,file=input.files?.[0];if(!file)return;if(file.size>2*1024*1024){notify("Файл слишком большой (максимум 2 МБ)");input.value="";return;}const reader=new FileReader();reader.onload=()=>{try{const data=JSON.parse(String(reader.result)),parsed=validate(data?.items??data);if(!parsed)throw Error("invalid board");rememberUndo();items=parsed;if(typeof data?.title==="string")title=data.title.slice(0,80);selectedId=null;notify("Доска импортирована");}catch{notify("Некорректный JSON");}};reader.onerror=()=>notify("Не удалось прочитать файл");reader.readAsText(file);input.value="";}
 async function insertImageFile(file:File,position?:StrokePoint){
  const knownImageExtension=/\.(png|jpe?g|gif|webp|bmp|avif|tiff?)$/i.test(file.name);
  if(file.type&&!file.type.startsWith("image/")&&!knownImageExtension){notify("Можно добавить только изображение");return;}
  if(file.size>MAX_IMAGE_FILE_BYTES){notify("Изображение слишком большое: максимум 20 МБ");return;}
  if(items.filter(item=>item.type==="image").length>=MAX_CANVAS_IMAGES){notify("На одном холсте можно разместить до четырёх изображений");return;}
  if(items.length>=MAX_ITEMS){notify("Достигнут лимит объектов на доске");return;}
  let bitmap:ImageBitmap|undefined;
  try{
   bitmap=await createImageBitmap(file);
   const w=bitmap.width,h=bitmap.height,fit=Math.min(480/w,360/h);
   let scale=Math.min(1,1400/w,1100/h),imageBlob:Blob|null=null;
   for(let attempt=0;attempt<8;attempt++){
    const canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Не удалось подготовить изображение");
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    imageBlob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/webp",[.82,.74,.66,.58][Math.min(attempt,3)]));
    if(!imageBlob)throw new Error("Браузер не смог обработать изображение");
    if(imageBlob.size<=MAX_CANVAS_IMAGE_BYTES)break;
    scale*=.78;
   }
   bitmap.close();bitmap=undefined;
   if(!imageBlob||imageBlob.size>MAX_CANVAS_IMAGE_BYTES)throw new Error("Не удалось сжать изображение до допустимого размера");
   const imageId=await saveImageAsset(imageBlob);
   const width=w*fit,height=h*fit;
   const image=createImageItem(imageId,position?.x??Math.max(0,(WIDTH-width)/2),position?.y??Math.max(0,(HEIGHT-height)/2),width,height,file.name);
   const source=URL.createObjectURL(imageBlob);
   imageSourcePromises.set(imageId,Promise.resolve(source));
   imageSources={...imageSources,[image.id]:source};
   rememberUndo();items=[...items,image];selectedId=image.id;tool="select";notify("Изображение добавлено на холст");
  }catch(error){bitmap?.close();notify(error instanceof Error?error.message:"Не удалось открыть изображение");}
 }
 function chooseImage(){imageInput?.click();}
 function handleImageInput(event:Event){const input=event.currentTarget as HTMLInputElement;const file=input.files?.[0];if(file)void insertImageFile(file);input.value="";}
 function isImageFile(file:File){return file.type.startsWith("image/")||/\.(png|jpe?g|gif|webp|bmp|avif|tiff?)$/i.test(file.name);}
 function getTransferImage(files:FileList|null|undefined,items:DataTransferItemList|null|undefined):File|null{
  const fromFiles=Array.from(files??[]).find(isImageFile);
  if(fromFiles)return fromFiles;
  for(const item of Array.from(items??[])){
   if(item.kind!=="file")continue;
   const file=item.getAsFile();
   if(file&&(isImageFile(file)||!file.type))return file;
  }
  return null;
 }
 function handleCanvasDrop(event:DragEvent){
  event.preventDefault();dropActive=false;
  const file=getTransferImage(event.dataTransfer?.files,event.dataTransfer?.items);
  if(!file){notify("Перетащите на холст файл изображения");return;}
  void insertImageFile(file,canvasPoint(event as unknown as PointerEvent));
 }
 function pasteImage(event:ClipboardEvent){
  if(view!=="board"||standaloneDoc||!event.clipboardData)return;
  const image=getTransferImage(event.clipboardData.files,event.clipboardData.items);
  if(image){
   event.preventDefault();
   void insertImageFile(image);
   return;
  }
  // Some clipboard providers expose a copied image as HTML with an embedded data URL.
  const html=event.clipboardData.getData("text/html");
  const embedded=html.match(/<img\b[^>]*?src=["'](data:image\/(?:png|jpeg|webp|gif|bmp);base64,[a-z0-9+/=]+)["']/i)?.[1];
  if(embedded){
   event.preventDefault();
   void fetch(embedded).then(response=>response.blob()).then(blob=>insertImageFile(new File([blob],"clipboard-image",{type:blob.type}))).catch(()=>notify("Не удалось прочитать изображение из буфера"));
  }
 }
 function zoomBy(v:number){zoom=Math.max(.3,Math.min(1.8,Number((zoom+v).toFixed(2))));}
 function canvasWheel(e:WheelEvent){if(e.ctrlKey||e.metaKey){e.preventDefault();zoomBy(e.deltaY>0?-.06:.06);}}
 function createProject(){const p:Project={id:createId(),title:"Новый проект",items:[],updatedAt:Date.now()};projects=[...projects,p];activeProjectId=p.id;items=[];title=p.title;selectedId=null;undoStack=[];redoStack=[];view="board";rememberRecent({kind:"project",id:p.id,title:p.title});notify("Создан новый проект");}
 function openProject(p:Project){activeProjectId=p.id;items=[...p.items];title=p.title;selectedId=null;undoStack=[];redoStack=[];view="board";rememberRecent({kind:"project",id:p.id,title:p.title});}
 function deleteProject(id:string){if(projects.length===1){notify("Нельзя удалить единственный проект");return;}if(!confirm("Удалить этот проект и его содержимое?"))return;const rest=projects.filter(p=>p.id!==id);projects=rest;if(activeProjectId===id){activeProjectId=rest[0].id;items=[...rest[0].items];title=rest[0].title;selectedId=null;undoStack=[];redoStack=[];}notify("Проект удалён");}
</script>
<svelte:head><title>WhiteBoardMBC — Whiteboard</title><meta name="theme-color" content="#f7f7f5"/></svelte:head>
<div class="app">
 <header class="topbar"><div class="brand"><div class="mark">WB<i></i></div><div><b>WhiteBoard<span>MBC</span></b><small>VISUAL WORKSPACE</small></div></div><div class="crumb">ПРОСТРАНСТВО <b>/</b> {view==="library"?"БИБЛИОТЕКА":view==="vault"?"ДОКУМЕНТЫ":"WHITEBOARD"}</div><div class="grow"></div><div class="save" title="Автоматическое сохранение"><i></i>{saved}</div><button class="help" title="Горячие клавиши" aria-label="Горячие клавиши" onclick={()=>help=!help}>?</button></header>
 <div class="layout">
  <aside class="left"><div class="cap">WORKSPACE <span>01</span></div><button class:active={view==="library"} class="nav" onclick={()=>{standaloneDoc=false;view="library";selectedId=null;}}><i>01</i><b>▦</b>Библиотека</button><button class:active={view==="vault"} class="nav" onclick={()=>{standaloneDoc=false;view="vault";selectedId=null;}}><i>02</i><b>▤</b>Документы</button><div class="rule"></div><div class="recent-block"><div class="cap">НЕДАВНО ОТКРЫТЫЕ</div>{#if recentEntries.length}{#each recentEntries as entry}<button class="recent-item" title={entry.title} onclick={()=>openRecent(entry)}><i>{entry.kind==="project"?"▦":(entry.title.split(".").pop()??"DOC").slice(0,4).toUpperCase()}</i><span>{entry.title}<small>{entry.kind==="project"?"ПРОЕКТ":entry.subtitle??"ДОКУМЕНТ"}</small></span></button>{/each}{:else}<div class="recent-empty">Пока ничего не открыто</div>{/if}</div><div class="profile"><b>WB</b><span><strong>Локальное пространство</strong><small>Данные на этом устройстве</small></span></div></aside>
  <main class="center">
   <div class="vault-screen" hidden={view!=="vault"&&!standaloneDoc}><VaultExplorer onClose={()=>{standaloneDoc=false;view="board";}} onRecentlyOpened={rememberDocument} onAddSticker={addDocumentSticker} openRequest={vaultOpenRequest} standalone={standaloneDoc} onStandaloneChange={value=>standaloneDoc=value}/></div>
   {#if view==="library"}
    <div class="library-head"><div><small>WORKSPACE / PROJECTS</small><h1>Библиотека проектов</h1><p>Все доски хранятся локально на этом устройстве.</p></div><span>{projects.length.toString().padStart(2,"0")} ПРОЕКТА</span></div>
    <div class="project-grid">{#each projects as p,i}<article class="project-card"><button class="project-open" onclick={()=>openProject(p)}><div class="project-preview"><span>{(i+1).toString().padStart(2,"0")} / PROJECT</span><b>{p.title}</b><i></i><small>{p.items.length} ОБЪЕКТОВ</small></div><strong>{p.title}</strong><small>Изменён: {new Date(p.updatedAt).toLocaleDateString("ru-RU")}</small></button><button class="project-delete" aria-label={"Удалить "+p.title} title="Удалить проект" onclick={()=>deleteProject(p.id)}>×</button></article>{/each}<button class="new-project" onclick={createProject}><b>＋</b><strong>Создать новый</strong><small>Пустая доска</small></button></div>
   {:else if view==="board"}
    <div class="heading"><div><small>01 — CANVAS / OVERVIEW</small><input class="title" bind:value={title} aria-label="Название доски" maxlength="80"><div class="sub">{items.length.toString().padStart(2,"0")} ОБЪЕКТОВ <i></i> АВТОСОХРАНЕНИЕ ВКЛЮЧЕНО</div></div><div class="heading-right"><label class="search">⌕ <input bind:this={searchInput} aria-label="Найти на доске" bind:value={query} placeholder="Найти на доске"><kbd>CTRL K</kbd></label><button class="square" title="Импорт JSON" onclick={()=>fileInput?.click()}>↑</button><input bind:this={fileInput} class="hidden" type="file" accept=".json,application/json" onchange={importJson}><input bind:this={imageInput} class="hidden" type="file" accept="image/*" aria-label="Выбрать изображение" onchange={handleImageInput}></div></div>
    <div class="tools">{#each tools as t}<button class:chosen={tool===t.id} title={t.id==="note"?"ЛКМ — заметка · ПКМ — фигуры":t.label} aria-label={t.label} oncontextmenu={e=>{if(t.id==="note"){e.preventDefault();shapeMenuOpen=!shapeMenuOpen;}}} onclick={()=>{tool=t.id;shapeMenuOpen=false;}}>{t.glyph}</button>{/each}{#if shapeMenuOpen}<div class="shape-menu" role="menu" aria-label="Создать фигуру">{#each shapeOptions as shape}<button role="menuitem" onclick={()=>{tool=shape.id;shapeMenuOpen=false;selectedId=null;notify("Выбрана фигура: "+shape.label);}}><span>{shape.glyph}</span>{shape.label}</button>{/each}</div>{/if}{#if tool==="draw"}<div class="drawing-controls" aria-label="Параметры рисования">{#each brushes as brush}<button class:brush-active={activeBrush===brush.id} title={brush.label} aria-label={"Кисть "+brush.label} onclick={()=>activeBrush=brush.id}>{brush.glyph}</button>{/each}<i class="palette-divider"></i><label class="size-control"><span>ТОЛЩИНА КИСТИ</span><input type="range" min="0.5" max="40" step="0.5" aria-label="Размер кисти" value={activeDrawSize} oninput={e=>brushSizes[activeBrush]=Number(e.currentTarget.value)}><b>{Number(activeDrawSize).toFixed(1)} px</b></label><i class="palette-divider"></i>{#each DRAW_COLORS as color}<button class:color-active={activeDrawColor===color} style={"--draw-color:"+color} title={"Цвет "+color} aria-label={"Цвет "+color} onclick={()=>activeDrawColor=color}></button>{/each}</div>{:else if tool==="erase"}<div class="drawing-controls" aria-label="Параметры ластика"><label class="size-control"><span>РАЗМЕР ЛАСТИКА</span><input type="range" min="4" max="120" step="1" aria-label="Размер ластика" bind:value={activeEraserSize}><b>{activeEraserSize} px</b></label></div>{/if}<i></i><span>{tools.find(t=>t.id===tool)?.label}</span><div class="grow"></div><button class="image-insert-button" title="Добавить изображение" aria-label="Добавить изображение" onclick={chooseImage}>▧</button><button class="clear-button" title="Полностью очистить холст" aria-label="Полностью очистить холст" disabled={items.length===0} onclick={clearCanvas}>⌫ <span>Очистить</span></button><button class="history-button" title="Отменить (Ctrl+Z / Mouse 5)" aria-label="Отменить действие" disabled={undoStack.length===0} onclick={undo}>↶</button><button class="history-button" title="Повторить (Ctrl+Shift+Z / Mouse 6)" aria-label="Повторить действие" disabled={redoStack.length===0} onclick={redo}>↷</button><button class="zoom" onclick={()=>zoomBy(-.1)}>−</button><b class="percent">{Math.round(zoom*100)}%</b><button class="zoom" onclick={()=>zoomBy(.1)}>＋</button><button class="resetzoom" onclick={()=>zoom=.82}>СБРОС</button></div>
    <div class="viewport" onwheel={canvasWheel}><div class="stage" style={"width:"+(WIDTH*zoom)+"px;height:"+(HEIGHT*zoom)+"px"}><div class="board" class:drawing={tool==="draw"} class:erasing={tool==="erase"} class:drop-ready={dropActive} role="application" aria-label="Холст доски" bind:this={board} style={"width:"+WIDTH+"px;height:"+HEIGHT+"px;transform:scale("+zoom+")"} onpointerdown={place} onpointermove={drawMove} onpointerup={finishDraw} onpointercancel={cancelDraw} ondragover={e=>{e.preventDefault();dropActive=true;}} ondragleave={()=>dropActive=false} ondrop={handleCanvasDrop}><div class="grid"></div><div class="watermark"><small>F2 / 26</small><b>IDEAS<br>IN FORM.</b><i></i></div><div class="coords top">BOARD / {activeProjectId.slice(0,6).toUpperCase()}</div><div class="coords bottom">1600 × 1040 PX <i>•</i> LOCAL CANVAS</div>
     {#each shown.filter(item=>item.type!=="stroke") as item,n}
      <div class={"object "+item.type+(selectedId===item.id?" selected":"")} class:red={item.color==="#e52d3d"} style={"left:"+item.x+"px;top:"+item.y+"px;width:"+item.width+"px;height:"+item.height+"px;--tone:"+item.color} role="group" aria-label={kind(item.type)+": "+item.content} onpointerdown={e=>startPointer(e,item,"drag")} onpointermove={move} onpointerup={stop} onpointercancel={stop} onpointerenter={e=>{if(item.type==="sticker")void showStickerPreview(item,e);}} onpointerleave={()=>hideStickerPreview(item)}>
       {#if item.type==="sticker"}<div class="sticker-card"><div class="sticker-card-top"><i>{item.fileKind?.toUpperCase()??"FILE"}</i><span>DOCUMENT / LINK</span></div><strong>{item.content}</strong><small>{item.filePath}</small><div class="sticker-card-hint">НАВЕДИТЕ ДЛЯ ПРОСМОТРА</div></div>
       {:else if item.type==="note"}<div class="meta"><i></i>NOTE / {(n+1).toString().padStart(2,"0")}<button class="note-menu-trigger" aria-label="Меню заметки" title="Настройки заметки" onclick={e=>{e.stopPropagation();noteMenuId=noteMenuId===item.id?null:item.id;}}>•••</button></div><textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit note-edit" aria-label="Текст заметки" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}} onwheel={e=>e.stopPropagation()}></textarea>{#if noteMenuId===item.id}<div class="note-menu" role="menu"><button role="menuitem" onclick={()=>{selectedId=item.id;noteMenuId=null;notify("Настройки заметки открыты в инспекторе");}}>Настройки заметки</button><button role="menuitem" onclick={()=>{const copy={...item,id:createId(),x:Math.min(WIDTH-item.width,item.x+22),y:Math.min(HEIGHT-item.height,item.y+22)};rememberUndo();items=[...items,copy];selectedId=copy.id;noteMenuId=null;}}>Дублировать</button><button role="menuitem" onclick={()=>{selectedId=item.id;remove();noteMenuId=null;}}>Удалить заметку</button></div>{/if}
       {:else if item.type==="image"}{#if imageSources[item.id]||item.imageData}<img class="canvas-image" src={imageSources[item.id]??item.imageData??""} alt={item.content||"Изображение на холсте"} draggable="false" onerror={()=>notify("Не удалось отобразить изображение: "+item.content)}/>{:else}<div class="image-loading" role="status">Загрузка изображения…</div>{/if}
       {:else if item.type==="text"}<textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit text-edit" aria-label="Заголовок" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea>
       {:else if item.type==="line"}<div class="line-inner"></div>
       {:else}<div class="meta">0{n+1} / {item.type==="para"?"FORM":"BLOCK"}</div><textarea value={item.content} oninput={e=>editContent(item.id,e.currentTarget.value)} class="edit shape-edit" aria-label="Текст фигуры" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea>{/if}
       {#if selectedId===item.id&&item.type!=="stroke"}<button class="resize-handle" aria-label="Изменить размер объекта" title="Потяните, чтобы изменить размер" onpointerdown={e=>startPointer(e,item,"resize")} onpointermove={move} onpointerup={stop} onpointercancel={stop}></button>{/if}
      </div>
     {/each}
     {#each shown.filter(item=>item.type==="stroke") as stroke}<svg class="stroke-layer" style={"left:"+stroke.x+"px;top:"+stroke.y+"px;width:"+stroke.width+"px;height:"+stroke.height+"px"} viewBox={"0 0 "+stroke.width+" "+stroke.height} aria-hidden="true"><path d={(stroke.points??[]).map((point,index)=>(index===0?"M ":"L ")+point.x+" "+point.y).join(" ")} fill="none" stroke={stroke.color} stroke-width={stroke.strokeWidth??BRUSH_STYLES[stroke.brush??"pencil"].width} stroke-opacity={BRUSH_STYLES[stroke.brush??"pencil"].opacity} stroke-linecap="round" stroke-linejoin="round"/></svg>{/each}
     {#if drawing&&drawPoints.length>0}<svg class="drawing-preview" viewBox={"0 0 "+WIDTH+" "+HEIGHT} aria-hidden="true"><path d={drawPoints.map((point,index)=>(index===0?"M ":"L ")+point.x+" "+point.y).join(" ")} fill="none" stroke={activeDrawColor} stroke-width={activeDrawSize} stroke-opacity={BRUSH_STYLES[activeBrush].opacity} stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
     {#if tool==="erase"&&eraserCursor}<svg class="eraser-preview" viewBox={"0 0 "+WIDTH+" "+HEIGHT} aria-hidden="true"><circle cx={eraserCursor.x} cy={eraserCursor.y} r={activeEraserSize/2}/></svg>{/if}
     {#if shown.length===0}<div class="no-results">Ничего не найдено.<small>Измените запрос поиска.</small></div>{/if}
    </div></div></div>{#if hoveredSticker}<div class="sticker-hover-preview" style={"left:"+stickerPreviewPosition.x+"px;top:"+stickerPreviewPosition.y+"px"} role="tooltip"><div class="sticker-hover-head"><span>{hoveredSticker.fileKind?.toUpperCase()??"FILE"}</span><strong>{hoveredSticker.content}</strong></div>{#if hoveredStickerPreview?.state==="loading"}<div class="sticker-preview-status">Загрузка файла…</div>{:else if hoveredStickerPreview?.state==="error"}<div class="sticker-preview-status error">{hoveredStickerPreview.message}</div>{:else if hoveredStickerPreview?.state==="ready"}{#if hoveredSticker.fileKind==="image"}<div class="sticker-preview-asset"><img src={hoveredStickerPreview.asset??""} alt={"Предпросмотр "+hoveredSticker.content}/></div>{:else if hoveredSticker.fileKind==="pdf"}<iframe class="sticker-preview-pdf" src={hoveredStickerPreview.asset??""} title={"Предпросмотр "+hoveredSticker.content}></iframe>{:else if hoveredSticker.fileKind==="markdown"}<div class="sticker-preview-markdown markdown-preview">{@html renderMarkdown((hoveredStickerPreview.content??"").slice(0,7000))}</div>{:else}<pre class="sticker-preview-text">{(hoveredStickerPreview.content??"").slice(0,1800)}</pre>{/if}{/if}</div>{/if}<footer class="foot"><span><i></i> ИЗМЕНЕНИЯ СОХРАНЯЮТСЯ АВТОМАТИЧЕСКИ</span><span>CANVAS <b>01</b>　|　{Math.round(zoom*100)}%</span></footer>
   {/if}
  </main>
  {#if view==="board"}<aside class="right"><div class="inspector-head"><div><small>PROPERTIES / 02</small><h2>Инспектор</h2></div><b>＋</b></div>{#if selected}<div class="tag"><i></i>{kind(selected.type).toUpperCase()}<span>/{selected.id.slice(0,6).toUpperCase()}</span></div>{#if selected.type==="stroke"}<section><div class="section-title">ПАРАМЕТРЫ РИСУНКА <span>01</span></div><p class="stroke-info">{BRUSH_STYLES[selected.brush??"pencil"].label} · {(selected.points??[]).length} точек</p></section>{:else}<section><div class="section-title">СОДЕРЖИМОЕ <span>01</span></div><label>Текст объекта<textarea rows="4" value={selected.content} oninput={e=>update("content",e.currentTarget.value)}></textarea></label></section><section><div class="section-title">РАЗМЕР И ПОЗИЦИЯ <span>02</span></div><div class="fields"><label>X<input type="number" value={Math.round(selected.x)} oninput={e=>updateGeometry("x",Number(e.currentTarget.value))}></label><label>Y<input type="number" value={Math.round(selected.y)} oninput={e=>updateGeometry("y",Number(e.currentTarget.value))}></label><label>ШИРИНА<input type="number" min="120" value={Math.round(selected.width)} oninput={e=>updateGeometry("width",Number(e.currentTarget.value))}></label><label>ВЫСОТА<input type="number" min="90" value={Math.round(selected.height)} oninput={e=>updateGeometry("height",Number(e.currentTarget.value))}></label></div></section>{/if}<section><div class="section-title">ЦВЕТ <span>03</span></div><div class="swatches">{#each (selected.type==="stroke"?DRAW_COLORS:COLORS) as color}<button class:swatch-on={selected.color===color} style={"--swatch:"+color} title={color} aria-label={"Цвет "+color} onclick={()=>update("color",color)}></button>{/each}</div></section><div class="actions"><button onclick={duplicate}>Дублировать ＋</button><button class="delete" onclick={remove}>Удалить ×</button></div>{:else}<div class="empty"><div class="sample"><i></i><b></b><em></em></div><strong>Ничего не выбрано</strong><p>Выберите объект на холсте, чтобы изменить текст, размеры, положение и цвет.</p></div>{/if}<div class="layers"><div class="section-title">СЛОИ <span>{items.filter(item=>item.type!=="stroke").length.toString().padStart(2,"0")}</span></div>{#each items.filter(item=>item.type!=="stroke").reverse() as item}<button class:layer-on={selectedId===item.id} onclick={()=>selectedId=item.id}><i class={"layer-icon "+item.type}></i><span>{item.content.trim().split("\n")[0]||kind(item.type)}</span><small>{item.type.toUpperCase()}</small></button>{/each}</div></aside>{/if}
 </div>
 {#if help}<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-label="Горячие клавиши" tabindex="-1"><div class="dialog-top">WORKFLOW / SHORTCUTS <button onclick={()=>help=false}>×</button></div><h2>Работайте быстрее.</h2><p class="shortcut-hint">Буквенные клавиши определяются по физической позиции — раскладка не важна.</p>{#each [["V","Выбор"],["B","Рисование"],["E","Ластик"],["N","Заметка"],["ПКМ ПО ЗАМЕТКЕ","Меню фигур"],["T","Текст"],["L","Линия"],["CTRL / CMD + Z","Отменить действие"],["CTRL / CMD + SHIFT + Z","Повторить действие"],["MOUSE 5 / X1","Отменить действие"],["MOUSE 6 / X2","Повторить действие"],["DEL","Удалить выбранное"],["ESC","Снять выделение"],["CTRL / CMD + S","Сохранить"],["CTRL / CMD + K","Поиск по доске"],["CTRL / CMD + = / −","Масштаб холста"]] as row}<div class="shortcut"><span>{row[1]}</span><kbd>{row[0]}</kbd></div>{/each}</div></div>{/if}{#if toast}<div class="toast">{toast}</div>{/if}
</div>