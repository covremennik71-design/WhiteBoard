<script lang="ts">
 import {onMount,onDestroy} from "svelte";
 import {invoke} from "@tauri-apps/api/core";
 import {open} from "@tauri-apps/plugin-dialog";
 import {renderMarkdown} from "../lib/markdown";
 import {normalizeVaultPath,parentVaultPath,remapVaultPath} from "../lib/vault-path";

 type DocKind="markdown"|"text"|"image"|"pdf";
 type Entry={name:string;path:string;isDir:boolean;isMarkdown:boolean;extension:string;kind:DocKind|"folder"};
 type Row=Entry & {depth:number};
 type OpenTab={path:string;name:string;extension:string;kind:DocKind};
 type RecentPayload={path:string;title:string;kind:string};
 type OpenRequest={path:string;token:number};
 let {onClose,onRecentlyOpened,openRequest,standalone=false,onStandaloneChange}:{
  onClose:()=>void;
  onRecentlyOpened?:(entry:RecentPayload)=>void;
  openRequest?:OpenRequest|null;
  standalone?:boolean;
  onStandaloneChange?:(value:boolean)=>void;
 }=$props();
 const vaultRootKey="whiteboardmbc.vault.root";
 const legacyStoragePrefix=["fall","muz2"].join("");
 function loadVaultRoot(){const current=localStorage.getItem(vaultRootKey);if(current!==null)return current;const legacy=localStorage.getItem(`${legacyStoragePrefix}.vault.root`);if(legacy!==null){try{localStorage.setItem(vaultRootKey,legacy);}catch{}}return legacy??"";}
 let vaultPanel=$state<HTMLElement>();
 let root=$state("");
 let children=$state<Record<string,Entry[]>>({});
 let expanded=$state<Set<string>>(new Set());
 let selectedPath=$state("");
 let selectedFolderPath=$state("");
 let selectedKind=$state<DocKind>("markdown");
 let selectedExtension=$state("md");
 let tabs=$state<OpenTab[]>([]);
 let content=$state("");
 let savedContent=$state("");
 let assetUrl=$state("");
 let mode=$state<"edit"|"preview">("edit");
 let busy=$state(false);
 let error=$state("");
 let savedAt=$state("");
 let saving=$state(false);
 let writeQueue:Promise<void>=Promise.resolve();
 let navigationVersion=0;
 let poll:ReturnType<typeof setInterval>|undefined;
 let handledRequestToken=0;
 const isTauri=typeof window!=="undefined" && "__TAURI_INTERNALS__" in window;
 let dirty=$derived((selectedKind==="markdown"||selectedKind==="text")&&content!==savedContent);
 let preview=$derived(renderMarkdown(content));
 let rows=$derived.by(()=>{
  const result:Row[]=[];
  const walk=(parent:string,depth:number)=>{
   for(const entry of children[parent]??[]){
    result.push({...entry,depth});
    if(entry.isDir&&expanded.has(entry.path))walk(entry.path,depth+1);
   }
  };
  walk("",0);
  return result;
 });
 function extensionOf(path:string){return (path.split(".").pop()??"").toLowerCase();}
 function nameOf(path:string){return path.split("/").pop()??path;}
 function kindOfExtension(ext:string):DocKind{return ext==="md"||ext==="markdown"?"markdown":["png","jpg","jpeg","webp","gif","bmp"].includes(ext)?"image":ext==="pdf"?"pdf":"text";}
 async function refresh(){
  if(!root||busy)return;
  busy=true;error="";
  const selectedAtStart=selectedPath;
  const expandedAtStart=[...expanded];
  try{
   const next:Record<string,Entry[]>={"":await invoke<Entry[]>("vault_read_dir",{root,relativePath:""})};
   const validExpanded=new Set<string>();
   for(const path of expandedAtStart){
    try{next[path]=await invoke<Entry[]>("vault_read_dir",{root,relativePath:path});validExpanded.add(path);}
    catch{/* A directory may have been moved or removed externally. */}
   }
   children=next;expanded=validExpanded;
   if(selectedAtStart&&selectedPath===selectedAtStart&&!dirty&&(selectedKind==="markdown"||selectedKind==="text")){
    try{
     const latest=await invoke<string>("vault_read_file",{root,relativePath:selectedAtStart});
     if(selectedPath===selectedAtStart&&!dirty){content=latest;savedContent=latest;}
    }catch{
     if(selectedPath===selectedAtStart&&!dirty){
      tabs=tabs.filter(tab=>tab.path!==selectedAtStart);
      closeActiveDocument();
     }
    }
   }
  }catch(e){error=String(e);}
  finally{busy=false;}
}
 function openStandalone(){if(selectedKind!=="markdown")return;mode="preview";onStandaloneChange?.(true);}
 function closeActiveDocument(){
  selectedPath="";assetUrl="";content="";savedContent="";selectedExtension="";selectedKind="markdown";
 }
 async function chooseRoot(){
  if(!(await saveBeforeSwitch()))return;
  navigationVersion++;
  if(!isTauri){error="Выбор папки доступен в настольной версии WhiteBoardMBC.";return;}
  try{
   const picked=await open({directory:true,multiple:false,title:"Выберите корневую папку хранилища"});
   if(typeof picked!=="string")return;
   navigationVersion++;
   root=picked;localStorage.setItem(vaultRootKey,root);
   children={};expanded=new Set();tabs=[];selectedFolderPath="";closeActiveDocument();
   await refresh();
  }catch(e){error=String(e);}
}
 async function toggleFolder(entry:Entry){
  if(expanded.has(entry.path)){const next=new Set(expanded);next.delete(entry.path);expanded=next;return;}
  try{
   const list=await invoke<Entry[]>("vault_read_dir",{root,relativePath:entry.path});
   children={...children,[entry.path]:list};
   expanded=new Set([...expanded,entry.path]);selectedFolderPath=entry.path;
  }catch(e){error=String(e);}
 }
 async function revealPath(path:string){
  const folders=path.split("/").slice(0,-1);
  let current="";
  for(const folder of folders){
   current=current?current+"/"+folder:folder;
   if(!children[current]){
    const list=await invoke<Entry[]>("vault_read_dir",{root,relativePath:current});
    children={...children,[current]:list};
   }
   expanded=new Set([...expanded,current]);
  }
 }
 function saveCurrent():Promise<boolean>{
  const pathToSave=selectedPath;
  const submittedContent=content;
  if(!pathToSave||!dirty)return Promise.resolve(true);
  const writeSnapshot=async():Promise<boolean>=>{
   saving=true;
   try{
    await invoke("vault_write_file",{root,relativePath:pathToSave,content:submittedContent});
    if(selectedPath===pathToSave){
     savedContent=submittedContent;
     savedAt=new Date().toLocaleTimeString("ru-RU");
    }
    error="";return true;
   }catch(e){if(selectedPath===pathToSave)error=String(e);return false;}
   finally{saving=false;}
  };
  const pending=writeQueue.then(writeSnapshot,writeSnapshot);
  writeQueue=pending.then(()=>undefined,()=>undefined);
  return pending;
 }
 async function saveBeforeSwitch():Promise<boolean>{
  await writeQueue;
  let attempts=0;
  while(dirty&&attempts<10){
   const pathBefore=selectedPath;
   if(!(await saveCurrent()))return false;
   if(selectedPath!==pathBefore)return false;
   attempts++;
  }
  if(dirty){error="Не удалось завершить сохранение: документ продолжает изменяться.";return false;}
  return true;
 }
 async function openPath(path:string):Promise<boolean>{
  if(!path||!root)return false;
  const normalized=normalizeVaultPath("",path);
  if(!normalized){error="Недопустимый путь внутри хранилища.";return false;}
  if(normalized===selectedPath)return true;
  const request=++navigationVersion;
  if(!(await saveBeforeSwitch())||request!==navigationVersion)return false;
  const ext=extensionOf(normalized);
  const kind=kindOfExtension(ext);
  try{
   let nextContent="",nextAsset="";
   if(kind==="image"||kind==="pdf"){
    nextAsset=await invoke<string>("vault_read_asset",{root,relativePath:normalized});
   }else{
    nextContent=await invoke<string>("vault_read_file",{root,relativePath:normalized});
   }
   if(request!==navigationVersion)return false;
   await revealPath(normalized);
   if(request!==navigationVersion)return false;
   if(dirty&&!(await saveBeforeSwitch()))return false;
   if(request!==navigationVersion)return false;
   const name=nameOf(normalized);
   selectedPath=normalized;selectedFolderPath=parentVaultPath(normalized);
   selectedKind=kind;selectedExtension=ext;content=nextContent;savedContent=nextContent;assetUrl=nextAsset;mode="edit";error="";
   const tab:OpenTab={path:normalized,name,extension:ext,kind};
   if(!tabs.some(v=>v.path===normalized))tabs=[...tabs,tab];
   onRecentlyOpened?.({path:normalized,title:name,kind:ext||kind});
   return true;
  }catch(e){if(request===navigationVersion)error=String(e);return false;}
 }

 async function openFile(entry:Entry){if(entry.isDir)return;await openPath(entry.path);}
 async function handlePreviewClick(event:MouseEvent){
  const target=event.target as HTMLElement;
  const anchor=target.closest("a");
  const href=anchor?.getAttribute("href");
  if(!href)return;
  const isWiki=href.startsWith("vault:");
  if(!isWiki&&(/^(https?:|mailto:|#)/i.test(href)||!href.toLowerCase().split(/[?#]/,1)[0].endsWith(".md")))return;
  let rawTarget=isWiki?href.slice(6):href;
  rawTarget=rawTarget.split(/[?#]/,1)[0];
  const resolved=normalizeVaultPath(isWiki&&rawTarget.includes("/")&&!rawTarget.startsWith("../")&&!rawTarget.startsWith("./")?"":selectedPath,rawTarget);
  if(!resolved){event.preventDefault();error="Ссылка ведёт за пределы хранилища или содержит недопустимый путь.";return;}
  event.preventDefault();
  const candidates=[resolved];
  if(!resolved.toLowerCase().endsWith(".md"))candidates.push(resolved+".md");
  if(isWiki&&!rawTarget.includes("/")&&!rawTarget.includes("\\")&&!rawTarget.startsWith("/")){
   const rootTarget=normalizeVaultPath("",rawTarget);
   if(rootTarget){
    candidates.push(rootTarget);
    if(!rootTarget.toLowerCase().endsWith(".md"))candidates.push(rootTarget+".md");
   }
  }
  for(const candidate of [...new Set(candidates)]){
   if(await openPath(candidate))return;
  }
  error="Связанная заметка не найдена: "+rawTarget;
 }

 async function activateTab(path:string){await openPath(path);}
 async function closeTab(path:string){
  if(path===selectedPath&&!(await saveBeforeSwitch()))return;
  const remaining=tabs.filter(v=>v.path!==path);tabs=remaining;
  if(selectedPath===path){
   navigationVersion++;
   closeActiveDocument();
   if(remaining.length)await openPath(remaining[remaining.length-1].path);
  }
 }

 async function createEntry(type:"file"|"folder"){
  if(!(await saveBeforeSwitch()))return;
  navigationVersion++;
  const name=prompt(type==="file"?"Имя документа с расширением (например, Note.md или data.json)":"Имя новой папки");
  if(!name)return;
  const parent=selectedFolderPath||parentVaultPath(selectedPath);
  try{
   const path=await invoke<string>("vault_create_entry",{root,parentPath:parent,name,entryType:type});
   await refresh();
   if(type==="file")await openPath(path);
  }catch(e){error=String(e);}
 }

 async function renameEntry(path:string){
  if(!path)return;
  const current=nameOf(path);
  const name=prompt("Новое имя",current);
  if(!name||name===current)return;
  const selectedIsInside=selectedPath===path||selectedPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   const next=await invoke<string>("vault_rename_entry",{root,relativePath:path,newName:name});
   tabs=tabs.map(tab=>{
    const mapped=remapVaultPath(tab.path,path,next);
    return {...tab,path:mapped,name:nameOf(mapped),extension:extensionOf(mapped)};
   });
   selectedPath=remapVaultPath(selectedPath,path,next);
   selectedFolderPath=remapVaultPath(selectedFolderPath,path,next);
   expanded=new Set([...expanded].map(value=>remapVaultPath(value,path,next)));
   children={};
   if(selectedPath){selectedFolderPath=parentVaultPath(selectedPath);selectedExtension=extensionOf(selectedPath);selectedKind=kindOfExtension(selectedExtension);}
   await refresh();
   if(selectedPath)onRecentlyOpened?.({path:selectedPath,title:nameOf(selectedPath),kind:selectedExtension});
  }catch(e){error=String(e);}
 }
 async function moveEntry(path:string){
  if(!path)return;
  const currentParent=parentVaultPath(path);
  const destinationInput=prompt("Папка назначения относительно корня хранилища (пусто — корень)",currentParent);
  if(destinationInput===null)return;
  const destinationRaw=destinationInput.trim().replace(/[\\/]+$/,"");
  const destination=destinationRaw?normalizeVaultPath("",destinationRaw):"";
  if(destinationRaw&&!destination){error="Укажите корректный путь папки внутри хранилища.";return;}
  if(destination===currentParent)return;
  const selectedIsInside=selectedPath===path||selectedPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   const next=await invoke<string>("vault_move_entry",{root,relativePath:path,destinationPath:destination});
   tabs=tabs.map(tab=>{
    const mapped=remapVaultPath(tab.path,path,next);
    return {...tab,path:mapped,name:nameOf(mapped),extension:extensionOf(mapped)};
   });
   selectedPath=remapVaultPath(selectedPath,path,next);
   selectedFolderPath=remapVaultPath(selectedFolderPath,path,next);
   expanded=new Set([...expanded].map(value=>remapVaultPath(value,path,next)));
   children={};
   if(selectedPath){selectedFolderPath=parentVaultPath(selectedPath);selectedExtension=extensionOf(selectedPath);selectedKind=kindOfExtension(selectedExtension);}
   await refresh();
   if(selectedPath)onRecentlyOpened?.({path:selectedPath,title:nameOf(selectedPath),kind:selectedExtension});
  }catch(e){error=String(e);}
 }

 async function deleteEntry(path:string,isFolder=false){
  if(!path||!confirm(isFolder?"Удалить папку и всё её содержимое?":"Удалить выбранный документ?"))return;
  const selectedIsInside=selectedPath===path||selectedPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   await invoke("vault_delete_entry",{root,relativePath:path});
   tabs=tabs.filter(tab=>tab.path!==path&&!(isFolder&&tab.path.startsWith(path+"/")));
   if(selectedPath===path||(isFolder&&selectedPath.startsWith(path+"/")))closeActiveDocument();
   if(selectedFolderPath===path||selectedFolderPath.startsWith(path+"/"))selectedFolderPath="";
   expanded=new Set([...expanded].filter(p=>p!==path&&!(isFolder&&p.startsWith(path+"/"))));
   children={};
   await refresh();
   if(!selectedPath&&tabs.length)await openPath(tabs[tabs.length-1].path);
  }catch(e){error=String(e);}
 }

 $effect(()=>{
  const request=openRequest;
  const currentRoot=root;
  if(request&&currentRoot&&request.token!==handledRequestToken){
   handledRequestToken=request.token;
   void openPath(request.path);
  }
 });
 onMount(()=>{
  root=loadVaultRoot();
  if(root)void refresh();
  poll=setInterval(()=>{if(root&&!busy)void refresh();},7000);
  const keys=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.code==="KeyS"){e.preventDefault();void saveCurrent();}};
  const saveOnBlur=()=>{if(dirty)void saveCurrent();};
  const saveOnHide=()=>{if(document.visibilityState==="hidden"&&dirty)void saveCurrent();};
  const delegatedPreviewClick=(event:MouseEvent)=>{
   const target=event.target;
   if(!(target instanceof Element)||!target.closest(".markdown-preview"))return;
   void handlePreviewClick(event);
  };
  vaultPanel?.addEventListener("click",delegatedPreviewClick);
  window.addEventListener("keydown",keys);
  window.addEventListener("blur",saveOnBlur);
  document.addEventListener("visibilitychange",saveOnHide);
  return()=>{vaultPanel?.removeEventListener("click",delegatedPreviewClick);window.removeEventListener("keydown",keys);window.removeEventListener("blur",saveOnBlur);document.removeEventListener("visibilitychange",saveOnHide);if(poll)clearInterval(poll);};
 });
 onDestroy(()=>{if(dirty)void saveCurrent();});
 $effect(()=>{
  const path=selectedPath,value=content;
  if(!path||(selectedKind!=="markdown"&&selectedKind!=="text")||value===savedContent)return;
  const id=setTimeout(()=>{void saveCurrent();},350);
  return()=>clearTimeout(id);
 });
</script>

<section class="vault-panel" class:standalone bind:this={vaultPanel}>

{#if standalone && selectedPath && selectedKind==="markdown"}
 <main class="markdown-standalone">
  <header class="standalone-head">
   <button class="standalone-back" onclick={()=>onStandaloneChange?.(false)}>← Документы</button>
   <div class="standalone-title"><small>MARKDOWN / ОТДЕЛЬНЫЙ ДОКУМЕНТ</small><strong>{nameOf(selectedPath)}</strong><span>{selectedPath}</span></div>
   <div class="standalone-actions">
    <button class:active={mode==="edit"} onclick={()=>mode="edit"}>Редактор</button>
    <button class:active={mode==="preview"} onclick={()=>mode="preview"}>Просмотр</button>
    <span class="autosave-state">{saving?"Сохраняю…":dirty?"Автосохранение…":savedAt?"Сохранено "+savedAt:"Автосохранение включено"}</span>
   </div>
  </header>
  {#if mode==="preview"}
   <div class="markdown-preview standalone-preview" role="document" aria-label="Отдельный просмотр Markdown">{@html preview}</div>
  {:else}
   <textarea class="markdown-source standalone-source" aria-label="Редактор Markdown" bind:value={content} spellcheck={false} onblur={()=>{if(dirty)void saveCurrent();}}></textarea>
  {/if}
  {#if error}<div class="vault-error" role="alert">{error}</div>{/if}
  <footer class="vault-footer"><span><i></i> MARKDOWN / ЛОКАЛЬНОЕ ХРАНИЛИЩЕ</span><span>{selectedPath}</span></footer>
 </main>
{:else}

 <header class="vault-top">
  <div><small>LOCAL WORKSPACE / DOCUMENTS</small><h1>Документы</h1><p>Единое пространство для Markdown, текста, кода, PDF и изображений.</p></div>
  <div class="vault-actions"><button onclick={onClose}>На холст</button></div>
 </header>
 <div class="vault-workspace">
  <aside class="vault-sidebar">
   <div class="vault-sidebar-head"><strong>ХРАНИЛИЩЕ</strong><div>
    <button title="Создать документ" disabled={!root} onclick={()=>createEntry("file")}>＋</button>
    <button title="Новая папка" disabled={!root} onclick={()=>createEntry("folder")}>▣</button>
    <button title="Обновить" disabled={!root||busy} onclick={refresh}>↻</button>
   </div></div>
   {#if tabs.length}
    <div class="quick-access"><div class="side-caption">БЫСТРЫЙ ДОСТУП <span>{tabs.length.toString().padStart(2,"0")}</span></div>
     {#each tabs as tab}
      <div class="quick-doc"><button class:chosen={selectedPath===tab.path} title={tab.path} onclick={()=>activateTab(tab.path)}><i>{tab.extension.toUpperCase().slice(0,4)}</i><span>{tab.name}</span></button><button class="quick-close" aria-label={"Закрыть "+tab.name} onclick={()=>closeTab(tab.path)}>×</button></div>
     {/each}
    </div>
   {/if}
   {#if !root}
    <div class="vault-empty"><span>⌁</span><strong>Хранилище не выбрано</strong><p>Выберите корневую папку. Документы останутся обычными файлами на диске.</p><button onclick={chooseRoot}>Выбрать папку</button></div>
   {:else}
    <div class="vault-root"><b>⌂</b><span title={root}>{root.split(/[\\/]/).filter(Boolean).pop()??root}</span><button title="Изменить корневую папку" onclick={chooseRoot}>⚙</button></div>
    <div class="vault-tree">
     {#each rows as entry}
      <div class="vault-row" style={"--depth:"+entry.depth}>
       {#if entry.isDir}
        <button class:expanded={expanded.has(entry.path)} class:chosen={selectedFolderPath===entry.path} class="tree-item folder" onclick={()=>{selectedFolderPath=entry.path;void toggleFolder(entry);}}><span>{expanded.has(entry.path)?"▾":"▸"}</span><b>▰</b>{entry.name}</button>
        {#if selectedFolderPath===entry.path}<div class="tree-actions"><button title="Новый документ в папке" onclick={()=>createEntry("file")}>＋ ДОК</button><button title="Переименовать папку" onclick={()=>renameEntry(entry.path)}>Переименовать</button><button title="Переместить папку" onclick={()=>moveEntry(entry.path)}>Переместить</button><button title="Удалить папку" onclick={()=>deleteEntry(entry.path,true)}>×</button></div>{/if}
       {:else}
        <button class:chosen={selectedPath===entry.path} class="tree-item file" onclick={()=>openFile(entry)}><span>·</span><b>{entry.extension.toUpperCase().slice(0,4)}</b>{entry.name}</button>
        {#if selectedPath===entry.path}<div class="tree-actions"><button title="Переименовать документ" onclick={()=>renameEntry(entry.path)}>Переименовать</button><button title="Переместить документ" onclick={()=>moveEntry(entry.path)}>Переместить</button><button title="Удалить документ" onclick={()=>deleteEntry(entry.path)}>×</button></div>{/if}
       {/if}
      </div>
     {/each}
     {#if rows.length===0}<p class="vault-no-files">В этой папке пока нет поддерживаемых документов.</p>{/if}
    </div>
   {/if}
  </aside>
  <main class="vault-editor">
   {#if tabs.length}
    <div class="document-tabs" aria-label="Открытые вкладки">
     {#each tabs as tab}
      <div class:active={selectedPath===tab.path} class="document-tab">
       <button class="tab-open" title={tab.path} onclick={()=>activateTab(tab.path)}><i>{tab.extension.toUpperCase().slice(0,4)}</i><span>{tab.name}</span></button>
       <button class="tab-close" aria-label={"Закрыть "+tab.name} onclick={()=>closeTab(tab.path)}>×</button>
      </div>
     {/each}
    </div>
   {/if}
   {#if selectedPath}
    <div class="document-head"><div><small>{selectedKind==="markdown"?"MARKDOWN DOCUMENT":selectedKind==="image"?"IMAGE PREVIEW":selectedKind==="pdf"?"PDF DOCUMENT":"TEXT DOCUMENT"}</small><strong>{selectedPath}</strong><span>{dirty?"Есть несохранённые изменения":savedAt?"Сохранено "+savedAt:"Сохранено"}</span></div>
     <div class="document-actions">
      {#if selectedKind==="markdown"}<button class:active={mode==="edit"} onclick={()=>mode="edit"}>Редактор</button><button class:active={mode==="preview"} onclick={()=>mode="preview"}>Просмотр</button><button onclick={openStandalone}>Открыть отдельно ↗</button>{:else if selectedKind==="text"}<span class="format-label">{selectedExtension.toUpperCase()} / TEXT</span>{/if}
      {#if selectedKind==="markdown"||selectedKind==="text"}<span class="autosave-state">{saving?"Сохраняю…":dirty?"Автосохранение…":savedAt?"Сохранено "+savedAt:"Автосохранение включено"}</span>{/if}
      <button onclick={()=>renameEntry(selectedPath)}>Переименовать</button><button onclick={()=>moveEntry(selectedPath)}>Переместить</button><button class="danger" onclick={()=>deleteEntry(selectedPath)}>Удалить</button>
     </div>
    </div>
    {#if selectedKind==="image"}
     <div class="asset-preview"><img src={assetUrl} alt={"Предпросмотр "+nameOf(selectedPath)}/></div>
    {:else if selectedKind==="pdf"}
     <iframe class="pdf-preview" src={assetUrl} title={"Предпросмотр "+nameOf(selectedPath)}></iframe>
    {:else if selectedKind==="markdown"&&mode==="preview"}
      <div class="markdown-preview" role="document" aria-label="Предпросмотр Markdown">{@html preview}</div>
    {:else}
     <textarea class="markdown-source" aria-label="Редактор документа" bind:value={content} spellcheck={false} onblur={()=>{if(dirty)void saveCurrent();}}></textarea>
    {/if}
   {:else}
    <div class="vault-welcome"><div>DOC</div><h2>Документы в одном пространстве.</h2><p>Откройте заметку, текстовый файл, код, PDF или изображение в новой вкладке. Открытые вкладки останутся в быстром доступе, пока приложение работает.</p>{#if root}<button onclick={()=>createEntry("file")}>＋ Создать документ</button>{/if}</div>
   {/if}
  </main>
 </div>
 {#if error}<div class="vault-error" role="alert">{error}</div>{/if}
 <footer class="vault-footer"><span><i></i> ЛОКАЛЬНОЕ ХРАНИЛИЩЕ</span><span>{root?root:"ПАПКА НЕ ВЫБРАНА"}</span></footer>

{/if}

</section>



<style>
 .vault-panel{height:100%;min-height:0;display:flex;flex-direction:column;padding:0 2px}
 .vault-top{display:flex;align-items:flex-end;justify-content:space-between;padding:34px 3px 22px;border-bottom:1px solid #e9e8e4}
 .vault-top small,.document-head small{font:8px ui-monospace,monospace;letter-spacing:.08em;color:#aaa}
 .vault-top h1{margin:8px 0 5px;font-size:25px;letter-spacing:-1px}
 .vault-top p{margin:0;color:#999;font-size:10px}
 .vault-actions button,.document-actions button{border:1px solid #e9e8e4;background:white;padding:8px 10px;font-size:9px}
 .vault-workspace{display:grid;grid-template-columns:260px minmax(0,1fr);flex:1;min-height:0;border:1px solid #e9e8e4;border-top:0;background:white}
 .vault-sidebar{display:flex;flex-direction:column;min-height:0;border-right:1px solid #e9e8e4;overflow:hidden}
 .vault-sidebar-head{height:45px;flex:0 0 45px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid #efeee9}
 .vault-sidebar-head strong,.side-caption{font:8px ui-monospace,monospace;color:#999;letter-spacing:.07em}
 .vault-sidebar-head div{display:flex;gap:3px}
 .vault-sidebar-head button,.vault-root button{width:25px;height:25px;border:0;background:white;color:#888}
 .vault-sidebar-head button:hover,.vault-root button:hover{background:#fff0f1;color:#c52b39}
 .vault-sidebar-head button:disabled{opacity:.3;cursor:not-allowed}
 .quick-access{padding:9px 7px;border-bottom:1px solid #efeee9;max-height:168px;overflow:auto}
 .side-caption{display:flex;justify-content:space-between;padding:0 5px 7px}
 .side-caption span{color:#d0aaa9}
 .quick-doc{display:flex;align-items:center;gap:2px;height:27px}
 .quick-doc>button:first-child{display:flex;align-items:center;gap:7px;flex:1;min-width:0;height:26px;padding:0 5px;border:0;background:white;text-align:left;color:#777;font-size:9px}
 .quick-doc>button:first-child:hover,.quick-doc>button:first-child.chosen{background:#fff1f2;color:#b51f2d}
 .quick-doc i{font:7px ui-monospace,monospace;color:#c55b64;min-width:24px}
 .quick-doc span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .quick-close,.tab-close{width:22px;height:22px;border:0;background:transparent;color:#aaa;font-size:14px}
 .quick-close:hover,.tab-close:hover{color:#c52b39;background:#fff1f2}
 .vault-root{display:flex;align-items:center;gap:7px;padding:9px 10px;font-size:9px;color:#666;border-bottom:1px solid #f0efeb}
 .vault-root span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
 .vault-tree{overflow:auto;padding:7px 0;flex:1;min-height:0}
 .vault-row{padding-left:calc(7px + var(--depth)*15px)}
 .tree-item{width:100%;height:29px;display:flex;align-items:center;gap:7px;padding:0 8px;border:0;background:white;text-align:left;font-size:9px;color:#666;overflow:hidden}
 .tree-item:hover,.tree-item.chosen{background:#fff2f3;color:#b51f2d}
 .tree-item>span{width:10px;color:#aaa}
 .tree-item>b{font:7px ui-monospace,monospace;color:#b4a58e;min-width:25px}
 .tree-item.file>b{color:#c65a62}
 .tree-actions{display:flex;gap:3px;padding:2px 6px 5px 22px}
 .tree-actions button{border:1px solid #eee;background:white;color:#888;padding:4px 5px;font-size:7px}
 .tree-actions button:hover{color:#b51f2d;border-color:#eec5c8}
 .vault-no-files{padding:12px;color:#aaa;font-size:9px}
 .vault-empty{margin:auto;padding:20px;text-align:center;color:#999}
 .vault-empty>span{font-size:30px;color:#d9a2a6}
 .vault-empty strong{display:block;margin:10px 0 5px;font-size:10px;color:#555}
 .vault-empty p,.vault-welcome p{font-size:9px;line-height:1.7}
 .vault-empty button,.vault-welcome button{margin-top:9px;padding:9px 13px;background:#222;color:white;border:0;font-size:9px}
 .vault-editor{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}
 .document-tabs{height:37px;min-height:37px;display:flex;align-items:stretch;gap:2px;padding:4px 6px 0;background:#f8f7f4;border-bottom:1px solid #efeee9;overflow-x:auto}
 .document-tab{display:flex;align-items:center;max-width:190px;min-width:95px;border:1px solid #eae8e3;border-bottom:0;background:#f2f1ed}
 .document-tab.active{background:#fff;border-top:2px solid #e52d3d}
 .tab-open{display:flex;align-items:center;gap:6px;flex:1;min-width:0;height:31px;padding:0 7px;border:0;background:transparent;text-align:left;font-size:9px;color:#666}
 .tab-open i{font:7px ui-monospace,monospace;color:#c65a62;flex:0 0 auto}
 .tab-open span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .document-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 15px;border-bottom:1px solid #efeee9}
 .document-head>div:first-child{display:flex;flex-direction:column;gap:4px;min-width:0}
 .document-head strong{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .document-head span{font-size:8px;color:#aaa}
 .document-actions{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
 .document-actions button{padding:7px 8px}
 .document-actions button.active{background:#fff0f1;color:#b51f2d;border-color:#efc6c9}
 .document-actions button:disabled{opacity:.4;cursor:not-allowed}
 .document-actions button.danger{color:#b51f2d}
 .document-actions .autosave-state{align-self:center;font:7px ui-monospace,monospace;color:#9a968e;white-space:nowrap}
 .format-label{align-self:center;font:7px ui-monospace,monospace;color:#aaa}
 .markdown-source{flex:1;width:100%;min-height:0;resize:none;border:0;outline:0;padding:24px 28px;font:13px/1.8 ui-monospace,monospace;color:#383632;background:#fff}
 .markdown-preview{flex:1;overflow:auto;padding:22px 30px;color:#383632;font-size:13px;line-height:1.8}
 :global(.markdown-preview h1),:global(.markdown-preview h2),:global(.markdown-preview h3){line-height:1.2;letter-spacing:-.5px}
 :global(.markdown-preview pre){padding:13px;background:#f7f6f3;overflow:auto}
 :global(.markdown-preview code){padding:2px 4px;background:#f4f1ec}
 :global(.markdown-preview pre code){padding:0;background:none}
 :global(.markdown-preview blockquote){margin-left:0;padding-left:13px;border-left:2px solid #e52d3d;color:#777}
 :global(.markdown-preview a){color:#c22b39}
 :global(.markdown-preview hr){border:0;border-top:1px solid #e9e8e4}
 .asset-preview{flex:1;min-height:0;display:grid;place-items:center;overflow:auto;padding:20px;background:#f4f3f0}
 .asset-preview img{display:block;max-width:100%;max-height:100%;object-fit:contain;box-shadow:0 4px 25px #0001}
 .pdf-preview{flex:1;width:100%;min-height:0;border:0;background:#efeeeb}
 .vault-welcome{margin:auto;text-align:center;max-width:380px;padding:25px}
 .vault-welcome>div{margin:auto;width:52px;height:52px;display:grid;place-items:center;background:#fff0f1;color:#d12d3c;font:13px ui-monospace,monospace}
 .vault-welcome h2{font-size:18px;letter-spacing:-.7px}
 .vault-footer{height:28px;flex:0 0 28px;display:flex;justify-content:space-between;align-items:center;font:7px ui-monospace,monospace;color:#aaa;gap:12px}
 .vault-footer i{display:inline-block;width:5px;height:5px;border-radius:50%;background:#83b58e;margin-right:5px}
 .vault-footer span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .vault-error{position:absolute;bottom:40px;left:50%;transform:translateX(-50%);max-width:80%;padding:9px 13px;background:#fff0f1;color:#b51f2d;font-size:9px;box-shadow:0 5px 20px #0001}
 @media(max-width:950px){.vault-workspace{grid-template-columns:210px minmax(0,1fr)}.document-head{align-items:flex-start;flex-direction:column}}
 @media(max-width:650px){.vault-workspace{grid-template-columns:145px minmax(0,1fr)}.vault-top{padding-top:20px}.vault-top h1{font-size:19px}.document-actions button{font-size:8px;padding:6px}}

 .vault-panel.standalone{position:fixed;inset:0;z-index:1000;width:100vw;height:100vh;min-height:0;padding:0;background:#f7f7f5;box-sizing:border-box}
 .markdown-standalone{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;background:#fff}
 .standalone-head{display:flex;align-items:center;gap:22px;min-height:78px;padding:12px 4vw;border-bottom:1px solid #e9e8e4;background:#fff}
 .standalone-back{padding:9px 12px;border:1px solid #e9e8e4;background:#fff;color:#555;font-size:10px;white-space:nowrap}
 .standalone-title{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
 .standalone-title small{font:8px ui-monospace,monospace;letter-spacing:.08em;color:#aaa}
 .standalone-title strong{font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .standalone-title span{font:8px ui-monospace,monospace;color:#aaa;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .standalone-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
 .standalone-actions button{padding:8px 11px;border:1px solid #e9e8e4;background:#fff;color:#666;font-size:9px}
 .standalone-actions button.active{background:#fff0f1;border-color:#efc6c9;color:#b51f2d}
 .standalone-actions .autosave-state{margin-left:8px;font:7px ui-monospace,monospace;color:#999;white-space:nowrap}
 .standalone-preview{width:min(100%,1060px);align-self:center;box-sizing:border-box;padding:46px 48px;line-height:1.8}
 .standalone-source{width:min(100%,1060px);align-self:center;box-sizing:border-box;padding:46px 48px}
 .vault-panel.standalone .vault-error{z-index:2;bottom:40px}
 :global(.markdown-preview h1),:global(.markdown-preview h2),:global(.markdown-preview h3),:global(.markdown-preview h4),:global(.markdown-preview h5),:global(.markdown-preview h6){margin:1.4em 0 .55em;font-weight:750;color:#252321}
 :global(.markdown-preview p){margin:.75em 0}
 :global(.markdown-preview ul),:global(.markdown-preview ol){padding-left:1.7em;margin:.7em 0}
 :global(.markdown-preview li){margin:.22em 0}
 :global(.markdown-preview li input[type=checkbox]){margin-right:.5em}
 :global(.markdown-preview table){width:100%;border-collapse:collapse;margin:1.2em 0;font-size:.95em}
 :global(.markdown-preview th),:global(.markdown-preview td){padding:8px 11px;border:1px solid #e8e6e1;text-align:left}
 :global(.markdown-preview th){background:#f7f6f3;font-weight:700}
 :global(.markdown-preview img){max-width:100%;height:auto}
 :global(.markdown-preview pre){border:1px solid #efede8;border-radius:4px}
 :global(.markdown-preview code){font-family:ui-monospace,monospace;font-size:.9em}
 :global(.markdown-preview del){color:#888}
 :global(.markdown-preview blockquote p:first-child){margin-top:0}
 @media(max-width:700px){.standalone-head{align-items:flex-start;flex-wrap:wrap;gap:10px;padding:13px}.standalone-title{flex-basis:calc(100% - 20px);order:2}.standalone-actions{order:3;width:100%}.standalone-actions .autosave-state{margin-left:auto}.standalone-preview,.standalone-source{padding:24px 18px}}
</style>