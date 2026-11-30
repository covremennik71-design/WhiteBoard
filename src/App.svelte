<script lang="ts">
 import {onMount} from "svelte";
 import {WIDTH,HEIGHT,COLORS,createItem,starter,validate,toSvg,type Item,type Kind} from "./lib/board";
 type Tool="select"|Kind;
 const tools:{id:Tool;glyph:string;label:string}[]=[
  {id:"select",glyph:"↖",label:"Выбор"},{id:"note",glyph:"▤",label:"Заметка"},{id:"rect",glyph:"▰",label:"Прямоугольник"},{id:"para",glyph:"▱",label:"Параллелограмм"},{id:"text",glyph:"T",label:"Текст"},{id:"line",glyph:"／",label:"Линия"}
 ];
 const key="fallmuz2.board.v1";
 const titleKey="fallmuz2.title";
 function load():Item[]{try{const raw=localStorage.getItem(key);if(raw)return validate(JSON.parse(raw))??starter();}catch{}return starter();}
 function loadTitle():string{try{return (localStorage.getItem(titleKey)||"Новая доска").slice(0,80);}catch{return "Новая доска";}}
 let items=$state<Item[]>(load());
 let title=$state(loadTitle());
 let selectedId=$state<string|null>(null);
 let selected=$derived(items.find(i=>i.id===selectedId)??null);
 let tool=$state<Tool>("select");
 let zoom=$state(.82);
 let query=$state("");
 let saved=$state("Сохранено локально");
 let help=$state(false);
 let toast=$state("");
 let board:HTMLDivElement;
 let fileInput:HTMLInputElement;
 let searchInput:HTMLInputElement;
 let dragging:{id:string;px:number;py:number;x:number;y:number}|null=null;
 let timer:ReturnType<typeof setTimeout>|undefined;
 let shown=$derived(query.trim()?items.filter(i=>i.content.toLowerCase().includes(query.trim().toLowerCase())):items);
 $effect(()=>{try{localStorage.setItem(key,JSON.stringify(items));localStorage.setItem("fallmuz2.title",title);saved="Сохранено локально";}catch{saved="Ошибка сохранения";}});
 onMount(()=>{
  const keys=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();searchInput?.focus();searchInput?.select();return;}const editing=e.target instanceof HTMLElement&&["INPUT","TEXTAREA"].includes(e.target.tagName);if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();notify("Доска уже сохранена");return;}if(editing)return;if(e.key==="Delete"||e.key==="Backspace")remove();else if(["v","n","r","p","t"].includes(e.key.toLowerCase()))tool=({v:"select",n:"note",r:"rect",p:"para",t:"text"} as Record<string,Tool>)[e.key.toLowerCase()];else if(e.key==="Escape"){tool="select";selectedId=null;}};
  window.addEventListener("keydown",keys);
  if(!window.__TAURI_INTERNALS__&&"serviceWorker" in navigator&&import.meta.env.PROD)navigator.serviceWorker.register("/sw.js").catch(()=>{});
  return()=>{window.removeEventListener("keydown",keys);if(timer)clearTimeout(timer);};
 });
 function notify(s:string){toast=s;if(timer)clearTimeout(timer);timer=setTimeout(()=>toast="",2100);}
 function kind(s:Kind){return ({note:"Заметка",rect:"Прямоугольник",para:"Параллелограмм",text:"Текст",line:"Линия"})[s];}
 function place(e:PointerEvent){if(e.target!==board)return;if(tool==="select"){selectedId=null;return;}const r=board.getBoundingClientRect();const i=createItem(tool,(e.clientX-r.left)/zoom-24,(e.clientY-r.top)/zoom-24);items=[...items,i];selectedId=i.id;tool="select";}
 function startDrag(e:PointerEvent,i:Item){if(e.button!==0||tool!=="select")return;e.stopPropagation();selectedId=i.id;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);dragging={id:i.id,px:e.clientX,py:e.clientY,x:i.x,y:i.y};}
 function move(e:PointerEvent){if(!dragging)return;const i=items.find(v=>v.id===dragging?.id);if(!i)return;const x=Math.max(0,Math.min(WIDTH-i.width,dragging.x+(e.clientX-dragging.px)/zoom));const y=Math.max(0,Math.min(HEIGHT-i.height,dragging.y+(e.clientY-dragging.py)/zoom));items=items.map(v=>v.id===dragging?.id?{...v,x,y}:v);}
 function stop(){dragging=null;}
 function update<K extends keyof Item>(k:K,v:Item[K]){if(selectedId)items=items.map(i=>i.id===selectedId?{...i,[k]:v}:i);}
 function updateGeometry(k:"x"|"y"|"width"|"height",value:number){
  if(!selected||!Number.isFinite(value))return;
  if(k==="x")update("x",Math.max(0,Math.min(WIDTH-selected.width,value)));
  else if(k==="y")update("y",Math.max(0,Math.min(HEIGHT-selected.height,value)));
  else if(k==="width"){const width=Math.max(2,Math.min(WIDTH-selected.x,value));update("width",width);}
  else update("height",Math.max(2,Math.min(HEIGHT-selected.y,value)));
 }
 function remove(){if(!selectedId)return;items=items.filter(i=>i.id!==selectedId);selectedId=null;notify("Объект удалён");}
 function duplicate(){if(!selected)return;const copy={...selected,id:globalThis.crypto?.randomUUID?.()??("copy-"+Date.now()),x:Math.min(WIDTH-selected.width,selected.x+26),y:Math.min(HEIGHT-selected.height,selected.y+26)};items=[...items,copy];selectedId=copy.id;}
 function saveFile(name:string,data:string,type:string){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function exportJson(){saveFile("fallmuz2-board.json",JSON.stringify({version:1,title,items},null,2),"application/json");notify("JSON подготовлен");}
 function exportSvg(){saveFile("fallmuz2-board.svg",toSvg(items),"image/svg+xml");notify("SVG подготовлен");}
 function importJson(e:Event){
  const input=e.currentTarget as HTMLInputElement;
  const file=input.files?.[0];
  if(!file)return;
  if(file.size>2*1024*1024){notify("Файл слишком большой (максимум 2 МБ)");input.value="";return;}
  const reader=new FileReader();
  reader.onload=()=>{
   try{
    const data=JSON.parse(String(reader.result));
    const parsed=validate(data?.items??data);
    if(!parsed)throw Error("invalid board");
    items=parsed;
    if(data&&typeof data.title==="string")title=data.title.slice(0,80);
    selectedId=null;
    notify("Доска импортирована");
   }catch{notify("Некорректный JSON");}
  };
  reader.onerror=()=>notify("Не удалось прочитать файл");
  reader.readAsText(file);
  input.value="";
 }
 function reset(){if(!confirm("Восстановить пример? Текущие объекты будут заменены."))return;items=starter();title="Новая доска";selectedId=null;}
 function zoomBy(v:number){zoom=Math.max(.45,Math.min(1.25,Number((zoom+v).toFixed(2))));}
</script>

<svelte:head><title>fallmuz2 — Whiteboard</title><meta name="theme-color" content="#f7f7f5"/></svelte:head>
<div class="app">
 <header class="topbar">
  <div class="brand"><div class="mark">f<i></i></div><div><b>fallmuz<span>2</span></b><small>VISUAL WORKSPACE</small></div></div>
  <div class="crumb">ПРОСТРАНСТВО <b>/</b> WHITEBOARD</div><div class="grow"></div>
  <div class="save"><i></i>{saved}</div><button class="help" title="Горячие клавиши" aria-label="Горячие клавиши" onclick={()=>help=!help}>?</button><button class="export" onclick={exportJson}>↓ &nbsp; Экспорт JSON</button>
 </header>
 <div class="layout">
  <aside class="left">
   <div class="cap">WORKSPACE <span>01</span></div>
   <div class="nav active"><i>01</i><b>▧</b>Доска</div><div class="nav"><i>02</i><b>▦</b>Библиотека</div><div class="nav"><i>03</i><b>▤</b>Архив</div>
   <div class="rule"></div><div class="cap">ТЕКУЩИЙ ПРОЕКТ</div>
   <div class="cover"><small>F / 02</small><strong>MAKE<br>IT <em>clear.</em></strong><i></i><footer>WHITEBOARD <span>2026</span></footer></div>
   <div class="project"><i></i> АКТИВНАЯ ДОСКА</div>
   <div class="rule"></div><div class="cap">БЫСТРОЕ ДЕЙСТВИЕ</div>
   <button class="quick" onclick={()=>{tool="note";notify("Кликните по холсту для заметки");}}>＋ &nbsp; Новая заметка</button><button class="quick" onclick={exportSvg}>↗ &nbsp; Экспорт SVG</button>
   <div class="profile"><b>F2</b><span><strong>Локальное пространство</strong><small>Данные на этом устройстве</small></span></div>
  </aside>

  <main class="center">
   <div class="heading"><div><small>01 — CANVAS / OVERVIEW</small><input class="title" bind:value={title} aria-label="Название доски" maxlength="80"><div class="sub">{items.length.toString().padStart(2,"0")} ОБЪЕКТОВ <i></i> ОБНОВЛЕНО ТОЛЬКО ЧТО</div></div>
    <div class="heading-right"><label class="search">⌕ <input bind:this={searchInput} aria-label="Найти на доске" bind:value={query} placeholder="Найти на доске"><kbd>CTRL K</kbd></label><button class="square" title="Импорт JSON" onclick={()=>fileInput.click()}>↑</button><input bind:this={fileInput} class="hidden" type="file" accept=".json,application/json" onchange={importJson}></div>
   </div>
   <div class="tools">{#each tools as t}<button class:chosen={tool===t.id} title={t.label} aria-label={t.label} onclick={()=>tool=t.id}>{t.glyph}</button>{/each}<i></i><span>{tools.find(t=>t.id===tool)?.label}</span><div class="grow"></div><button class="zoom" onclick={()=>zoomBy(-.1)}>−</button><b class="percent">{Math.round(zoom*100)}%</b><button class="zoom" onclick={()=>zoomBy(.1)}>＋</button><button class="resetzoom" onclick={()=>zoom=.82}>СБРОС</button></div>
   <div class="viewport"><div class="stage" style={"width:"+(WIDTH*zoom)+"px;height:"+(HEIGHT*zoom)+"px"}><div class="board" role="application" aria-label="Холст доски" bind:this={board} style={"width:"+WIDTH+"px;height:"+HEIGHT+"px;transform:scale("+zoom+")"} onpointerdown={place}>
    <div class="grid"></div><div class="watermark"><small>F2 / 26</small><b>IDEAS<br>IN FORM.</b><i></i></div><div class="coords top">FALLMUZ2 / BOARD 001</div><div class="coords bottom">1600 × 1040 PX <i>•</i> LOCAL CANVAS</div>
    {#each shown as item,n}
     <div class={"object "+item.type+(selectedId===item.id?" selected":"")} class:red={item.color==="#e52d3d"} style={"left:"+item.x+"px;top:"+item.y+"px;width:"+item.width+"px;height:"+item.height+"px;--tone:"+item.color} role="group" aria-label={kind(item.type)+": "+item.content} onpointerdown={e=>startDrag(e,item)} onpointermove={move} onpointerup={stop} onpointercancel={stop}>
      {#if item.type==="note"}<div class="meta"><i></i>NOTE / {(n+1).toString().padStart(2,"0")} <span>•••</span></div><textarea bind:value={item.content} class="edit note-edit" aria-label="Текст заметки" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea><small class="bottommeta">FALLMUZ2 <span>↗</span></small>
      {:else if item.type==="text"}<textarea bind:value={item.content} class="edit text-edit" aria-label="Заголовок" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea>
      {:else if item.type==="line"}<div class="line-inner"></div>
      {:else}<div class="meta">0{n+1} / {item.type==="para"?"FORM":"BLOCK"} <span>↗</span></div><textarea bind:value={item.content} class="edit shape-edit" aria-label="Текст фигуры" onpointerdown={e=>{e.stopPropagation();selectedId=item.id;}}></textarea><small class="bottommeta">F / 02</small>{/if}
      {#if selectedId===item.id}<i class="handle tl"></i><i class="handle br"></i>{/if}
     </div>
    {/each}
    {#if shown.length===0}<div class="no-results">Ничего не найдено.<small>Измените запрос поиска.</small></div>{/if}
   </div></div></div>
   <footer class="foot"><span><i></i> ИЗМЕНЕНИЯ СОХРАНЯЮТСЯ АВТОМАТИЧЕСКИ</span><span>CANVAS <b>01</b>　|　{Math.round(zoom*100)}%</span></footer>
  </main>

  <aside class="right">
   <div class="inspector-head"><div><small>PROPERTIES / 02</small><h2>Инспектор</h2></div><b>＋</b></div>
   {#if selected}
    <div class="tag"><i></i>{kind(selected.type).toUpperCase()}<span>/{selected.id.slice(0,6).toUpperCase()}</span></div>
    <section><div class="section-title">СОДЕРЖИМОЕ <span>01</span></div><label>Текст объекта<textarea rows="4" value={selected.content} oninput={e=>update("content",e.currentTarget.value)}></textarea></label></section>
    <section><div class="section-title">РАЗМЕР И ПОЗИЦИЯ <span>02</span></div><div class="fields">
      <label>X<input type="number" value={Math.round(selected.x)} oninput={e=>updateGeometry("x",Number(e.currentTarget.value))}></label>
      <label>Y<input type="number" value={Math.round(selected.y)} oninput={e=>updateGeometry("y",Number(e.currentTarget.value))}></label>
      <label>ШИРИНА<input type="number" min="2" value={Math.round(selected.width)} oninput={e=>updateGeometry("width",Number(e.currentTarget.value)) }></label>
      <label>ВЫСОТА<input type="number" min="2" value={Math.round(selected.height)} oninput={e=>updateGeometry("height",Number(e.currentTarget.value)) }></label>
    </div></section>
    <section><div class="section-title">ЦВЕТ <span>03</span></div><div class="swatches">{#each COLORS as color}<button class:swatch-on={selected.color===color} style={"--swatch:"+color} title={color} aria-label={"Цвет "+color} onclick={()=>update("color",color)}></button>{/each}</div></section>
    <div class="actions"><button onclick={duplicate}>Дублировать ＋</button><button class="delete" onclick={remove}>Удалить ×</button></div>
   {:else}
    <div class="empty"><div class="sample"><i></i><b></b><em></em></div><strong>Ничего не выбрано</strong><p>Выберите объект на холсте, чтобы изменить текст, размеры, положение и цвет.</p></div>
   {/if}
   <div class="layers"><div class="section-title">СЛОИ <span>{items.length.toString().padStart(2,"0")}</span></div>{#each [...items].reverse() as item}<button class:layer-on={selectedId===item.id} onclick={()=>selectedId=item.id}><i class={"layer-icon "+item.type}></i><span>{item.content.trim().split("\n")[0]||kind(item.type)}</span><small>{item.type.toUpperCase()}</small></button>{/each}</div>
   <div class="right-bottom"><button onclick={reset}>↺ &nbsp; Восстановить пример</button><small>FALLMUZ2 / BUILD 1.0</small></div>
  </aside>
 </div>
 {#if help}<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" tabindex="-1"><div class="dialog-top">WORKFLOW / SHORTCUTS <button onclick={()=>help=false}>×</button></div><h2>Работайте быстрее.</h2>{#each [["V","Выбор"],["N","Заметка"],["R","Прямоугольник"],["P","Параллелограмм"],["T","Текст"],["DEL","Удалить выбранное"],["ESC","Снять выделение"],["CTRL / CMD + S","Сохранить"]] as row}<div class="shortcut"><span>{row[1]}</span><kbd>{row[0]}</kbd></div>{/each}</div></div>{/if}
 {#if toast}<div class="toast">{toast}</div>{/if}
</div>
