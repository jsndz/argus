#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, RunEvent,
};
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};

struct SidecarState(Mutex<Option<CommandChild>>);

fn stop_sidecar(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<SidecarState>() {
        if let Ok(mut guard) = state.0.lock() {
            if let Some(child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
}

fn spawn_argus_server(app: &tauri::AppHandle) {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));

    let mut cmd = match app.shell().sidecar("argus-server") {
        Ok(c) => c,
        Err(err) => {
            eprintln!("[Argus Desktop] Failed to prepare argus-server sidecar: {err}");
            return;
        }
    };

    cmd = cmd.env("ARGUS_PACKAGED", "1");
    if let Some(dir) = exe_dir {
        cmd = cmd.env("ARGUS_BIN_DIR", dir.to_string_lossy().to_string());
    }
    let public_dir = app
        .path()
        .resource_dir()
        .map(|dir| dir.join("public"));
    match public_dir {
        Ok(dir) if dir.join("admin.html").is_file() => {
            cmd = cmd.env("ARGUS_PUBLIC_DIR", dir.to_string_lossy().to_string());
        }
        _ if cfg!(debug_assertions) => {
            let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public");
            cmd = cmd.env("ARGUS_PUBLIC_DIR", dir.to_string_lossy().to_string());
        }
        _ => {
            eprintln!("[Argus Desktop] Bundled public/admin.html is missing");
            return;
        }
    }

    match cmd.spawn() {
        Ok((mut rx, child)) => {
            if let Some(state) = app.try_state::<SidecarState>() {
                if let Ok(mut guard) = state.0.lock() {
                    *guard = Some(child);
                }
            }
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(event) = rx.recv().await {
                    match event {
                        CommandEvent::Stdout(line) => {
                            let line = String::from_utf8_lossy(&line);
                            let line = line.trim_end();
                            println!("[argus-server] {line}");
                            if let Some(port) = line
                                .strip_prefix("ARGUS_DESKTOP_READY ")
                                .and_then(|value| value.parse::<u16>().ok())
                            {
                                if let Some(win) = app.get_webview_window("main") {
                                    let url = format!("http://127.0.0.1:{port}/admin?desktop=1");
                                    if let Ok(parsed) = url.parse() {
                                        if let Err(err) = win.navigate(parsed) {
                                            eprintln!("[Argus Desktop] Failed to open Studio: {err}");
                                        } else {
                                            println!("[Argus Desktop] Opening Studio on port {port}");
                                        }
                                    }
                                }
                            }
                        }
                        CommandEvent::Stderr(line) => {
                            eprintln!("[argus-server] {}", String::from_utf8_lossy(&line).trim_end());
                        }
                        CommandEvent::Error(err) => {
                            eprintln!("[argus-server error] {err}");
                        }
                        CommandEvent::Terminated(payload) => {
                            eprintln!("[argus-server exited] code={:?} signal={:?}", payload.code, payload.signal);
                            break;
                        }
                        _ => {}
                    }
                }
            });
        }
        Err(err) => {
            eprintln!("[Argus Desktop] Failed to spawn argus-server: {err}");
        }
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(SidecarState(Mutex::new(None)))
        .setup(|app| {
            spawn_argus_server(app.handle());

            let show_item = MenuItem::with_id(app, "show", "Show Argus", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray = TrayIconBuilder::new();
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.menu(&menu)
                .tooltip("Argus — LAN Video Broadcast")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        stop_sidecar(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Argus desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            stop_sidecar(app_handle);
        }
    });
}
