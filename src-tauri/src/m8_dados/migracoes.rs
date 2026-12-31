//! Leva o banco de uma versão antiga para a atual. A versão é a quantidade de migrações já feitas.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, TransactionBehavior};

use crate::arquivos;
use crate::erro::Erro;

/// Só cresce: migração que já saiu numa versão do app nunca muda.
pub const MIGRACOES: &[&str] = &[include_str!("migracoes/0001_aparelho.sql")];

const COPIAS_GUARDADAS: usize = 3;
const PREFIXO_DA_COPIA: &str = "versao-";

/// Ou entram todas as que faltam, ou nenhuma: se uma falha, o banco fica como estava.
pub fn aplicar(conexao: &mut Connection, copias: &Path, todas: &[&str]) -> Result<(), Erro> {
    if versao_conhecida(conexao, todas.len())? == todas.len() {
        return Ok(());
    }
    // Pega a vez antes da cópia: com o app aberto duas vezes, o segundo espera e já acha tudo pronto
    let transacao = conexao.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let antes = versao_conhecida(&transacao, todas.len())?;
    if antes > 0 && antes < todas.len() {
        copiar(&transacao, copias, antes)?;
    }
    for sql in todas.iter().skip(antes) {
        transacao.execute_batch(sql)?;
    }
    transacao.pragma_update(None, "user_version", todas.len() as u32)?;
    Ok(transacao.commit()?)
}

fn versao_conhecida(conexao: &Connection, ultima: usize) -> Result<usize, Erro> {
    let versao: u32 = conexao.pragma_query_value(None, "user_version", |linha| linha.get(0))?;
    if versao as usize <= ultima {
        return Ok(versao as usize);
    }
    Err(Erro {
        codigo: "versao_mais_nova".into(),
        mensagem: "Os seus dados são de uma versão mais nova do app. Atualize o app para abrir.",
    })
}

// Escreve com outro nome e só troca no fim: cópia pela metade nunca toma o lugar de uma boa
fn copiar(conexao: &Connection, copias: &Path, versao: usize) -> Result<(), Erro> {
    fs::create_dir_all(copias)?;
    let provisoria = copias.join("provisoria.db");
    if provisoria.exists() {
        fs::remove_file(&provisoria)?;
    }
    let sem_arquivo = || rusqlite::Error::InvalidPath(PathBuf::new());
    // Por outra conexão, porque o SQLite não copia dentro da transação que segura a vez
    let leitora = Connection::open(conexao.path().ok_or_else(sem_arquivo)?)?;
    leitora.execute("VACUUM INTO ?1", [provisoria.to_string_lossy()])?;
    fs::rename(
        &provisoria,
        copias.join(format!("{PREFIXO_DA_COPIA}{versao:04}.db")),
    )?;
    apagar_antigas(copias)?;
    Ok(())
}

/// Da versão mais antiga para a mais nova. Só a pasta que não existe conta como "nenhuma": qualquer outra falha é erro.
pub fn guardadas(copias: &Path) -> io::Result<Vec<PathBuf>> {
    if !copias.try_exists()? {
        return Ok(Vec::new());
    }
    arquivos::em_ordem(copias, |arquivo| {
        let nome = arquivo.file_name().unwrap_or_default();
        nome.to_string_lossy().starts_with(PREFIXO_DA_COPIA)
    })
}

// Cópia velha presa por outro programa sai na próxima vez: não é motivo para o app não abrir
fn apagar_antigas(copias: &Path) -> io::Result<()> {
    for antiga in guardadas(copias)?.iter().rev().skip(COPIAS_GUARDADAS) {
        if let Err(erro) = fs::remove_file(antiga) {
            eprintln!("não consegui apagar uma cópia antiga: {erro}");
        }
    }
    Ok(())
}
