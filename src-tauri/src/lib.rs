//! OmniTeX desktop shell (v0.1 pre-release).
//!
//! Thin Tauri 2 wrapper around the DOM-free TypeScript core: the conversion
//! engine ships as a `omnitex-cli` sidecar binary (built from
//! `dist/cli/omnitex.js` by `scripts/build-sidecar.mjs`), and the Rust side
//! only spawns it and returns JSON. Zero network in both layers — the CLI
//! core contains no HTTP client at all.

use serde_json::Value;
use tauri::Manager;
use tauri_plugin_shell::ShellExt;

/// Parse the sidecar's stdout. `convert --json` wraps its payload in
/// sentinel markers (human-readable lines precede it); `preflight --json`
/// prints a bare JSON document.
fn slice_json(stdout: &str) -> Result<Value, String> {
    if let Some(marker) = stdout.find("OMNITEX_JSON_BEGIN") {
        let start = stdout[marker..]
            .find('\n')
            .map(|i| marker + i + 1)
            .ok_or_else(|| "malformed sidecar output (no newline after sentinel)".to_string())?;
        let end = stdout[start..]
            .find("OMNITEX_JSON_END")
            .ok_or_else(|| "malformed sidecar output (no end sentinel)".to_string())?;
        serde_json::from_str(stdout[start..start + end].trim())
            .map_err(|e| format!("sidecar JSON parse failed: {e}"))
    } else {
        let start = stdout
            .find('{')
            .ok_or_else(|| "sidecar printed no JSON".to_string())?;
        let end = stdout
            .rfind('}')
            .ok_or_else(|| "sidecar printed no JSON".to_string())?;
        serde_json::from_str(&stdout[start..=end])
            .map_err(|e| format!("sidecar JSON parse failed: {e}"))
    }
}

/// Run the sidecar with args and return (parsed JSON, combined error tail).
async fn run_cli(app: &tauri::AppHandle, args: &[&str]) -> Result<Value, String> {
    let output = app
        .shell()
        .sidecar("omnitex-cli")
        .map_err(|e| format!("sidecar resolution failed: {e}"))?
        .args(args)
        .output()
        .await
        .map_err(|e| format!("sidecar spawn failed: {e}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let tail: String = stdout
            .lines()
            .chain(stderr.lines())
            .rev()
            .take(6)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n");
        return Err(format!("omnitex exited with {:?}\n{}", output.status, tail));
    }
    slice_json(&stdout)
}

#[tauri::command]
async fn run_preflight(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    run_cli(&app, &["preflight", &path, "--json"]).await
}

#[tauri::command]
async fn run_convert(
    app: tauri::AppHandle,
    path: String,
    target: String,
    out_dir: String,
    zip: bool,
    compile_check: bool,
) -> Result<Value, String> {
    let mut args: Vec<&str> = vec![
        "convert",
        path.as_str(),
        "--target",
        target.as_str(),
        "--out",
        out_dir.as_str(),
        "--json",
    ];
    if zip {
        args.push("--zip");
    }
    if compile_check {
        args.push("--compile-check");
    }
    run_cli(&app, &args).await
}

/// Default output folder: ~/OmniTeX-Output (created on demand by the CLI).
#[tauri::command]
fn home_dir(app: tauri::AppHandle) -> Result<String, String> {
    app.path()
        .home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

/// Reveal a folder or file in the OS file manager.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("explorer").arg(&path).spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(&path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(&path).spawn();
    result.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            run_preflight,
            run_convert,
            home_dir,
            reveal_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running OmniTeX");
}
