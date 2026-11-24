// Release builds on Windows use the GUI subsystem, so no console window opens behind the editor.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    h3nd0_lib::run();
}
