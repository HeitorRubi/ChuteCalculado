//! "Salvar relatório": um arquivo para a pessoa ler e mandar, se quiser. O app não envia nada.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Local};

use crate::erro::Erro;
use crate::registro::{Linha, Registro};
use crate::relogio;

const ACOES_NO_RELATORIO: usize = 500;

pub struct PastaDoRelatorio(pub PathBuf);

/// Devolve a frase que a tela mostra.
pub fn salvar(pasta: &Path, registro: &Registro) -> Result<String, Erro> {
    let agora = relogio::agora().with_timezone(&Local);
    let nome = agora.format("chutecalculado-relatorio-%Y-%m-%d-%H%M%S.txt");
    let nome = nome.to_string();
    // Registro que não dá para ler não impede: é quando o relatório mais ajuda
    let acoes = match registro.ultimas(ACOES_NO_RELATORIO) {
        Ok(linhas) => linhas.iter().map(em_frase).collect::<Vec<_>>().join("\n"),
        Err(erro) => format!("não deu para ler o registro ({:?})", erro.kind()),
    };
    fs::create_dir_all(pasta)
        .and_then(|()| fs::write(pasta.join(&nome), montar_texto(agora, &acoes)))
        .map_err(|erro| falha_ao_salvar(&erro))?;
    let lugar = pasta.file_name().unwrap_or_default().to_string_lossy();
    Ok(format!(
        "Relatório salvo na pasta {lugar}, com o nome {nome}. Nada foi enviado: leia e mande para alguém só se quiser."
    ))
}

fn montar_texto(agora: DateTime<Local>, acoes: &str) -> String {
    format!(
        "Relatório do ChuteCalculado, feito em {}\n\
         O app não enviou este arquivo para ninguém. Ele não tem questões, nomes, pastas nem respostas de IA.\n\n\
         Versão do app: {}\nSistema: {} {}\n\n\
         O que o app fez, do mais antigo ao mais novo:\n{}\n",
        agora.format("%d/%m/%Y às %H:%M"),
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
        acoes
    )
}

fn em_frase(linha: &Linha) -> String {
    let hora = DateTime::parse_from_rfc3339(&linha.h).map_or(linha.h.clone(), |hora| {
        let hora = hora.with_timezone(&Local);
        hora.format("%d/%m/%Y %H:%M:%S").to_string()
    });
    let fim = linha
        .erro
        .as_ref()
        .map_or("certo".into(), |e| format!("ERRO {e}"));
    let tela = linha
        .tela
        .map_or(String::new(), |t| format!("  tela {t:?}"));
    let (passo, acao, ms) = (&linha.passo, &linha.acao, linha.ms);
    format!("{hora}  {passo}  {acao}  {fim}  {ms} ms{tela}")
}

fn falha_ao_salvar(erro: &io::Error) -> Erro {
    Erro {
        codigo: format!("relatorio_{:?}", erro.kind()),
        mensagem: "Não consegui salvar o relatório. Veja se há espaço no disco e tente de novo.",
    }
}
