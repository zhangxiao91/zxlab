use std::{
    ffi::{c_char, CStr, CString},
    sync::OnceLock,
};
use tauri::{AppHandle, Manager};
static APP: OnceLock<AppHandle> = OnceLock::new();
extern "C" {
    fn boopi_native_boot(
        config: *const c_char,
        call: extern "C" fn(*const c_char) -> *mut c_char,
        free: extern "C" fn(*mut c_char),
    );
    fn boopi_native_action(action: *const c_char);
}
extern "C" fn release(pointer: *mut c_char) {
    if !pointer.is_null() {
        unsafe { drop(CString::from_raw(pointer)) }
    }
}
extern "C" fn call(pointer: *const c_char) -> *mut c_char {
    let result = std::panic::catch_unwind(|| -> Result<serde_json::Value, String> {
        if pointer.is_null() {
            return Err("缺少请求".into());
        }
        let input: serde_json::Value =
            serde_json::from_slice(unsafe { CStr::from_ptr(pointer) }.to_bytes())
                .map_err(|e| e.to_string())?;
        let app = APP.get().ok_or("应用尚未启动")?;
        let state = app.state::<crate::pocket::Pocket>();
        let _guard = state.lock.lock().map_err(|e| e.to_string())?;
        match input["op"].as_str() {
            Some("list") => {
                let items = crate::pocket::list(&state.root)?
                    .into_iter()
                    .map(|item| {
                        let path = if item.kind == "file" {
                            state.root.join(&item.id).join("files").join(&item.name)
                        } else {
                            state.root.join(&item.id).join("content.txt")
                        };
                        let mut value = serde_json::to_value(item).unwrap();
                        value["path"] = serde_json::json!(path);
                        value
                    })
                    .collect::<Vec<_>>();
                Ok(serde_json::json!({"items":items}))
            }
            Some("store") => {
                let item = crate::pocket::store(
                    &state.root,
                    input["path"].as_str().map(std::path::Path::new),
                    input["text"].as_str(),
                )?;
                Ok(serde_json::json!({"item":item}))
            }
            _ => Err("不支持的操作".into()),
        }
    });
    let value = match result {
        Ok(Ok(v)) => v,
        Ok(Err(error)) => serde_json::json!({"error":error}),
        Err(_) => serde_json::json!({"error":"存储操作未完成。"}),
    };
    CString::new(value.to_string()).unwrap().into_raw()
}
pub fn boot(app: &AppHandle, size: &str) -> Result<(), Box<dyn std::error::Error>> {
    let _ = APP.set(app.clone());
    let config = serde_json::json!({"root":app.path().app_data_dir()?.join("pocket"),"config":app.path().app_config_dir()?,"atlas":app.path().resource_dir()?.join("spritesheet.webp"),"size":size,"quiet":app.state::<crate::RuntimeState>().preferences.lock().map_err(|e| e.to_string())?.quiet,"legacyWindow":app.get_webview_window("main").ok_or("Missing window")?.ns_window()? as usize});
    let config = CString::new(config.to_string())?;
    unsafe { boopi_native_boot(config.as_ptr(), call, release) };
    Ok(())
}
pub fn action(value: &str) {
    if let Ok(value) = CString::new(value) {
        unsafe { boopi_native_action(value.as_ptr()) }
    }
}
