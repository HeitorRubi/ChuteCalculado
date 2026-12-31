//! M8: os dados da pessoa. O banco só é aberto aqui.

mod aparencia;
mod banco;
mod migracoes;
mod neste_aparelho;
mod relatorio;
#[cfg(test)]
mod tests;

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use rusqlite::Connection;
use tauri::State;

use crate::erro::Erro;
use crate::registro::{Registro, Tela};
use aparencia::Aparencia;
pub use relatorio::PastaDoRelatorio;

const APARENCIA: &str = "aparencia";
const DICAS_VISTAS: &str = "dicas_vistas";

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

    /// Devolve a aparência, porque é o que falta para a tela se desenhar pela primeira vez.
    fn abrir(&self) -> Result<Aparencia, Erro> {
        let mut banco = self.banco.lock().unwrap_or_else(PoisonError::into_inner);
        let conexao = match banco.take() {
            Some(aberta) => aberta,
            None => banco::abrir(&self.pasta)?,
        };
        Ok(neste_aparelho::ler(banco.insert(conexao), APARENCIA)?)
    }

    fn usar<T>(&self, fazer: impl FnOnce(&Connection) -> Result<T, Erro>) -> Result<T, Erro> {
        let banco = self.banco.lock().unwrap_or_else(PoisonError::into_inner);
        let fechado = || Erro {
            codigo: "banco_fechado".into(),
            mensagem: "Os seus dados não estão abertos. Feche o app e abra de novo.",
        };
        fazer(banco.as_ref().ok_or_else(fechado)?)
    }
}

#[tauri::command(async)]
pub fn abrir_dados(registro: State<Registro>, dados: State<Dados>) -> Result<Aparencia, Erro> {
    registro.acao("M8_1", "abrir_dados", || dados.abrir())
}

/// Separado de `abrir_dados`: o aviso de que os dados não abriram também tem que sair no tamanho certo.
#[tauri::command(async)]
pub fn letra_do_aparelho(registro: State<Registro>) -> Result<f64, Erro> {
    registro.acao("M8_15", "letra_do_aparelho", || {
        Ok(aparencia::letra_do_aparelho())
    })
}

#[tauri::command(async)]
pub fn guardar_aparencia(
    registro: State<Registro>,
    dados: State<Dados>,
    aparencia: Aparencia,
) -> Result<(), Erro> {
    registro.acao("M8_15", "guardar_aparencia", || {
        dados.usar(|conexao| neste_aparelho::guardar(conexao, APARENCIA, &aparencia))
    })
}

/// As telas em que a pessoa já clicou em "Entendi".
#[tauri::command(async)]
pub fn dicas_vistas(registro: State<Registro>, dados: State<Dados>) -> Result<Vec<Tela>, Erro> {
    registro.acao("M8_16", "dicas_vistas", || {
        dados.usar(|conexao| Ok(neste_aparelho::ler(conexao, DICAS_VISTAS)?))
    })
}

#[tauri::command(async)]
pub fn guardar_dicas_vistas(
    registro: State<Registro>,
    dados: State<Dados>,
    dicas: Vec<Tela>,
) -> Result<(), Erro> {
    registro.acao("M8_16", "guardar_dicas_vistas", || {
        dados.usar(|conexao| neste_aparelho::guardar(conexao, DICAS_VISTAS, &dicas))
    })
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
