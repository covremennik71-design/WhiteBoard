use serde::Serialize;
use std::{
    fs,
    path::{Component, Path, PathBuf},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VaultEntry {
    name: String,
    path: String,
    is_dir: bool,
    is_markdown: bool,
}

fn vault_root(root: &str) -> Result<PathBuf, String> {
    let path = fs::canonicalize(root).map_err(|e| format!("Cannot open vault: {e}"))?;
    if !path.is_dir() {
        return Err("Vault root is not a directory".into());
    }
    Ok(path)
}

fn safe_relative(value: &str) -> Result<PathBuf, String> {
    let path = Path::new(value);
    if path.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Err("Invalid vault path".into());
    }
    Ok(path.to_path_buf())
}

fn existing_inside(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let rel = safe_relative(relative)?;
    if rel.as_os_str().is_empty() {
        return Err("The vault root itself cannot be changed".into());
    }
    let path = fs::canonicalize(root.join(rel)).map_err(|e| format!("Path not found: {e}"))?;
    if !path.starts_with(root) {
        return Err("Path is outside the selected vault".into());
    }
    Ok(path)
}

fn parent_inside(root: &Path, relative: &str) -> Result<(PathBuf, String), String> {
    let rel = safe_relative(relative)?;
    let name = rel.file_name().ok_or("A file name is required")?.to_string_lossy().to_string();
    let parent_rel = rel.parent().unwrap_or(Path::new(""));
    let parent = if parent_rel.as_os_str().is_empty() {
        root.to_path_buf()
    } else {
        let p = fs::canonicalize(root.join(parent_rel)).map_err(|e| format!("Invalid parent folder: {e}"))?;
        if !p.starts_with(root) || !p.is_dir() {
            return Err("Parent folder is outside the vault".into());
        }
        p
    };
    Ok((parent, name))
}

#[tauri::command]
fn vault_read_dir(root: String, relative_path: String) -> Result<Vec<VaultEntry>, String> {
    let root = vault_root(&root)?;
    let dir = if relative_path.is_empty() {
        root.clone()
    } else {
        let p = existing_inside(&root, &relative_path)?;
        if !p.is_dir() { return Err("Not a directory".into()); }
        p
    };
    let mut entries = Vec::new();
    for item in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        let file_type = item.file_type().map_err(|e| e.to_string())?;
        if file_type.is_symlink() { continue; }
        let name = item.file_name().to_string_lossy().to_string();
        let relative = if relative_path.is_empty() { name.clone() } else { format!("{relative_path}/{name}") };
        let is_dir = file_type.is_dir();
        let is_markdown = !is_dir && item.path().extension().and_then(|v| v.to_str()).is_some_and(|v| v.eq_ignore_ascii_case("md"));
        if is_dir || is_markdown {
            entries.push(VaultEntry { name, path: relative, is_dir, is_markdown });
        }
    }
    entries.sort_by(|a,b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

#[tauri::command]
fn vault_read_file(root: String, relative_path: String) -> Result<String, String> {
    let root = vault_root(&root)?;
    let path = existing_inside(&root, &relative_path)?;
    if path.extension().and_then(|v| v.to_str()).is_none_or(|v| !v.eq_ignore_ascii_case("md")) || !path.is_file() {
        return Err("Only Markdown files can be opened".into());
    }
    fs::read_to_string(path).map_err(|e| format!("Cannot read Markdown file: {e}"))
}

#[tauri::command]
fn vault_write_file(root: String, relative_path: String, content: String) -> Result<(), String> {
    if content.len() > 5 * 1024 * 1024 { return Err("Markdown file exceeds 5 MB".into()); }
    let root = vault_root(&root)?;
    let (parent, name) = parent_inside(&root, &relative_path)?;
    if !name.to_lowercase().ends_with(".md") { return Err("Only .md files can be saved".into()); }
    let target = parent.join(name);
    if target.exists() {
        let actual = fs::canonicalize(&target).map_err(|e| e.to_string())?;
        if !actual.starts_with(&root) || !actual.is_file() { return Err("Invalid Markdown target".into()); }
    }
    fs::write(target, content).map_err(|e| format!("Cannot save Markdown file: {e}"))
}

#[tauri::command]
fn vault_create_entry(root: String, parent_path: String, name: String, entry_type: String) -> Result<String, String> {
    let root = vault_root(&root)?;
    if name.trim().is_empty() || name.contains('/') || name.contains('\\') || name == "." || name == ".." {
        return Err("Enter a valid name without path separators".into());
    }
    let parent = if parent_path.is_empty() { root.clone() } else {
        let p = existing_inside(&root, &parent_path)?;
        if !p.is_dir() || !p.starts_with(&root) { return Err("Invalid parent folder".into()); }
        p
    };
    let safe_name = if entry_type == "file" && !name.to_lowercase().ends_with(".md") { format!("{name}.md") } else { name };
    let target = parent.join(&safe_name);
    if target.exists() { return Err("An item with this name already exists".into()); }
    match entry_type.as_str() {
        "folder" => fs::create_dir(&target).map_err(|e| e.to_string())?,
        "file" => fs::write(&target, "# New note\n\n").map_err(|e| e.to_string())?,
        _ => return Err("Unknown entry type".into()),
    }
    let rel = target.strip_prefix(&root).map_err(|e| e.to_string())?;
    Ok(rel.to_string_lossy().replace('\\', "/"))
}

#[tauri::command]
fn vault_rename_entry(root: String, relative_path: String, new_name: String) -> Result<String, String> {
    let root = vault_root(&root)?;
    if new_name.trim().is_empty() || new_name.contains('/') || new_name.contains('\\') || new_name == "." || new_name == ".." {
        return Err("Enter a valid new name".into());
    }
    let source = existing_inside(&root, &relative_path)?;
    let original_name = source.file_name().and_then(|v| v.to_str()).unwrap_or("");
    let final_name = if source.is_file() && original_name.to_lowercase().ends_with(".md") && !new_name.to_lowercase().ends_with(".md") {
        format!("{new_name}.md")
    } else { new_name };
    let target = source.parent().ok_or("Cannot rename vault root")?.join(final_name);
    if target.exists() { return Err("An item with this name already exists".into()); }
    fs::rename(&source, &target).map_err(|e| e.to_string())?;
    Ok(target.strip_prefix(&root).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/"))
}

#[tauri::command]
fn vault_delete_entry(root: String, relative_path: String) -> Result<(), String> {
    let root = vault_root(&root)?;
    let target = existing_inside(&root, &relative_path)?;
    if target.is_dir() { fs::remove_dir_all(target).map_err(|e| e.to_string()) }
    else { fs::remove_file(target).map_err(|e| e.to_string()) }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            vault_read_dir, vault_read_file, vault_write_file,
            vault_create_entry, vault_rename_entry, vault_delete_entry
        ])
        .run(tauri::generate_context!())
        .expect("fallmuz2 failed to start");
}
