//! O registro de ações: uma linha por comando, num arquivo por dia. Todo comando passa por `acao`, e um teste confere isso.
//! Nada da pessoa entra aqui: do erro vai só o código, e nunca a mensagem, um caminho ou um texto dela.

#[cfg(test)]
mod tests;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::panic::Location;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::arquivos;
use crate::erro::Erro;
use crate::relogio;

const LIMITE_EM_BYTES: u64 = 5 * 1024 * 1024;
const PROVISORIO_DO_CORTE: &str = "cortado";

pub struct Registro {
    pasta: PathBuf,
    limite: u64,
    tela: Mutex<Option<Tela>>,
}

/// Lista fechada, para o registro nunca receber um texto qualquer da tela.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tela {
    Inicio,
    Configuracoes,
}

/// A tela troca sem o Rust. Isto só deixa a pista de onde a pessoa estava em cada ação.
#[tauri::command(async)]
pub fn abrir_tela(registro: State<Registro>, tela: Tela) -> Result<(), Erro> {
    registro.acao("M8_13", "abrir_tela", || {
        *registro.tela_aberta() = Some(tela);
        Ok(())
    })
}

/// Deixa a pista de uma tela que quebrou, como erro, porque ninguém tratou. Para quem chama, deu certo: a pista ficou.
#[tauri::command(async)]
pub fn tela_quebrou(registro: State<Registro>, tela: Tela) -> Result<(), Erro> {
    registro
        .acao("M8_13", "tela_quebrou", || {
            // Ela quebra ao abrir, e esta linha pode chegar antes da de `abrir_tela`
            *registro.tela_aberta() = Some(tela);
            Err(Erro {
                codigo: "tela_quebrou".into(),
                mensagem: "Esta tela teve um problema.",
            })
        })
        .or(Ok(()))
}

/// Os nomes curtos são os do arquivo. O significado de cada um está em `docs/tecnico.md`, em "Erros"
#[derive(Serialize, Deserialize)]
pub struct Linha {
    pub h: String,
    pub m: String,
    pub passo: String,
    pub acao: String,
    pub ok: bool,
    pub ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tela: Option<Tela>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub erro: Option<String>,
}

impl Registro {
    pub fn em(pasta: PathBuf) -> Self {
        Self {
            pasta,
            limite: LIMITE_EM_BYTES,
            tela: Mutex::new(None),
        }
    }

    /// Faz o que o comando pediu e anota como terminou. `passo` é o id do fluxograma.
    pub fn acao<T>(
        &self,
        passo: &str,
        nome: &str,
        fazer: impl FnOnce() -> Result<T, Erro>,
    ) -> Result<T, Erro> {
        let comecou = Instant::now();
        let resultado = fazer();
        let erro = resultado.as_ref().err().map(|e| e.codigo.clone());
        let ms = comecou.elapsed().as_millis() as u64;
        self.anotar(nova_linha(passo, nome, ms, erro));
        resultado
    }

    /// O app vai parar por um erro que ninguém tratou. Só o nome do arquivo, porque o caminho pode ter o nome de alguém.
    pub fn parada(&self, lugar: Option<&Location>) {
        let onde = lugar.map_or("sem_lugar".into(), |l| {
            let arquivo = l.file().rsplit(['/', '\\']).next().unwrap_or_default();
            format!("{arquivo}:{}", l.line())
        });
        self.anotar(nova_linha(
            "app",
            "parou",
            0,
            Some(format!("panico_{onde}")),
        ));
    }

    pub fn ultimas(&self, quantas: usize) -> io::Result<Vec<Linha>> {
        // Lê até sem a vez: com o disco cheio ela falha, e é aí que o relatório mais ajuda
        let _vez = self.pegar_a_vez().ok();
        let mut linhas = Vec::new();
        for arquivo in dias(&self.pasta)? {
            let texto = fs::read(arquivo)?;
            // Linha pela metade, de quando o PC desligou no meio, fica de fora
            linhas.extend(
                String::from_utf8_lossy(&texto)
                    .lines()
                    .filter_map(|l| serde_json::from_str(l).ok()),
            );
        }
        Ok(linhas.split_off(linhas.len().saturating_sub(quantas)))
    }

    fn tela_aberta(&self) -> MutexGuard<'_, Option<Tela>> {
        self.tela.lock().unwrap_or_else(PoisonError::into_inner)
    }

    // Falhar aqui nunca impede o que a pessoa pediu
    fn anotar(&self, mut linha: Linha) {
        linha.tela = *self.tela_aberta();
        if let Err(erro) = self.gravar(&linha) {
            eprintln!("não consegui gravar no registro: {erro}");
        }
    }

    // Por arquivo, para valer também entre dois apps abertos. Solta sozinha no fim, ou se o app morrer
    fn pegar_a_vez(&self) -> io::Result<File> {
        let vez = File::create(self.pasta.join("vez"))?;
        vez.lock()?;
        Ok(vez)
    }

    fn gravar(&self, linha: &Linha) -> io::Result<()> {
        fs::create_dir_all(&self.pasta)?;
        let _vez = self.pegar_a_vez()?;
        let dia = linha.h.split('T').next().unwrap_or_default();
        // A quebra vem antes: se a linha anterior ficou cortada, esta não gruda nela
        let texto = format!("\n{}", serde_json::to_string(linha)?);
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.pasta.join(format!("{dia}.jsonl")))?
            .write_all(texto.as_bytes())?;
        caber(&self.pasta, self.limite)
    }
}

fn nova_linha(passo: &str, nome: &str, ms: u64, erro: Option<String>) -> Linha {
    Linha {
        h: relogio::escrever(relogio::agora()),
        m: passo.split('_').next().unwrap_or_default().into(),
        passo: passo.into(),
        acao: nome.into(),
        ok: erro.is_none(),
        ms,
        tela: None,
        erro,
    }
}

/// Um arquivo por dia, do mais antigo ao mais novo.
fn dias(pasta: &Path) -> io::Result<Vec<PathBuf>> {
    arquivos::em_ordem(pasta, |a| a.extension().is_some_and(|e| e == "jsonl"))
}

// Saem os dias mais antigos, e o de hoje só é cortado se passar do limite sozinho
fn caber(pasta: &Path, limite: u64) -> io::Result<()> {
    // Sobrou de um corte em que o app morreu. A vez é deste app, então ninguém está usando
    let sobra = pasta.join(PROVISORIO_DO_CORTE);
    if sobra.exists() {
        fs::remove_file(sobra)?;
    }
    let mut tamanhos = Vec::new();
    for arquivo in dias(pasta)? {
        tamanhos.push((fs::metadata(&arquivo)?.len(), arquivo));
    }
    let mut total: u64 = tamanhos.iter().map(|(tamanho, _)| tamanho).sum();
    let hoje = tamanhos.pop();
    for (tamanho, antigo) in tamanhos {
        if total <= limite {
            return Ok(());
        }
        fs::remove_file(antigo)?;
        total -= tamanho;
    }
    match hoje {
        Some((_, hoje)) if total > limite => cortar(&hoje, limite as usize / 2),
        _ => Ok(()),
    }
}

/// Ficam as últimas linhas inteiras que cabem em `tamanho`.
fn cortar(arquivo: &Path, tamanho: usize) -> io::Result<()> {
    let texto = fs::read(arquivo)?;
    let sobra = texto.len().saturating_sub(tamanho);
    let fim_da_linha = texto[sobra..].iter().position(|letra| *letra == b'\n');
    let comeco = fim_da_linha.map_or(texto.len(), |fim| sobra + fim + 1);
    // Troca de uma vez: se o app morrer aqui, o registro do dia continua inteiro
    let novo = arquivo.with_file_name(PROVISORIO_DO_CORTE);
    fs::write(&novo, &texto[comeco..])?;
    fs::rename(novo, arquivo)
}
