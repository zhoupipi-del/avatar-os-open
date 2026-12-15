#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime, WebviewWindow};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

#[tauri::command]
fn set_ignore_cursor_events<R: Runtime>(window: WebviewWindow<R>, ignore: bool) -> Result<(), String> {
    window.set_ignore_cursor_events(ignore).map_err(|e| e.to_string())
}

/// 桌面环境轻感知：读取当前前台窗口标题（用于脱敏归类"写文档/写代码/看视频"等在场共情），
/// 并扫描可见顶层窗口中是否有正在播放歌曲的音乐播放器标题（用于空闲时跟随音乐轻微律动）。
#[tauri::command]
fn get_desktop_context() -> serde_json::Value {
    #[cfg(windows)]
    {
        desktop_context::sample()
    }
    #[cfg(target_os = "macos")]
    {
        macos_context::sample()
    }
    #[cfg(target_os = "linux")]
    {
        linux_context::sample()
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        serde_json::json!({
            "foregroundTitle": "",
            "musicTitle": serde_json::Value::Null,
        })
    }
}

#[cfg(target_os = "macos")]
mod macos_context {
    use std::process::Command;

    fn run_osascript(script: &str) -> String {
        Command::new("osascript")
            .args(["-e", script])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default()
    }

    pub fn sample() -> serde_json::Value {
        let fg = run_osascript(
            r#"tell application "System Events" to get name of first application process whose frontmost is true"#,
        );
        let spotify = run_osascript(
            r#"if application "Spotify" is running then tell application "Spotify" to if player state is playing then return (name of current track & " - " & artist of current track & " - Spotify")"#,
        );
        let music = if !spotify.is_empty() {
            Some(spotify)
        } else {
            let apple_music = run_osascript(
                r#"if application "Music" is running then tell application "Music" to if player state is playing then return (name of current track & " - " & artist of current track & " - Apple Music")"#,
            );
            if apple_music.is_empty() { None } else { Some(apple_music) }
        };
        serde_json::json!({
            "foregroundTitle": fg,
            "musicTitle": music,
        })
    }
}

#[cfg(target_os = "linux")]
mod linux_context {
    use std::process::Command;

    fn run_cmd(bin: &str, args: &[&str]) -> String {
        Command::new(bin)
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .unwrap_or_default()
    }

    pub fn sample() -> serde_json::Value {
        let fg = run_cmd("xdotool", &["getactivewindow", "getwindowname"]);
        let status = run_cmd("playerctl", &["status"]);
        let music = if status.eq_ignore_ascii_case("Playing") {
            let meta = run_cmd("playerctl", &["metadata", "--format", "{{title}} - {{artist}} - Spotify"]);
            if meta.is_empty() { None } else { Some(meta) }
        } else {
            None
        };
        serde_json::json!({
            "foregroundTitle": fg,
            "musicTitle": music,
        })
    }
}

#[cfg(windows)]
mod desktop_context {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, IsWindowVisible,
    };

    const MUSIC_PLAYERS: [&str; 8] = [
        "网易云音乐",
        "QQ音乐",
        "酷狗音乐",
        "汽水音乐",
        "Spotify",
        "Apple Music",
        "foobar2000",
        "MusicBee",
    ];

    unsafe fn read_window_title(hwnd: HWND) -> String {
        if hwnd.is_null() {
            return String::new();
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return String::new();
        }
        let cap = (len as usize).min(256) + 1;
        let mut buf: Vec<u16> = vec![0; cap];
        let read = GetWindowTextW(hwnd, buf.as_mut_ptr(), cap as i32);
        if read <= 0 {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..read as usize]).trim().to_string()
    }

    unsafe extern "system" fn enum_music_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let title = read_window_title(hwnd);
        if title.is_empty() {
            return 1;
        }
        for marker in MUSIC_PLAYERS {
            if title.contains(marker) && title != marker && (title.contains(" - ") || title.contains(" — ")) {
                let out = &mut *(lparam as *mut Option<String>);
                *out = Some(title);
                return 0; // 找到正在播放曲目的窗口即停止枚举
            }
        }
        1
    }

    pub fn sample() -> serde_json::Value {
        unsafe {
            let fg = read_window_title(GetForegroundWindow());
            let mut music: Option<String> = None;
            let _ = EnumWindows(
                Some(enum_music_proc),
                (&mut music as *mut Option<String>) as LPARAM,
            );
            serde_json::json!({
                "foregroundTitle": fg,
                "musicTitle": music,
            })
        }
    }
}

/// 全局鼠标钩子：用 Windows 低级鼠标钩子(WH_MOUSE_LL)捕获全屏光标坐标，
/// 通过 Tauri 事件 `global-mousemove` 推给前端，使桌面宠物能响应屏幕任意位置的鼠标移动。
#[cfg(windows)]
mod global_mouse {
    use std::os::raw::c_int;
    use std::ptr;
    use std::sync::OnceLock;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::time::Instant;

    use tauri::Emitter;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, POINT, WPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, GetCursorPos, GetMessageW, MSG, SetWindowsHookExW, UnhookWindowsHookEx,
        WH_MOUSE_LL,
    };

    // 仅设置一次，钩子回调线程读取
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    static EPOCH: OnceLock<Instant> = OnceLock::new();
    // 无锁节流：避免在 WH_MOUSE_LL 钩子内加锁引发系统级鼠标卡顿或 LowLevelHooksTimeout 脱钩（约 50fps）
    static LAST_EMIT_MS: AtomicU64 = AtomicU64::new(0);
    static ACTIVE: AtomicBool = AtomicBool::new(false);

    unsafe extern "system" fn mouse_proc(
        code: c_int,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        // Win32 规范：code < 0 必须立即透传给 CallNextHookEx，不做任何处理
        if code < 0 {
            return CallNextHookEx(ptr::null_mut(), code, wparam, lparam);
        }
        // 低级鼠标钩子仅处理 WM_MOUSEMOVE(0x0200)
        if (wparam as u32) == 0x0200 {
            if let Some(app) = APP.get() {
                let epoch = EPOCH.get_or_init(Instant::now);
                // +1 确保 0 仅表示"尚未发射过"
                let now_ms = (epoch.elapsed().as_millis() as u64).saturating_add(1);
                let prev_ms = LAST_EMIT_MS.load(Ordering::Relaxed);
                if prev_ms == 0 || now_ms.saturating_sub(prev_ms) >= 20 {
                    LAST_EMIT_MS.store(now_ms, Ordering::Relaxed);
                    let mut pt: POINT = std::mem::zeroed();
                    if GetCursorPos(&mut pt) != 0 {
                        let _ = app.emit(
                            "global-mousemove",
                            serde_json::json!({ "x": pt.x, "y": pt.y }),
                        );
                    }
                }
            }
        }
        CallNextHookEx(ptr::null_mut(), code, wparam, lparam)
    }

    /// 在独立线程内安装全局鼠标钩子并运行消息循环（WH_MOUSE_LL 回调由安装它的线程消息泵派发）。
    pub fn start(app: tauri::AppHandle) {
        if ACTIVE.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = APP.set(app);
        let _ = EPOCH.get_or_init(Instant::now);
        std::thread::spawn(|| {
            unsafe {
                let hook = SetWindowsHookExW(
                    WH_MOUSE_LL,
                    Some(mouse_proc),
                    ptr::null_mut(),
                    0,
                );
                if hook.is_null() {
                    ACTIVE.store(false, Ordering::SeqCst);
                    eprintln!("[global-mouse] SetWindowsHookExW failed");
                    return;
                }
                let mut msg: MSG = std::mem::zeroed();
                // GetMessageW > 0 表示收到正常消息；0 为 WM_QUIT，-1 为错误
                while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
                    // 低级鼠标钩子消息在此线程投递，无需 Translate/Dispatch
                }
                let _ = UnhookWindowsHookEx(hook);
            }
        });
    }
}

/// 显示 / 隐藏主窗口（托盘左键 & 菜单共用）。
fn toggle_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let visible = window.is_visible().unwrap_or(true);
        if visible {
            let _ = window.hide();
        } else {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }
}

/// 退出：走窗口 close 请求，让前端 onCloseRequested 先 flush 关系持久化再 destroy；
/// 窗口已不存在时直接退出进程。
fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    match app.get_webview_window("main") {
        Some(window) => {
            if window.close().is_err() {
                app.exit(0);
            }
        }
        None => app.exit(0),
    }
}

/// 系统托盘：窗口无边框 + 不进任务栏（skipTaskbar），托盘是用户唯一的显示/隐藏/退出入口。
fn build_tray<R: Runtime>(app: &tauri::App<R>) -> tauri::Result<()> {
    // 名称跟随 tauri.conf.json 的 productName（送人时改成你的名字，托盘也会跟着变）
    let product = app
        .config()
        .product_name
        .clone()
        .unwrap_or_else(|| "AvatarOS".to_string());
    let toggle = MenuItem::with_id(app, "toggle", "显示 / 隐藏", true, None::<&str>)?;
    let on_top = CheckMenuItem::with_id(app, "on_top", "总在最前", true, true, None::<&str>)?;
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(app, "autostart", "开机自动启动", true, autostart_enabled, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", format!("退出 {product}"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle, &on_top, &autostart, &separator, &quit])?;

    let on_top_item = on_top.clone();
    let autostart_item = autostart.clone();
    let mut builder = TrayIconBuilder::with_id("avataros-tray")
        .tooltip(product.as_str())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "toggle" => toggle_main_window(app),
            "on_top" => {
                let checked = on_top_item.is_checked().unwrap_or(true);
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_always_on_top(checked);
                }
            }
            "autostart" => {
                let want = autostart_item.is_checked().unwrap_or(false);
                let launcher = app.autolaunch();
                let result = if want { launcher.enable() } else { launcher.disable() };
                if let Err(e) = result {
                    eprintln!("[autostart] toggle failed: {e}");
                    let _ = autostart_item.set_checked(launcher.is_enabled().unwrap_or(false));
                }
            }
            "quit" => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// 首次运行默认开启开机自启（陪伴类应用"每天都在"是核心体验），之后完全尊重托盘里的开关。
#[cfg_attr(debug_assertions, allow(dead_code))]
fn enable_autostart_on_first_run<R: Runtime>(app: &tauri::App<R>) {
    let Ok(dir) = app.path().app_data_dir() else { return };
    let marker = dir.join(".autostart-initialized");
    if marker.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    if let Err(e) = app.autolaunch().enable() {
        eprintln!("[autostart] enable on first run failed: {e}");
    }
    let _ = std::fs::write(&marker, b"1");
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        // 经 Rust 侧访问本机 Ollama：打包后页面来源是 http://tauri.localhost，
        // 不在 Ollama 默认 CORS 白名单里，WebView 直接 fetch 会被拦截
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![
            set_ignore_cursor_events,
            get_desktop_context
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_always_on_top(true);
            }
            // 开发模式下不写系统启动项（否则会把 debug 版本注册进开机启动）
            #[cfg(not(debug_assertions))]
            enable_autostart_on_first_run(app);
            if let Err(e) = build_tray(app) {
                eprintln!("[tray] failed to create system tray: {e}");
            }
            #[cfg(windows)]
            global_mouse::start(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
