use std::path::{Path, PathBuf};
use std::process::Command;

fn resolve_confined_path(workspace_root: &str, relative: &str) -> Result<PathBuf, String> {
    if relative.contains("..") || relative.contains('\0') {
        return Err("Path traversal rejected by NEXUS Desktop sandbox".into());
    }
    let root = Path::new(workspace_root)
        .canonicalize()
        .map_err(|e| format!("Invalid workspace root: {e}"))?;
    let target = root.join(relative);
    if !target.starts_with(&root) {
        return Err("Path escapes workspace root".into());
    }
    Ok(target)
}

#[tauri::command]
fn nexus_read_local_file(workspace_root: String, relative_path: String) -> Result<String, String> {
    let target = resolve_confined_path(&workspace_root, &relative_path)?;
    std::fs::read_to_string(target).map_err(|e| e.to_string())
}

#[tauri::command]
fn nexus_write_local_file(
    workspace_root: String,
    relative_path: String,
    content: String,
) -> Result<(), String> {
    let target = resolve_confined_path(&workspace_root, &relative_path)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(target, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn nexus_exec_local_command(workspace_root: String, command: String) -> Result<String, String> {
    let root = Path::new(&workspace_root)
        .canonicalize()
        .map_err(|e| format!("Invalid workspace root: {e}"))?;
    let output = if cfg!(target_os = "windows") {
        Command::new("cmd")
            .args(["/C", &command])
            .current_dir(&root)
            .output()
    } else {
        Command::new("sh")
            .args(["-c", &command])
            .current_dir(&root)
            .output()
    }
    .map_err(|e| e.to_string())?;

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Ok(format!("{stdout}{stderr}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            nexus_read_local_file,
            nexus_write_local_file,
            nexus_exec_local_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running NEXUS desktop application");
}
