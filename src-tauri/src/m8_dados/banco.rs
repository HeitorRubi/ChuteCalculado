//! Abre o banco e deixa ele pronto para o resto do app.

use std::path::Path;

use rusqlite::{Connection, ErrorCode, TransactionBehavior};

use super::migracoes::{self, MIGRACOES};
use crate::erro::Erro;
use crate::relogio;

pub const ARQUIVO: &str = "chute.db";

pub fn abrir(pasta: &Path) -> Result<Connection, Erro> {
    let (arquivo, copias) = (pasta.join(ARQUIVO), pasta.join("copias"));
    // Só tem cópia quem já teve dados: criar um banco vazio aqui esconderia a perda
    if !arquivo.try_exists()? && !migracoes::guardadas(&copias)?.is_empty() {
        return Err(Erro {
            codigo: "banco_sumiu".into(),
            mensagem: "O arquivo dos seus dados sumiu, e não criei outro no lugar. Feche o app e procure por chute.db na Lixeira. Se não estiver lá, não apague nada: há uma cópia guardada na pasta de dados do app.",
        });
    }
    let mut conexao = Connection::open(arquivo)?;
    migracoes::aplicar(&mut conexao, &copias, MIGRACOES)?;
    identificar_aparelho(&mut conexao)?;
    Ok(conexao)
}

// Na segunda vez não muda nada: o aparelho tem um id só, para sempre
fn identificar_aparelho(conexao: &mut Connection) -> rusqlite::Result<()> {
    let transacao = conexao.transaction_with_behavior(TransactionBehavior::Immediate)?;
    transacao.execute(
        "INSERT OR IGNORE INTO neste_aparelho VALUES ('id', lower(hex(randomblob(16))))",
        [],
    )?;
    transacao.execute(
        "INSERT OR IGNORE INTO aparelhos (id, aparelho, aconteceu_em, mudou_em)
         SELECT valor, valor, ?1, ?1 FROM neste_aparelho WHERE chave = 'id'",
        [relogio::escrever(relogio::agora())],
    )?;
    transacao.commit()
}

impl From<rusqlite::Error> for Erro {
    fn from(erro: rusqlite::Error) -> Self {
        match erro.sqlite_error_code() {
            Some(ErrorCode::DatabaseBusy) => Erro {
                codigo: "banco_DatabaseBusy".into(),
                mensagem: "Outro programa está usando os seus dados. Feche o que estiver aberto e abra o app de novo.",
            },
            Some(causa) => falha_ao_abrir(format!("banco_{causa:?}")),
            None => falha_ao_abrir("banco".into()),
        }
    }
}

impl From<std::io::Error> for Erro {
    fn from(erro: std::io::Error) -> Self {
        falha_ao_abrir(format!("arquivo_{:?}", erro.kind()))
    }
}

fn falha_ao_abrir(codigo: String) -> Erro {
    Erro {
        codigo,
        mensagem: "Não consegui abrir os seus dados, e não mexi neles. Veja se há espaço no disco e abra o app de novo.",
    }
}
