mod arquivos;
mod erro;
mod m8_dados;
mod pasta_de_dados;
mod registro;
mod relogio;
#[cfg(test)]
mod tests;

use std::error::Error;
use std::path::{Path, PathBuf};
use std::{fs, panic};

use tauri::{App, AppHandle, Manager, WebviewWindowBuilder};

use m8_dados::{Dados, PastaDoRelatorio};
use registro::Registro;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() -> Result<(), Box<dyn Error>> {
    let indicada = pasta_de_dados::indicada()?;
    let app = tauri::Builder::default()
        .setup(|app| preparar(app, indicada))
        .invoke_handler(tauri::generate_handler![
            m8_dados::abrir_dados,
            m8_dados::dicas_vistas,
            m8_dados::guardar_aparencia,
            m8_dados::guardar_dicas_vistas,
            m8_dados::letra_do_aparelho,
            m8_dados::salvar_relatorio,
            registro::abrir_tela,
            registro::tela_quebrou
        ]);
    #[cfg(feature = "passeio")]
    let app = app.plugin(tauri_plugin_wdio_webdriver::init());
    app.run(tauri::generate_context!())?;
    Ok(())
}

fn preparar(app: &mut App, indicada: Option<PathBuf>) -> Result<(), Box<dyn Error>> {
    let downloads = app.path().download_dir().ok();
    // Com a pasta indicada de fora, nem o relatório sai dela
    let relatorios = downloads.filter(|_| indicada.is_none());
    let dados = match indicada {
        Some(pasta) => pasta,
        None => app.path().app_local_data_dir()?,
    };
    fs::create_dir_all(&dados)?;
    // Antes da janela: a tela pede os dados assim que abre
    app.manage(Registro::em(dados.join("registros")));
    app.manage(PastaDoRelatorio(
        relatorios.unwrap_or_else(|| dados.join("relatorios")),
    ));
    app.manage(Dados::em(dados.clone()));
    anotar_paradas(app.handle().clone());
    abrir_janela(app, &dados)
}

fn anotar_paradas(app: AppHandle) {
    let de_sempre = panic::take_hook();
    panic::set_hook(Box::new(move |parada| {
        app.state::<Registro>().parada(parada.location());
        de_sempre(parada);
    }));
}

// A janela é aberta aqui, e não pelo tauri.conf.json, porque o WebView2 também grava: a pasta dele fica junto dos dados
fn abrir_janela(app: &App, dados: &Path) -> Result<(), Box<dyn Error>> {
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
