mod pasta_de_dados;

use std::error::Error;
use std::path::PathBuf;

use tauri::{App, Manager, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<(), Box<dyn Error>> {
    let indicada = pasta_de_dados::indicada()?;
    let app = tauri::Builder::default().setup(|app| abrir_janela(app, indicada));
    #[cfg(feature = "passeio")]
    let app = app.plugin(tauri_plugin_wdio_webdriver::init());
    app.run(tauri::generate_context!())?;
    Ok(())
}

// A janela é aberta aqui, e não pelo tauri.conf.json, porque o WebView2 também grava: a pasta dele fica junto dos dados
fn abrir_janela(app: &mut App, indicada: Option<PathBuf>) -> Result<(), Box<dyn Error>> {
    let dados = match indicada {
        Some(pasta) => pasta,
        None => app.path().app_local_data_dir()?,
    };
    let janela = app
        .config()
        .app
        .windows
        .first()
        .ok_or("tauri.conf.json está sem janela")?;
    WebviewWindowBuilder::from_config(app, janela)?
        .data_directory(dados.join("webview"))
        .build()?;
    Ok(())
}
