//! M8: os dados da pessoa. O banco só é aberto aqui.

mod banco;
mod migracoes;
mod relatorio;
#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use rusqlite::Connection;
use tauri::State;

use crate::erro::Erro;
use crate::registro::Registro;
pub use relatorio::PastaDoRelatorio;

pub struct Dados {
    pasta: PathBuf,
    banco: Mutex<Option<Connection>>,
}

impl Dados {
    pub fn em(pasta: PathBuf) -> Self {
        Self {
            pasta,
            banco: Mutex::new(None),
        }
    }

    fn abrir(&self) -> Result<(), Erro> {
        let mut banco = self.banco.lock().unwrap_or_else(PoisonError::into_inner);
        if banco.is_none() {
            *banco = Some(banco::abrir(&self.pasta)?);
        }
        Ok(())
    }
}

#[tauri::command(async)]
pub fn abrir_dados(registro: State<Registro>, dados: State<Dados>) -> Result<(), Erro> {
    registro.acao("M8_1", "abrir_dados", || dados.abrir())
}

#[tauri::command(async)]
pub fn salvar_relatorio(
    registro: State<Registro>,
    pasta: State<PastaDoRelatorio>,
) -> Result<String, Erro> {
    registro.acao("M8_14", "salvar_relatorio", || {
        relatorio::salvar(&pasta.0, &registro)
    })
}
