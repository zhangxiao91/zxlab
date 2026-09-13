mod pocket;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, Size, State,
    WebviewWindow, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;

const SMALL_SIZE: (f64, f64) = (148.0, 180.0);
const MEDIUM_SIZE: (f64, f64) = (176.0, 210.0);
const LARGE_SIZE: (f64, f64) = (208.0, 250.0);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PetPreferences {
    #[serde(default)]
    quiet: bool,
    #[serde(default = "default_size")]
    size: String,
    #[serde(default)]
    launch_at_login: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    y: Option<i32>,
}

impl Default for PetPreferences {
    fn default() -> Self {
        Self {
            quiet: false,
            size: default_size(),
            launch_at_login: false,
            x: None,
            y: None,
        }
    }
}

struct RuntimeState {
    preferences: Mutex<PetPreferences>,
    path: PathBuf,
    pocket_origin: Mutex<Option<PhysicalPosition<i32>>>,
    hit_regions: Mutex<Vec<HitRegion>>,
}

fn default_size() -> String {
    "medium".to_string()
}

fn window_size(size: &str) -> (f64, f64) {
    match size {
        "small" => SMALL_SIZE,
        "large" => LARGE_SIZE,
        _ => MEDIUM_SIZE,
    }
}

fn read_preferences(path: &Path) -> PetPreferences {
    fs::read_to_string(path)
        .ok()
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default()
}

fn write_preferences(path: &Path, preferences: &PetPreferences) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let value = serde_json::to_string_pretty(preferences).map_err(|error| error.to_string())?;
    fs::write(path, value).map_err(|error| error.to_string())
}

fn emit_preferences(app: &AppHandle, preferences: &PetPreferences) {
    let _ = app.emit("preferences-changed", preferences);
}

fn emit_error(app: &AppHandle, message: impl Into<String>) {
    let _ = app.emit("boopi-error", message.into());
}

fn persist_preferences(app: &AppHandle, update: impl FnOnce(&mut PetPreferences)) {
    let state = app.state::<RuntimeState>();
    let Ok(mut preferences) = state.preferences.lock() else {
        emit_error(app, "Boopi 无法更新本地设置。");
        return;
    };
    update(&mut preferences);
    if let Err(error) = write_preferences(&state.path, &preferences) {
        emit_error(app, format!("Boopi 无法保存本地设置：{error}"));
    }
    emit_preferences(app, &preferences);
}

fn resize_window(window: &WebviewWindow, size: &str) -> Result<(), String> {
    let (width, height) = window_size(size);
    window
        .set_size(Size::Logical(LogicalSize::new(width, height)))
        .map_err(|error| error.to_string())
}

fn place_window(window: &WebviewWindow, preferences: &PetPreferences) -> Result<(), String> {
    if let (Some(x), Some(y)) = (preferences.x, preferences.y) {
        return window
            .set_position(Position::Physical(PhysicalPosition::new(x, y)))
            .map_err(|error| error.to_string());
    }

    let Some(monitor) = window.primary_monitor().map_err(|error| error.to_string())? else {
        return Ok(());
    };
    let work_area = monitor.work_area();
    let outer = window.outer_size().map_err(|error| error.to_string())?;
    let x = work_area.position.x + work_area.size.width as i32 - outer.width as i32 - 28;
    let y = work_area.position.y + work_area.size.height as i32 - outer.height as i32 - 32;
    window
        .set_position(Position::Physical(PhysicalPosition::new(x, y)))
        .map_err(|error| error.to_string())
}

fn toggle_window(window: &WebviewWindow, toggle_item: &MenuItem<tauri::Wry>) {
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        let _ = toggle_item.set_text("显示 Boopi");
    } else {
        let _ = window.show();
        let _ = toggle_item.set_text("隐藏 Boopi");
    }
}

#[tauri::command]
fn get_preferences(state: State<'_, RuntimeState>) -> Result<PetPreferences, String> {
    state
        .preferences
        .lock()
        .map(|preferences| preferences.clone())
        .map_err(|_| "Boopi 无法读取本地设置。".to_string())
}

#[tauri::command]
fn start_pet_drag(window: WebviewWindow) -> Result<(), String> {
    let state = window.state::<RuntimeState>();
    if state.pocket_origin.lock().map_err(|e| e.to_string())?.is_some() { return Ok(()); }
    window.start_dragging().map_err(|error| error.to_string())
}

#[tauri::command]
fn save_current_position(
    app: AppHandle,
    window: WebviewWindow,
) -> Result<(), String> {
    let position = window.outer_position().map_err(|error| error.to_string())?;
    persist_preferences(&app, |preferences| {
        preferences.x = Some(position.x);
        preferences.y = Some(position.y);
    });
    Ok(())
}

#[derive(Clone, Deserialize)]
struct HitRegion { x: f64, y: f64, width: f64, height: f64 }
#[tauri::command]
fn set_pocket_regions(state: State<'_, RuntimeState>, regions: Vec<HitRegion>) -> Result<(), String> {
    if regions.len() > 12 || regions.iter().any(|r| ![r.x, r.y, r.width, r.height].iter().all(|n| n.is_finite()) || r.width < 0.0 || r.height < 0.0) {
        return Err("无效窗口区域".into());
    }
    *state.hit_regions.lock().map_err(|e| e.to_string())? = regions;
    Ok(())
}

#[tauri::command]
fn set_pocket_expanded(window: WebviewWindow, state: State<'_, RuntimeState>, expanded: bool) -> Result<(), String> {
    let mut origin = state.pocket_origin.lock().map_err(|e| e.to_string())?;
    if expanded == origin.is_some() { return Ok(()); }
    let preferences = state.preferences.lock().map_err(|e| e.to_string())?;
    let old_size = window.outer_size().map_err(|e| e.to_string())?;
    let old_position = window.outer_position().map_err(|e| e.to_string())?;
    let factor = window.scale_factor().map_err(|e| e.to_string())?;
    let (width, height) = if expanded { (360.0, 560.0) } else { window_size(&preferences.size) };
    let position = if expanded {
        let x = old_position.x + (old_size.width as i32 - (width * factor).round() as i32) / 2;
        let y = old_position.y + old_size.height as i32 - (height * factor).round() as i32;
        if let Some(monitor) = window.current_monitor().map_err(|e| e.to_string())? {
            let area = monitor.work_area();
            PhysicalPosition::new(
                x.clamp(area.position.x, (area.position.x + area.size.width as i32 - (width * factor) as i32).max(area.position.x)),
                y.clamp(area.position.y, (area.position.y + area.size.height as i32 - (height * factor) as i32).max(area.position.y)),
            )
        } else { PhysicalPosition::new(x, y) }
    } else { origin.unwrap_or(old_position) };
    window.set_size(LogicalSize::new(width, height)).map_err(|e| e.to_string())?;
    if let Err(error) = window.set_position(position) {
        let _ = window.set_size(old_size);
        return Err(error.to_string());
    }
    *origin = if expanded { Some(old_position) } else { None };
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            get_preferences,
            start_pet_drag,
            save_current_position,
            set_pocket_expanded,
            set_pocket_regions,
            pocket::pocket_list,
            pocket::pocket_store,
            pocket::pocket_action,
            pocket::pocket_drag_text
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let config_dir = app.path().app_config_dir()?;
            app.manage(pocket::Pocket { root: app.path().app_data_dir()?.join("pocket"), lock: Mutex::new(()) });
            let preferences_path = config_dir.join("boopi.json");
            let mut preferences = read_preferences(&preferences_path);
            preferences.launch_at_login = app.autolaunch().is_enabled().unwrap_or(false);
            app.manage(RuntimeState {
                preferences: Mutex::new(preferences.clone()),
                path: preferences_path,
                pocket_origin: Mutex::new(None),
                hit_regions: Mutex::new(Vec::new()),
            });

            let window = app
                .get_webview_window("main")
                .ok_or_else(|| std::io::Error::other("Boopi window is missing"))?;
            resize_window(&window, &preferences.size)
                .map_err(std::io::Error::other)?;
            place_window(&window, &preferences)
                .map_err(std::io::Error::other)?;

            let toggle_item = MenuItem::with_id(
                app,
                "toggle",
                "隐藏 Boopi",
                true,
                None::<&str>,
            )?;
            let quiet_item = CheckMenuItem::with_id(
                app,
                "quiet",
                "安静模式",
                true,
                preferences.quiet,
                None::<&str>,
            )?;
            let size_small = CheckMenuItem::with_id(
                app,
                "size-small",
                "小",
                true,
                preferences.size == "small",
                None::<&str>,
            )?;
            let size_medium = CheckMenuItem::with_id(
                app,
                "size-medium",
                "中",
                true,
                preferences.size == "medium",
                None::<&str>,
            )?;
            let size_large = CheckMenuItem::with_id(
                app,
                "size-large",
                "大",
                true,
                preferences.size == "large",
                None::<&str>,
            )?;
            let size_menu = Submenu::with_items(
                app,
                "尺寸",
                true,
                &[&size_small, &size_medium, &size_large],
            )?;
            let autostart_item = CheckMenuItem::with_id(
                app,
                "autostart",
                "登录时启动",
                true,
                preferences.launch_at_login,
                None::<&str>,
            )?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(
                app,
                "quit",
                "退出 Boopi",
                true,
                None::<&str>,
            )?;
            let menu = Menu::with_items(
                app,
                &[
                    &toggle_item,
                    &quiet_item,
                    &size_menu,
                    &autostart_item,
                    &separator,
                    &quit_item,
                ],
            )?;

            let menu_toggle = toggle_item.clone();
            let menu_quiet = quiet_item.clone();
            let menu_small = size_small.clone();
            let menu_medium = size_medium.clone();
            let menu_large = size_large.clone();
            let menu_autostart = autostart_item.clone();
            let tray_toggle = toggle_item.clone();
            let icon = tauri::include_image!("icons/tray-icon.png");

            TrayIconBuilder::with_id("boopi-tray")
                .tooltip("Boopi")
                .icon(icon)
                .icon_as_template(false)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| {
                    let Some(window) = app.get_webview_window("main") else {
                        return;
                    };
                    match event.id.as_ref() {
                        "toggle" => toggle_window(&window, &menu_toggle),
                        "quiet" => {
                            let quiet = menu_quiet.is_checked().unwrap_or(false);
                            persist_preferences(app, |preferences| preferences.quiet = quiet);
                        }
                        "size-small" | "size-medium" | "size-large" => {
                            let size = event.id.as_ref().trim_start_matches("size-");
                            let _ = menu_small.set_checked(size == "small");
                            let _ = menu_medium.set_checked(size == "medium");
                            let _ = menu_large.set_checked(size == "large");
                            let _ = set_pocket_expanded(window.clone(), app.state::<RuntimeState>(), false);
                            if let Err(error) = resize_window(&window, size) {
                                emit_error(app, format!("Boopi 无法调整尺寸：{error}"));
                                return;
                            }
                            persist_preferences(app, |preferences| {
                                preferences.size = size.to_string()
                            });
                        }
                        "autostart" => {
                            let enabled = menu_autostart.is_checked().unwrap_or(false);
                            let result = if enabled {
                                app.autolaunch().enable()
                            } else {
                                app.autolaunch().disable()
                            };
                            if let Err(error) = result {
                                let _ = menu_autostart.set_checked(!enabled);
                                emit_error(app, format!("Boopi 无法更新开机启动：{error}"));
                                return;
                            }
                            persist_preferences(app, |preferences| {
                                preferences.launch_at_login = enabled
                            });
                        }
                        "quit" => app.exit(0),
                        _ => {}
                    }
                })
                .on_tray_icon_event(move |tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            toggle_window(&window, &tray_toggle);
                        }
                    }
                })
                .build(app)?;

            // Hit-test the transparent window without Accessibility or screen capture.
            // Cursor polling also restores events when the cursor re-enters a visible control.
            let hit_window = window.clone();
            let hit_app = app.handle().clone();
            std::thread::spawn(move || {
                let mut ignored = false;
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(80));
                    if !hit_window.is_visible().unwrap_or(false) { continue; }
                    let (Ok(cursor), Ok(position), Ok(factor)) = (hit_window.cursor_position(), hit_window.outer_position(), hit_window.scale_factor()) else { continue; };
                    let state = hit_app.state::<RuntimeState>();
                    let Ok(regions) = state.hit_regions.lock() else { continue; };
                    if regions.is_empty() { continue; }
                    let x = (cursor.x - position.x as f64) / factor;
                    let y = (cursor.y - position.y as f64) / factor;
                    let next = !regions.iter().any(|r| x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height);
                    drop(regions);
                    if next != ignored && hit_window.set_ignore_cursor_events(next).is_ok() { ignored = next; }
                }
            });
            window.show()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("failed to run Boopi");
}
