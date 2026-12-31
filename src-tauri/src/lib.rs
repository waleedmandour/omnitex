//! OmniTeX desktop shell.
//!
//! Thin Tauri 2 wrapper around the DOM-free TypeScript core: the conversion
//! engine ships as a `omnitex-cli` sidecar binary (built from
//! `dist/cli/omnitex.js` by `scripts/build-sidecar.mjs`), and the Rust side
//! only spawns it and returns JSON. Zero network in both layers — the CLI
//! core contains no HTTP client at all. The bundled PDF engine (tectonic,
//! also an externalBin) and the curated TeX bundle (a Tauri resource) are
//! passed to the sidecar as explicit paths when PDF creation is requested.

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
async fn run_cli(app: &tauri::AppHandle, args: &[String]) -> Result<Value, String> {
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
    run_cli(&app, &["preflight".into(), path, "--json".into()]).await
}

/// Phase 4 item 28: template management from the shell — the same offline CLI
/// subcommands (template add/list/remove). Only vetted subcommands are
/// accepted; args are passed through to the sidecar verbatim.
#[tauri::command]
async fn run_template_cli(app: tauri::AppHandle, args: Vec<String>) -> Result<Value, String> {
    let allowed = ["add", "list", "remove"];
    if args.is_empty() || args[0] != "template" || args.get(1).map(|s| !allowed.contains(&s.as_str())).unwrap_or(true) {
        return Err("unsupported template command".into());
    }
    run_cli(&app, &args).await
}

#[tauri::command]
async fn run_convert(
    app: tauri::AppHandle,
    path: String,
    target: String,
    out_dir: String,
    zip: bool,
    create_pdf: bool,
    template: Option<String>,
) -> Result<Value, String> {
    let mut args: Vec<String> = vec![
        "convert".into(),
        path,
        "--target".into(),
        target,
        "--out".into(),
        out_dir,
        "--json".into(),
    ];
    if let Some(t) = template {
        args.push("--template".into());
        args.push(t);
    }
    if zip {
        args.push("--zip".into());
    }
    if create_pdf {
        args.push("--pdf".into());
        // The bundled engine (Tauri externalBin) and the curated TeX bundle
        // (Tauri resource) are passed as explicit paths so the sidecar never
        // has to guess the installer layout. Each is existence-checked: if a
        // piece is missing the sidecar skips the PDF with a clear message
        // instead of failing.
        let (triple, ext) = if cfg!(target_os = "windows") {
            ("x86_64-pc-windows-msvc", ".exe")
        } else if cfg!(target_os = "macos") {
            if cfg!(target_arch = "aarch64") {
                ("aarch64-apple-darwin", "")
            } else {
                ("x86_64-apple-darwin", "")
            }
        } else {
            ("x86_64-unknown-linux-gnu", "")
        };
        if let Some(exe_dir) = app.path().executable_dir().ok() {
            // Windows keeps the -<triple>.exe suffix; deb/macOS installs strip
            // it (usr/bin/tectonic, Contents/MacOS/tectonic).
            let candidates = [
                exe_dir.join(format!("tectonic-{triple}{ext}")),
                exe_dir.join(format!("tectonic{ext}")),
            ];
            if let Some(engine_path) = candidates.into_iter().find(|c| c.exists()) {
                args.push("--tectonic".into());
                args.push(engine_path.to_string_lossy().into_owned());
            }
        }
        if let Ok(res_dir) = app.path().resource_dir() {
            let bundle_path = res_dir.join("bundle.tar");
            if bundle_path.exists() {
                args.push("--bundle".into());
                args.push(bundle_path.to_string_lossy().into_owned());
            }
        }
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
            run_template_cli,
            home_dir,
            reveal_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running OmniTeX");
}
