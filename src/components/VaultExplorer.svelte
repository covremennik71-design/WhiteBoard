<script lang="ts">
 import {onMount,onDestroy} from "svelte";
 import {invoke} from "@tauri-apps/api/core";
 import {open} from "@tauri-apps/plugin-dialog";
 import {renderMarkdown} from "../lib/markdown";
 import {normalizeVaultPath,parentVaultPath,remapVaultPath} from "../lib/vault-path";

 type Entry={name:string;path:string;isDir:boolean;isMarkdown:boolean};
 type Row=Entry & {depth:number};
 let {onClose}:{onClose:()=>void}=$props();
 let root=$state("");
 let children=$state<Record<string,Entry[]>>({});
 let expanded=$state<Set<string>>(new Set());
 let selectedPath=$state("");
 let selectedFolderPath=$state("");
 let poll:ReturnType<typeof setInterval>|undefined;
 let content=$state("");
 let savedContent=$state("");
 let mode=$state<"edit"|"preview">("edit");
 let busy=$state(false);
 let error=$state("");
 let savedAt=$state("");
 let timer:ReturnType<typeof setTimeout>|undefined;
 let saveQueue:Promise<boolean>=Promise.resolve(true);
 let navigationVersion=0;
 const isTauri=typeof window!=="undefined" && "__TAURI_INTERNALS__" in window;
 let dirty=$derived(content!==savedContent);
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
    catch{/* The folder may have been renamed or removed outside the app. */}
   }
   children=next;expanded=validExpanded;
   // Re-check after every asynchronous read. The user may have typed while the
   // directory tree or the selected file was loading.
   if(selectedAtStart&&selectedPath===selectedAtStart&&!dirty){
    try{
     const latest=await invoke<string>("vault_read_file",{root,relativePath:selectedAtStart});
     if(selectedPath===selectedAtStart&&!dirty){content=latest;savedContent=latest;}
    }catch{
     if(selectedPath===selectedAtStart&&!dirty){selectedPath="";content="";savedContent="";}
    }
   }
  }
  catch(e){error=String(e);}
  finally{busy=false;}
 }

 async function chooseRoot(){
  if(!(await saveBeforeSwitch()))return;
  navigationVersion++;
  if(!isTauri){error="Выбор папки доступен в настольной версии fallmuz2.";return;}
  try{
   const picked=await open({directory:true,multiple:false,title:"Выберите корневую папку хранилища"});
   if(typeof picked!=="string")return;
   // A different note may have started opening while the native folder dialog
   // was visible. Invalidate that pending navigation before switching roots.
   navigationVersion++;
   root=picked;localStorage.setItem("fallmuz2.vault.root",root);
   children={};expanded=new Set();selectedPath="";selectedFolderPath="";content="";savedContent="";
   await refresh();
  }catch(e){error=String(e);}
 }

 async function toggleFolder(entry:Entry){
  if(expanded.has(entry.path)){const next=new Set(expanded);next.delete(entry.path);expanded=next;return;}
  try{
   const list=await invoke<Entry[]>("vault_read_dir",{root,relativePath:entry.path});
   children={...children,[entry.path]:list};
   expanded=new Set([...expanded,entry.path]);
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
  if(!pathToSave||submittedContent===savedContent)return Promise.resolve(true);
  const writeSnapshot=async():Promise<boolean>=>{
   try{
    await invoke("vault_write_file",{root,relativePath:pathToSave,content:submittedContent});
    // Only mark the exact snapshot sent to Rust as saved. If the user typed
    // during the write, content remains different and the next autosave runs.
    if(selectedPath===pathToSave){
     savedContent=submittedContent;
     savedAt=new Date().toLocaleTimeString("ru-RU");
    }
    error="";return true;
   }catch(e){error=String(e);return false;}
  };
  const pending=saveQueue.then(writeSnapshot,writeSnapshot);
  saveQueue=pending;
  return pending;
 }
 async function saveBeforeSwitch():Promise<boolean>{
  // A previously queued write may still be finishing even if the current
  // editor value was reverted to the old saved snapshot.
  await saveQueue;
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

 async function openFile(entry:Entry){
  const request=++navigationVersion;
  if(!(await saveBeforeSwitch())||request!==navigationVersion)return;
  try{
   const text=await invoke<string>("vault_read_file",{root,relativePath:entry.path});
   if(request!==navigationVersion)return;
   await revealPath(entry.path);
   if(request!==navigationVersion)return;
   // Protect edits made while the file read and tree expansion were in flight.
   if(dirty&&!(await saveBeforeSwitch()))return;
   if(request!==navigationVersion)return;
   selectedPath=entry.path;selectedFolderPath=parentVaultPath(entry.path);
   content=text;savedContent=text;mode="edit";error="";
  }catch(e){if(request===navigationVersion)error=String(e);}
 }

 async function handlePreviewClick(event:MouseEvent){
  const target=event.target as HTMLElement;
  const anchor=target.closest("a");
  const href=anchor?.getAttribute("href");
  if(!href)return;

  const isWiki=href.startsWith("vault:");
  if(!isWiki&&(/^(https?:|mailto:|#)/i.test(href)||!href.toLowerCase().split(/[?#]/,1)[0].endsWith(".md")))return;
  let rawTarget=isWiki?href.slice(6):href;
  rawTarget=rawTarget.split(/[?#]/,1)[0];
  // Obsidian-style [[folder/note]] links are vault-root-relative; regular
  // Markdown links remain relative to the current document.
  const resolved=normalizeVaultPath(isWiki&&rawTarget.includes("/")&&!rawTarget.startsWith("../")&&!rawTarget.startsWith("./")?"":selectedPath,rawTarget);
  if(!resolved){event.preventDefault();error="Ссылка ведёт за пределы хранилища или содержит недопустимый путь.";return;}

  event.preventDefault();
  const candidates=[resolved];
  if(!resolved.toLowerCase().endsWith(".md"))candidates.push(resolved+".md");
  // A bare wikilink in a nested note first resolves beside the current note,
  // then falls back to a vault-root note.
  if(isWiki&&!rawTarget.includes("/")&&!rawTarget.includes("\\")&&!rawTarget.startsWith("/")){
   const rootTarget=normalizeVaultPath("",rawTarget);
   if(rootTarget){
    candidates.push(rootTarget);
    if(!rootTarget.toLowerCase().endsWith(".md"))candidates.push(rootTarget+".md");
   }
  }

  const request=++navigationVersion;
  const sourcePath=selectedPath;
  if(!(await saveBeforeSwitch())||request!==navigationVersion)return;
  for(const candidate of [...new Set(candidates)]){
   try{
    const text=await invoke<string>("vault_read_file",{root,relativePath:candidate});
    if(request!==navigationVersion)return;
    await revealPath(candidate);
    if(request!==navigationVersion)return;
    // A user can continue typing while the target file or its folders load.
    if(dirty&&!(await saveBeforeSwitch()))return;
    if(request!==navigationVersion||selectedPath!==sourcePath)return;
    selectedPath=candidate;
    selectedFolderPath=parentVaultPath(candidate);
    content=text;savedContent=text;mode="edit";error="";
    return;
   }catch{/* Try the next safe vault-relative candidate. */}
  }
  if(request===navigationVersion)error="Связанная заметка не найдена: "+rawTarget;
 }

 async function createEntry(type:"file"|"folder"){
  if(!(await saveBeforeSwitch()))return;
  navigationVersion++;
  const name=prompt(type==="file"?"Имя новой заметки (без .md можно)":"Имя новой папки");
  if(!name)return;
  const parent=selectedFolderPath||(selectedPath.includes("/")?selectedPath.slice(0,selectedPath.lastIndexOf("/")):"");
  try{
   const path=await invoke<string>("vault_create_entry",{root,parentPath:parent,name,entryType:type});
   await refresh();
   if(type==="file"){const entry={name:path.split("/").pop()??name,path,isDir:false,isMarkdown:true};await openFile(entry);}
  }catch(e){error=String(e);}
 }
 async function renameEntry(path:string){
  if(!path)return;
  const current=path.split("/").pop()??path;
  const name=prompt("Новое имя",current);
  if(!name||name===current)return;
  const selectedIsInside=selectedPath===path||selectedPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   const next=await invoke<string>("vault_rename_entry",{root,relativePath:path,newName:name});
   // Renaming a directory also changes every open descendant path.
   selectedPath=remapVaultPath(selectedPath,path,next);
   selectedFolderPath=remapVaultPath(selectedFolderPath,path,next);
   expanded=new Set([...expanded].map(value=>remapVaultPath(value,path,next)));
   children={};
   await refresh();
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
  const folderIsInside=selectedFolderPath===path||selectedFolderPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   const next=await invoke<string>("vault_move_entry",{root,relativePath:path,destinationPath:destination});
   if(selectedIsInside){
    selectedPath=remapVaultPath(selectedPath,path,next);
    selectedFolderPath=parentVaultPath(selectedPath);
   }
   if(folderIsInside)selectedFolderPath=remapVaultPath(selectedFolderPath,path,next);
   expanded=new Set([...expanded].map(value=>remapVaultPath(value,path,next)));
   children={};
   await refresh();
  }catch(e){error=String(e);}
 }

 async function deleteEntry(path:string,isFolder=false){
  if(!path||!confirm(isFolder?"Удалить папку и всё её содержимое?":"Удалить выбранный Markdown-файл?"))return;
  const selectedIsInside=selectedPath===path||selectedPath.startsWith(path+"/");
  if(selectedIsInside&&!(await saveBeforeSwitch()))return;
  navigationVersion++;
  try{
   await invoke("vault_delete_entry",{root,relativePath:path});
   if(selectedPath===path||selectedPath.startsWith(path+"/")){selectedPath="";content="";savedContent="";}
   if(selectedFolderPath===path||selectedFolderPath.startsWith(path+"/"))selectedFolderPath="";
   const next=new Set([...expanded].filter(p=>p!==path&&!p.startsWith(path+"/")));expanded=next;
   await refresh();
  }catch(e){error=String(e);}
 }
 onMount(()=>{
  root=localStorage.getItem("fallmuz2.vault.root")??"";
  if(root)void refresh();
  poll=setInterval(()=>{if(root&&!busy)void refresh();},5000);
  const keys=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="s"){e.preventDefault();void saveCurrent();}};
  window.addEventListener("keydown",keys);
  return()=>{window.removeEventListener("keydown",keys);if(timer)clearTimeout(timer);if(poll)clearInterval(poll);};
 });
 onDestroy(()=>{if(dirty)void saveCurrent();});
 $effect(()=>{
  const path=selectedPath,value=content;
  if(!path||value===savedContent)return;
  const id=setTimeout(()=>{void saveCurrent();},700);
  return()=>clearTimeout(id);
 });
</script>

<section class="vault-panel">
 <header class="vault-top">
  <div><small>LOCAL FILESYSTEM / VAULT</small><h1>Файловое хранилище</h1><p>Обычные папки и Markdown-документы на вашем устройстве.</p></div>
  <div class="vault-actions"><button onclick={onClose}>Закрыть</button></div>
 </header>
 <div class="vault-workspace">
  <aside class="vault-sidebar">
   <div class="vault-sidebar-head"><strong>ПАПКИ И ФАЙЛЫ</strong><div>
    <button title="Новая заметка" disabled={!root} onclick={()=>createEntry("file")}>＋</button>
    <button title="Новая папка" disabled={!root} onclick={()=>createEntry("folder")}>▣</button>
    <button title="Обновить" disabled={!root||busy} onclick={refresh}>↻</button>
   </div></div>
   {#if !root}
    <div class="vault-empty"><span>⌁</span><strong>Хранилище не выбрано</strong><p>Выберите корневую папку. Файлы останутся обычными файлами на диске.</p><button onclick={chooseRoot}>Выбрать папку</button></div>
   {:else}
    <div class="vault-root"><b>⌂</b><span title={root}>{root.split(/[\\/]/).filter(Boolean).pop()??root}</span><button title="Изменить корневую папку" disabled={busy} onclick={chooseRoot}>⚙</button></div>
    <div class="vault-tree">
     {#each rows as entry}
      <div class="vault-row" style={"--depth:"+entry.depth}>
       {#if entry.isDir}
        <button class:expanded={expanded.has(entry.path)} class:chosen={selectedFolderPath===entry.path} class="tree-item folder" onclick={()=>{selectedFolderPath=entry.path;void toggleFolder(entry);}}><span>{expanded.has(entry.path)?"▾":"▸"}</span><b>▰</b>{entry.name}</button>
        {#if selectedFolderPath===entry.path}<div class="tree-actions"><button title="Новая заметка в папке" onclick={()=>createEntry("file")}>＋ MD</button><button title="Переименовать папку" onclick={()=>renameEntry(entry.path)}>Переименовать</button><button title="Переместить папку" onclick={()=>moveEntry(entry.path)}>Переместить</button><button title="Удалить папку" onclick={()=>deleteEntry(entry.path,true)}>×</button></div>{/if}
       {:else}
        <button class:chosen={selectedPath===entry.path} class="tree-item file" onclick={()=>openFile(entry)}><span>·</span><b>MD</b>{entry.name}</button>
       {/if}
      </div>
     {/each}
     {#if rows.length===0}<p class="vault-no-files">Папка пока пуста.</p>{/if}
    </div>
   {/if}
  </aside>
  <main class="vault-editor">
   {#if selectedPath}
    <div class="document-head"><div><small>MARKDOWN DOCUMENT</small><strong>{selectedPath}</strong><span>{dirty?"Есть несохранённые изменения":savedAt?"Сохранено "+savedAt:"Сохранено"}</span></div>
     <div class="document-actions"><button onclick={()=>renameEntry(selectedPath)}>Переименовать</button><button onclick={()=>moveEntry(selectedPath)}>Переместить</button><button class="danger" onclick={()=>deleteEntry(selectedPath)}>Удалить</button><button class:active={mode==="edit"} onclick={()=>mode="edit"}>Редактор</button><button class:active={mode==="preview"} onclick={()=>mode="preview"}>Просмотр</button><button class="save-md" onclick={saveCurrent} disabled={!dirty}>Сохранить</button></div>
    </div>
    {#if mode==="edit"}<textarea class="markdown-source" aria-label="Редактор Markdown" bind:value={content} spellcheck="false"></textarea>
    {:else}<article class="markdown-preview" onclick={handlePreviewClick}>{@html preview}</article>{/if}
   {:else}
    <div class="vault-welcome"><div>MD</div><h2>Обычные файлы. Полный контроль.</h2><p>Выберите Markdown-файл в дереве слева или создайте новую заметку.</p>{#if root}<button onclick={()=>createEntry("file")}>＋ Создать заметку</button>{/if}</div>
   {/if}
  </main>
 </div>
 {#if error}<div class="vault-error" role="alert">{error}</div>{/if}
 <footer class="vault-footer"><span><i></i> ЛОКАЛЬНОЕ ХРАНИЛИЩЕ</span><span>{root?root:"ПАПКА НЕ ВЫБРАНА"}</span></footer>
</section>

<style>
 .vault-panel{height:100%;min-height:0;display:flex;flex-direction:column;padding:0 2px}
 .vault-top{display:flex;align-items:flex-end;justify-content:space-between;padding:34px 3px 22px;border-bottom:1px solid #e9e8e4}
 .vault-top small,.document-head small{font:8px ui-monospace,monospace;letter-spacing:.08em;color:#aaa}
 .vault-top h1{margin:8px 0 5px;font-size:25px;letter-spacing:-1px}
 .vault-top p{margin:0;color:#999;font-size:10px}
 .vault-actions button,.document-actions button{border:1px solid #e9e8e4;background:white;padding:8px 10px;font-size:9px}
 .vault-workspace{display:grid;grid-template-columns:260px minmax(0,1fr);flex:1;min-height:0;border:1px solid #e9e8e4;border-top:0;background:white}
 .vault-sidebar{display:flex;flex-direction:column;min-height:0;border-right:1px solid #e9e8e4}
 .vault-sidebar-head{height:45px;flex:0 0 45px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid #efeee9}
 .vault-sidebar-head strong{font:8px ui-monospace,monospace;color:#999}
 .vault-sidebar-head div{display:flex;gap:3px}
 .vault-sidebar-head button,.vault-root button{width:25px;height:25px;border:0;background:white;color:#888}
 .vault-sidebar-head button:hover,.vault-root button:hover{background:#fff0f1;color:#c52b39}
 .vault-sidebar-head button:disabled{opacity:.3;cursor:not-allowed}
 .vault-root{display:flex;align-items:center;gap:7px;padding:9px 10px;font-size:9px;color:#666;border-bottom:1px solid #f0efeb}
 .vault-root span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
 .vault-tree{overflow:auto;padding:7px 0}
 .vault-row{padding-left:calc(7px + var(--depth)*15px)}
 .tree-item{width:100%;height:29px;display:flex;align-items:center;gap:7px;padding:0 8px;border:0;background:white;text-align:left;font-size:9px;color:#666;overflow:hidden}
 .tree-item:hover,.tree-item.chosen{background:#fff2f3;color:#b51f2d}
 .tree-item>span{width:10px;color:#aaa}
 .tree-item>b{font:8px ui-monospace,monospace;color:#b4a58e}
 .tree-item.file>b{font-size:7px;color:#c65a62}
 .tree-actions{display:flex;gap:3px;padding:2px 6px 5px 22px}
 .tree-actions button{border:1px solid #eee;background:white;color:#888;padding:4px 5px;font-size:7px}
 .tree-actions button:hover{color:#b51f2d;border-color:#eec5c8}
 .vault-no-files{padding:12px;color:#aaa;font-size:9px}
 .vault-empty{margin:auto;padding:20px;text-align:center;color:#999}
 .vault-empty>span{font-size:30px;color:#d9a2a6}
 .vault-empty strong{display:block;margin:10px 0 5px;font-size:10px;color:#555}
 .vault-empty p,.vault-welcome p{font-size:9px;line-height:1.7}
 .vault-empty button,.vault-welcome button{margin-top:9px;padding:9px 13px;background:#222;color:white;border:0;font-size:9px}
 .vault-editor{display:flex;flex-direction:column;min-width:0;min-height:0}
 .document-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 15px;border-bottom:1px solid #efeee9}
 .document-head>div:first-child{display:flex;flex-direction:column;gap:4px;min-width:0}
 .document-head strong{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .document-head span{font-size:8px;color:#aaa}
 .document-actions{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
 .document-actions button{padding:7px 8px}
 .document-actions button.active{background:#fff0f1;color:#b51f2d;border-color:#efc6c9}
 .document-actions button.save-md{background:#222;color:white;border-color:#222}
 .document-actions button:disabled{opacity:.4;cursor:not-allowed}
 .document-actions button.danger{color:#b51f2d}
 .markdown-source{flex:1;width:100%;min-height:0;resize:none;border:0;outline:0;padding:24px 28px;font:13px/1.8 ui-monospace,monospace;color:#383632;background:#fff}
 .markdown-preview{flex:1;overflow:auto;padding:22px 30px;color:#383632;font-size:13px;line-height:1.8}
 .markdown-preview h1,.markdown-preview h2,.markdown-preview h3{line-height:1.2;letter-spacing:-.5px}
 .markdown-preview pre{padding:13px;background:#f7f6f3;overflow:auto}
 .markdown-preview code{padding:2px 4px;background:#f4f1ec}
 .markdown-preview pre code{padding:0;background:none}
 .markdown-preview blockquote{margin-left:0;padding-left:13px;border-left:2px solid #e52d3d;color:#777}
 .markdown-preview a{color:#c22b39}
 .markdown-preview hr{border:0;border-top:1px solid #e9e8e4}
 .vault-welcome{margin:auto;text-align:center;max-width:340px;padding:25px}
 .vault-welcome>div{margin:auto;width:52px;height:52px;display:grid;place-items:center;background:#fff0f1;color:#d12d3c;font:13px ui-monospace,monospace}
 .vault-welcome h2{font-size:18px;letter-spacing:-.7px}
 .vault-footer{height:28px;display:flex;justify-content:space-between;align-items:center;font:7px ui-monospace,monospace;color:#aaa;gap:12px}
 .vault-footer i{display:inline-block;width:5px;height:5px;border-radius:50%;background:#83b58e;margin-right:5px}
 .vault-footer span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .vault-error{position:absolute;bottom:40px;left:50%;transform:translateX(-50%);max-width:80%;padding:9px 13px;background:#fff0f1;color:#b51f2d;font-size:9px;box-shadow:0 5px 20px #0001}
 @media(max-width:950px){.vault-workspace{grid-template-columns:210px minmax(0,1fr)}.document-head{align-items:flex-start;flex-direction:column}}
 @media(max-width:650px){.vault-workspace{grid-template-columns:145px minmax(0,1fr)}.vault-top{padding-top:20px}.vault-top h1{font-size:19px}.document-actions button{font-size:8px;padding:6px}}
</style>
