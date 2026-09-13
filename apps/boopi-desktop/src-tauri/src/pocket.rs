//! Each item is committed by renaming a complete directory; originals are never moved.
use serde::{Deserialize, Serialize};
use std::{fs, io::{Read, Write}, path::{Path, PathBuf}, process::{Command, Stdio}, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
use tauri::{Manager, State};

const MAX_FILE: u64 = 256 * 1024 * 1024;
const MAX_TEXT: usize = 2 * 1024 * 1024;
pub struct Pocket { pub root: PathBuf, pub lock: Mutex<()> }
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item { pub id: String, pub name: String, pub kind: String, pub created_at: u64, pub bytes: u64, pub text: Option<String> }
fn error(e: impl std::fmt::Display) -> String { e.to_string() }
fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit() || c == '-') { return Err("无效收藏编号".into()); } Ok(())
}
fn read_item(root: &Path, id: &str) -> Result<Item, String> {
    valid_id(id)?;
    serde_json::from_slice(&fs::read(root.join(id).join("item.json")).map_err(error)?).map_err(error)
}
pub(crate) fn list(root: &Path) -> Result<Vec<Item>, String> {
    if !root.exists() { return Ok(vec![]); }
    let mut items = vec![];
    for entry in fs::read_dir(root).map_err(error)? {
        let entry = entry.map_err(error)?;
        let id = entry.file_name().to_string_lossy().into_owned();
        if id.starts_with('.') { continue; }
        items.push(read_item(root, &id)?);
    }
    items.sort_by(|a,b| b.created_at.cmp(&a.created_at).then(b.id.cmp(&a.id)));
    Ok(items)
}
pub(crate) fn store(root: &Path, path: Option<&Path>, text: Option<&str>) -> Result<Item, String> {
    fs::create_dir_all(root).map_err(error)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(error)?;
    let id = format!("{}-{}", now.as_nanos(), std::process::id());
    let pending = root.join(format!(".{id}"));
    fs::create_dir(&pending).map_err(error)?;
    let result = (|| {
        let (name, kind, bytes, content) = if let Some(path) = path {
            let meta = fs::symlink_metadata(path).map_err(error)?;
            if !meta.is_file() { return Err("请拖入文件；文件夹请先压缩，暂不接收替身或符号链接。".into()); }
            if meta.len() > MAX_FILE { return Err("单个文件暂限 256 MB。".into()); }
            let name = path.file_name().ok_or("文件名无效")?.to_string_lossy().into_owned();
            let payload = pending.join("files");
            fs::create_dir(&payload).map_err(error)?;
            let source = fs::File::open(path).map_err(error)?;
            let mut target = fs::File::create(payload.join(&name)).map_err(error)?;
            let bytes = std::io::copy(&mut source.take(MAX_FILE + 1), &mut target).map_err(error)?;
            if bytes > MAX_FILE { return Err("单个文件暂限 256 MB。".into()); }
            target.sync_all().map_err(error)?;
            (name, "file".to_string(), bytes, None)
        } else {
            let content = text.ok_or("没有收到内容")?;
            if content.trim().is_empty() { return Err("没有收到内容".into()); }
            if content.len() > MAX_TEXT { return Err("文字暂限 2 MB。".into()); }
            let is_link = (content.starts_with("https://") || content.starts_with("http://")) && !content.chars().any(char::is_whitespace);
            let name: String = content.chars().take(80).collect();
            let mut file = fs::File::create(pending.join("content.txt")).map_err(error)?;
            file.write_all(content.as_bytes()).map_err(error)?;
            file.sync_all().map_err(error)?;
            (name, if is_link { "link" } else { "text" }.to_string(), content.len() as u64, Some(content.to_string()))
        };
        let item = Item { id: id.clone(), name, kind, created_at: now.as_millis() as u64, bytes, text: content };
        let mut metadata = fs::File::create(pending.join("item.json")).map_err(error)?;
        metadata.write_all(&serde_json::to_vec(&item).map_err(error)?).map_err(error)?;
        metadata.sync_all().map_err(error)?;
        fs::rename(&pending, root.join(&id)).map_err(error)?;
        Ok(item)
    })();
    if result.is_err() { let _ = fs::remove_dir_all(pending); }
    result
}
#[tauri::command]
pub fn pocket_list(state: State<'_, Pocket>) -> Result<Vec<Item>, String> { let _guard = state.lock.lock().map_err(error)?; list(&state.root) }
#[tauri::command]
pub async fn pocket_store(app: tauri::AppHandle, path: Option<String>, text: Option<String>) -> Result<Item, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Pocket>();
        let _guard = state.lock.lock().map_err(error)?;
        store(&state.root, path.as_deref().map(Path::new), text.as_deref())
    }).await.map_err(error)?
}
#[tauri::command]
pub fn pocket_action(state: State<'_, Pocket>, id: String, action: String) -> Result<(), String> {
    let _guard = state.lock.lock().map_err(error)?;
    let item = read_item(&state.root, &id)?;
    let status = match action.as_str() {
        "copy" => {
            let content = item.text.as_deref().ok_or("文件请使用 Finder 取回")?;
            let mut child = Command::new("/usr/bin/pbcopy").stdin(Stdio::piped()).spawn().map_err(error)?;
            child.stdin.take().ok_or("无法访问剪贴板")?.write_all(content.as_bytes()).map_err(error)?;
            child.wait().map_err(error)?
        }
        "reveal" => {
            let path = if item.kind == "file" { state.root.join(id).join("files").join(&item.name) } else { state.root.join(id).join("content.txt") };
            Command::new("/usr/bin/open").arg("-R").arg(path).status().map_err(error)?
        }
        "open" if item.kind == "link" => {
            let url = item.text.as_deref().ok_or("链接不存在")?;
            if !(url.starts_with("https://") || url.starts_with("http://")) { return Err("仅打开网页链接".into()); }
            Command::new("/usr/bin/open").arg(url).status().map_err(error)?
        }
        _ => return Err("不支持的操作".into()),
    };
    if status.success() { Ok(()) } else { Err("操作未完成，请重试。".into()) }
}

// Wry owns native drops on macOS, including text; read only the drag pasteboard
// after a user drop, never the general clipboard.
#[tauri::command]
pub fn pocket_drag_text() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeString, NSPasteboardTypeURL};
        let board = NSPasteboard::pasteboardWithName(unsafe { NSPasteboardNameDrag });
        board.stringForType(unsafe { NSPasteboardTypeURL })
            .or_else(|| board.stringForType(unsafe { NSPasteboardTypeString }))
            .map(|value| value.to_string())
            .ok_or_else(|| "这次没有收到文件、文字或链接；图片请先存成文件再拖入。".into())
    }
    #[cfg(not(target_os = "macos"))]
    Err("此版本仅支持 macOS 原生拖放。".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn temp() -> PathBuf { std::env::temp_dir().join(format!("boopi-test-{}", SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos())) }
    #[test]
    fn copied_file_survives_original_removal_and_same_names() {
        let root = temp(); fs::create_dir_all(&root).unwrap();
        let source = root.join("original.txt"); fs::write(&source, "first").unwrap();
        let pocket = root.join("pocket");
        let a = store(&pocket, Some(&source), None).unwrap();
        fs::write(&source, "second").unwrap(); let b = store(&pocket, Some(&source), None).unwrap();
        fs::remove_file(&source).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(fs::read_to_string(pocket.join(a.id).join("files/original.txt")).unwrap(), "first");
        assert_eq!(list(&pocket).unwrap().len(), 2); fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn text_link_limits_and_failed_write_leave_no_items() {
        let root = temp();
        assert_eq!(store(&root, None, Some("https://example.com/a?q=1")).unwrap().kind, "link");
        assert_eq!(store(&root, None, Some("hello\nworld")).unwrap().text.unwrap(), "hello\nworld");
        assert!(store(&root, None, Some("  ")).is_err());
        assert!(store(&root, None, Some(&"x".repeat(MAX_TEXT+1))).is_err());
        assert!(store(&root, Some(&root), None).is_err());
        assert_eq!(list(&root).unwrap().len(), 2);
        assert!(read_item(&root, "../other").is_err()); fs::remove_dir_all(root).unwrap();
    }
}
