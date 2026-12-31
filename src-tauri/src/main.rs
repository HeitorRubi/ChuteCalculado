// Sem isto, a versão instalada abre uma janela preta de console junto no Windows
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() -> Result<(), Box<dyn std::error::Error>> {
    chutecalculado_lib::run()
}
