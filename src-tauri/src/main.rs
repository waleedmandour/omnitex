// OmniTeX binary entry point. Defers to the library.
//
// `windows_subsystem = "windows"` hides the console window in release builds
// (learned from ScholarScribe v0.1.0-pre: it must live on the *binary* crate).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    omnitex_lib::run();
}
