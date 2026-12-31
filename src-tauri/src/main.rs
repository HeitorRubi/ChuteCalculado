// Sem isto, a versão instalada abre uma janela preta de console junto no Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() -> tauri::Result<()> {
    chutecalculado_lib::run()
}
