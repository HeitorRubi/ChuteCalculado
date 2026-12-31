//! As escolhas que valem só para este aparelho e nunca vão para outro.

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::erro::Erro;

pub fn ler<T: DeserializeOwned + Default>(
    conexao: &Connection,
    chave: &str,
) -> rusqlite::Result<T> {
    let sql = "SELECT valor FROM neste_aparelho WHERE chave = ?1";
    let guardada: Option<String> = conexao.query_row(sql, [chave], |l| l.get(0)).optional()?;
    // Escolha que esta versão não entende volta ao padrão: não é motivo para o app não abrir
    Ok(guardada
        .and_then(|texto| serde_json::from_str(&texto).ok())
        .unwrap_or_default())
}

pub fn guardar(conexao: &Connection, chave: &str, valor: &impl Serialize) -> Result<(), Erro> {
    let texto = serde_json::json!(valor).to_string();
    let sql = "INSERT OR REPLACE INTO neste_aparelho VALUES (?1, ?2)";
    conexao.execute(sql, [chave, &texto]).map_err(|erro| Erro {
        codigo: Erro::from(erro).codigo,
        mensagem: "Não consegui guardar a sua escolha. Clique nela de novo. Sem guardar, ela só vale até você fechar o app.",
    })?;
    Ok(())
}
