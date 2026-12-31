use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::Connection;

use super::aparencia::Aparencia;
use super::banco::{self, ARQUIVO};
use super::migracoes::{self, MIGRACOES};
use super::neste_aparelho;
use super::relatorio;
use super::{APARENCIA, Dados};
use crate::registro::Registro;
use crate::tests::Pasta;

/// Um banco de cada versão que já existiu. Migração nova: guarde aqui o banco da versão dela
const BANCOS: &[&str] = &[include_str!("bancos/v1.sql")];

impl Pasta {
    fn com_banco(sql: &str) -> Self {
        let pasta = Self::nova();
        let conexao = Connection::open(pasta.0.join(ARQUIVO)).unwrap();
        conexao.execute_batch(sql).unwrap();
        pasta
    }

    fn banco(&self) -> Connection {
        Connection::open(self.0.join(ARQUIVO)).unwrap()
    }

    fn copias(&self) -> PathBuf {
        self.0.join("copias")
    }
}

/// O banco inteiro em texto: versão, tabelas e cada linha de cada tabela
fn retrato(conexao: &Connection) -> Vec<String> {
    let mut tudo = vec![format!("versão {}", versao(conexao))];
    let mut tabelas = conexao
        .prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' ORDER BY name")
        .unwrap();
    let tabelas: Vec<(String, String)> = tabelas
        .query_map([], |l| Ok((l.get(0)?, l.get(1)?)))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    for (nome, sql) in tabelas {
        tudo.push(sql);
        tudo.extend(linhas(conexao, &nome));
    }
    tudo
}

fn linhas(conexao: &Connection, tabela: &str) -> Vec<String> {
    let mut consulta = conexao
        .prepare(&format!("SELECT * FROM {tabela} ORDER BY 1"))
        .unwrap();
    let colunas = consulta.column_count();
    let linhas = consulta.query_map([], |linha| {
        let valores: Vec<_> = (0..colunas)
            .map(|c| format!("{:?}", linha.get_ref(c).unwrap()))
            .collect();
        Ok(valores.join(" | "))
    });
    linhas.unwrap().map(Result::unwrap).collect()
}

fn versao(conexao: &Connection) -> u32 {
    conexao
        .pragma_query_value(None, "user_version", |l| l.get(0))
        .unwrap()
}

fn nomes(pasta: &Path) -> Vec<String> {
    let mut nomes: Vec<_> = fs::read_dir(pasta)
        .unwrap()
        .map(|i| i.unwrap().file_name().into_string().unwrap())
        .collect();
    nomes.sort();
    nomes
}

#[test]
fn s8_03_banco_de_cada_versao_anterior_abre_com_tudo() {
    assert_eq!(BANCOS.len(), MIGRACOES.len(), "falta o banco de uma versão");
    for sql in BANCOS {
        let pasta = Pasta::com_banco(sql);
        let antes = linhas(&pasta.banco(), "aparelhos");
        let conexao = banco::abrir(&pasta.0).unwrap();
        assert_eq!(linhas(&conexao, "aparelhos"), antes);
        assert_eq!(versao(&conexao) as usize, MIGRACOES.len());
    }
}

#[test]
fn s8_03_migracao_nova_guarda_o_que_existia_e_faz_uma_copia() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let mut conexao = pasta.banco();
    let antes = retrato(&conexao);
    let novas = [
        MIGRACOES[0],
        "ALTER TABLE aparelhos ADD COLUMN apelido TEXT",
        "UPDATE aparelhos SET apelido = 'meu ' || id",
    ];
    migracoes::aplicar(&mut conexao, &pasta.copias(), &novas).unwrap();
    let apelidos = linhas(&conexao, "aparelhos");
    assert_eq!(apelidos.len(), 2);
    assert_eq!(versao(&conexao), 3);
    let copia = Connection::open(pasta.copias().join("versao-0001.db")).unwrap();
    assert_eq!(retrato(&copia), antes);
}

#[test]
fn s8_03_so_as_tres_ultimas_copias_ficam() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let mut conexao = pasta.banco();
    fs::create_dir_all(pasta.copias().join("pasta da pessoa")).unwrap();
    let mut todas = vec![MIGRACOES[0]];
    for _ in 0..4 {
        todas.push("UPDATE aparelhos SET mudou_em = mudou_em");
        migracoes::aplicar(&mut conexao, &pasta.copias(), &todas).unwrap();
    }
    assert_eq!(
        nomes(&pasta.copias()),
        [
            "pasta da pessoa",
            "versao-0002.db",
            "versao-0003.db",
            "versao-0004.db"
        ]
    );
}

#[test]
fn s8_03_banco_de_versao_mais_nova_nao_e_tocado() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    pasta
        .banco()
        .pragma_update(None, "user_version", 99)
        .unwrap();
    let arquivo = pasta.0.join(ARQUIVO);
    let antes = fs::read(&arquivo).unwrap();
    assert_eq!(
        banco::abrir(&pasta.0).unwrap_err().codigo,
        "versao_mais_nova"
    );
    assert!(fs::read(&arquivo).unwrap() == antes, "o arquivo mudou");
}

#[test]
fn s8_21_migracao_que_falha_deixa_o_banco_como_estava() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let mut conexao = pasta.banco();
    let antes = retrato(&conexao);
    let boa = "ALTER TABLE aparelhos ADD COLUMN apelido TEXT";
    let quebrada = "DELETE FROM aparelhos WHERE id = 'celular'; UPDATE nao_existe SET x = 1;";
    // Duas vezes: a pessoa abre o app de novo depois da falha
    for _ in 0..2 {
        migracoes::aplicar(
            &mut conexao,
            &pasta.copias(),
            &[MIGRACOES[0], boa, quebrada],
        )
        .unwrap_err();
        assert_eq!(retrato(&conexao), antes);
    }
    assert_eq!(nomes(&pasta.copias()), ["versao-0001.db"]);
    migracoes::aplicar(&mut conexao, &pasta.copias(), &[MIGRACOES[0], boa]).unwrap();
    assert_eq!(versao(&conexao), 2);
}

#[test]
fn s8_21_copia_interrompida_nao_atrapalha_a_proxima() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    fs::create_dir_all(pasta.copias()).unwrap();
    fs::write(pasta.copias().join("provisoria.db"), "pela metade").unwrap();
    let novas = [MIGRACOES[0], "UPDATE aparelhos SET mudou_em = mudou_em"];
    migracoes::aplicar(&mut pasta.banco(), &pasta.copias(), &novas).unwrap();
    assert_eq!(nomes(&pasta.copias()), ["versao-0001.db"]);
}

#[test]
fn abrir_de_novo_nao_muda_nada_no_banco() {
    let pasta = Pasta::nova();
    let primeira = retrato(&banco::abrir(&pasta.0).unwrap());
    assert_eq!(retrato(&banco::abrir(&pasta.0).unwrap()), primeira);
    let dados = Dados::em(pasta.0.clone());
    dados.abrir().unwrap();
    dados.abrir().unwrap();
    assert_eq!(linhas(&pasta.banco(), "aparelhos").len(), 1);
}

#[test]
fn arquivo_que_nao_e_banco_vira_aviso_e_fica_intacto() {
    let pasta = Pasta::nova();
    let estragado = "isto não é um banco, mas pode ser recuperado ".repeat(200);
    fs::write(pasta.0.join(ARQUIVO), &estragado).unwrap();
    let erro = banco::abrir(&pasta.0).unwrap_err();
    assert_eq!(erro.codigo, "banco_NotADatabase");
    assert_eq!(
        fs::read_to_string(pasta.0.join(ARQUIVO)).unwrap(),
        estragado
    );
}

#[test]
fn todo_registro_tem_id_aparelho_e_as_tres_horas() {
    let pasta = Pasta::nova();
    let conexao = banco::abrir(&pasta.0).unwrap();
    let sem_as_colunas: Vec<String> = conexao
        .prepare(
            "SELECT name FROM sqlite_schema t WHERE type = 'table' AND name <> 'neste_aparelho'
             AND 5 <> (SELECT count(*) FROM pragma_table_info(t.name) WHERE name IN
             ('id', 'aparelho', 'aconteceu_em', 'mudou_em', 'apagado_em'))",
        )
        .unwrap()
        .query_map([], |l| l.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert_eq!(sem_as_colunas, Vec::<String>::new());
}

#[test]
fn registro_de_aparelho_que_nao_existe_e_recusado() {
    let pasta = Pasta::nova();
    let conexao = banco::abrir(&pasta.0).unwrap();
    let orfao = "INSERT INTO aparelhos VALUES ('a', 'fantasma', '', '', NULL)";
    conexao.execute(orfao, []).unwrap_err();
}

#[test]
fn dois_apps_abrindo_juntos_atualizam_uma_vez_so() {
    let pasta = Pasta::nova();
    std::thread::scope(|s| {
        for _ in 0..4 {
            s.spawn(|| banco::abrir(&pasta.0).unwrap());
        }
    });
    assert_eq!(linhas(&pasta.banco(), "aparelhos").len(), 1);
}

// Um começa pouco depois do outro, para os atropelos caírem em momentos diferentes
#[test]
fn s8_r001_dois_apps_atualizando_juntos_abrem_e_guardam_a_copia_de_antes() {
    let todas = [
        MIGRACOES[0],
        "ALTER TABLE aparelhos ADD COLUMN apelido TEXT",
    ];
    for atraso in 0..20 {
        let pasta = Pasta::com_banco(BANCOS[0]);
        let antes = retrato(&pasta.banco());
        std::thread::scope(|s| {
            for espera in [0, atraso] {
                let (todas, pasta) = (&todas, &pasta);
                s.spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(espera));
                    migracoes::aplicar(&mut pasta.banco(), &pasta.copias(), todas).unwrap();
                });
            }
        });
        assert_eq!(versao(&pasta.banco()), 2);
        let copia = Connection::open(pasta.copias().join("versao-0001.db")).unwrap();
        assert_eq!(retrato(&copia), antes, "{atraso} ms de diferença");
    }
}

#[test]
fn banco_que_sumiu_com_copia_guardada_vira_aviso_e_nao_banco_vazio() {
    let pasta = Pasta::nova();
    fs::create_dir_all(pasta.copias()).unwrap();
    fs::write(pasta.copias().join("versao-0001.db"), "a cópia").unwrap();
    assert_eq!(banco::abrir(&pasta.0).unwrap_err().codigo, "banco_sumiu");
    assert!(!pasta.0.join(ARQUIVO).exists());
}

#[test]
fn s8_r003_banco_ocupado_por_outro_app_e_esperado_e_nao_vira_erro() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let outro = pasta.banco();
    outro.execute_batch("BEGIN IMMEDIATE").unwrap();
    std::thread::scope(|s| {
        let este = s.spawn(|| banco::abrir(&pasta.0).map(|_| ()));
        std::thread::sleep(std::time::Duration::from_millis(200));
        outro.execute_batch("COMMIT").unwrap();
        este.join().unwrap().unwrap();
    });
}

#[test]
fn banco_que_ninguem_solta_diz_que_outro_programa_esta_usando() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let outro = pasta.banco();
    outro.execute_batch("BEGIN IMMEDIATE").unwrap();
    let erro = banco::abrir(&pasta.0).unwrap_err();
    assert_eq!(erro.codigo, "banco_DatabaseBusy");
    assert!(erro.mensagem.starts_with("Outro programa"));
}

#[test]
fn copia_antiga_presa_por_outro_programa_nao_impede_de_abrir() {
    let pasta = Pasta::com_banco(BANCOS[0]);
    let mut conexao = pasta.banco();
    // Uma pasta com nome de cópia: apagar como arquivo falha, igual a uma cópia presa
    fs::create_dir_all(pasta.copias().join("versao-0000.db")).unwrap();
    let mut todas = vec![MIGRACOES[0]];
    for _ in 0..4 {
        todas.push("UPDATE aparelhos SET mudou_em = mudou_em");
        migracoes::aplicar(&mut conexao, &pasta.copias(), &todas).unwrap();
    }
    assert_eq!(versao(&conexao), 5);
    assert!(pasta.copias().join("versao-0000.db").exists());
}

#[test]
fn s0_11_relatorio_conta_o_que_houve_sem_nada_da_pessoa() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.join("registros"));
    let sumiu = std::io::Error::other(r"C:\Users\Maria\prova.pdf não abriu");
    registro
        .acao("M8_1", "abrir_dados", || Err::<(), _>(sumiu.into()))
        .unwrap_err();
    relatorio::salvar(&pasta.0.join("Downloads"), &registro).unwrap();
    let nome = nomes(&pasta.0.join("Downloads")).remove(0);
    let texto = fs::read_to_string(pasta.0.join("Downloads").join(nome)).unwrap();
    assert!(
        texto.contains("M8_1  abrir_dados  ERRO arquivo_Other"),
        "{texto}"
    );
    let conta = std::env::var("USERNAME").unwrap_or("Maria".into());
    for proibido in [
        "Maria",
        "prova",
        "Users",
        &conta,
        &*pasta.0.to_string_lossy(),
    ] {
        assert!(
            !texto.contains(proibido),
            "{proibido} está no relatório: {texto}"
        );
    }
}

#[test]
fn relatorio_sai_mesmo_sem_registro_e_avisa_quando_nao_da_para_salvar() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.join("nunca-gravou"));
    let frase = relatorio::salvar(&pasta.0.join("Downloads"), &registro).unwrap();
    assert!(frase.contains("na pasta Downloads") && frase.contains("Nada foi enviado"));
    fs::write(pasta.0.join("ocupada"), "um arquivo no lugar da pasta").unwrap();
    let erro = relatorio::salvar(&pasta.0.join("ocupada"), &registro).unwrap_err();
    assert!(erro.codigo.starts_with("relatorio_"));
}

#[test]
fn as_ultimas_acoes_vem_na_ordem_e_linha_pela_metade_fica_de_fora() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    for numero in 0..3 {
        registro
            .acao("M2_4", &format!("acao{numero}"), || Ok(()))
            .unwrap();
    }
    // Cortada no meio de uma letra com acento
    fs::write(pasta.0.join("2020-01-01.jsonl"), b"{\"h\":\"a\xc3").unwrap();
    let acoes = |quantas| -> Vec<String> {
        let linhas = registro.ultimas(quantas).unwrap();
        linhas.into_iter().map(|l| l.acao).collect()
    };
    assert_eq!(acoes(2), ["acao1", "acao2"]);
    assert_eq!(acoes(10).len(), 3);
}

#[test]
fn pasta_de_copias_vazia_nao_promete_uma_copia_que_nao_existe() {
    let pasta = Pasta::nova();
    fs::create_dir_all(pasta.copias()).unwrap();
    banco::abrir(&pasta.0).unwrap();
}

#[test]
fn s8_r005_copias_que_nao_dao_para_ler_nao_viram_banco_vazio() {
    let pasta = Pasta::nova();
    // Um arquivo no lugar da pasta: ler falha, como quando o Windows nega o acesso
    fs::write(pasta.copias(), "não dá para listar").unwrap();
    banco::abrir(&pasta.0).unwrap_err();
    assert!(!pasta.0.join(ARQUIVO).exists());
}

fn escolha(cor: &str, tema: &str, letra: &str) -> Aparencia {
    let texto = format!(r#"{{"cor":"{cor}","tema":"{tema}","letra":"{letra}"}}"#);
    serde_json::from_str(&texto).unwrap()
}

#[test]
fn s0_10_a_aparencia_continua_depois_de_fechar_o_app() {
    let pasta = Pasta::nova();
    let dados = Dados::em(pasta.0.clone());
    assert_eq!(dados.abrir().unwrap(), Aparencia::default());
    let nova = escolha("clara", "escuro", "muito_grande");
    dados
        .usar(|c| neste_aparelho::guardar(c, APARENCIA, &nova))
        .unwrap();
    drop(dados);
    let depois = Dados::em(pasta.0.clone()).abrir().unwrap();
    assert_eq!(depois, nova);
}

#[test]
fn s0_10_a_aparencia_fica_so_neste_aparelho() {
    let pasta = Pasta::nova();
    let conexao = banco::abrir(&pasta.0).unwrap();
    let antes = linhas(&conexao, "aparelhos");
    neste_aparelho::guardar(&conexao, APARENCIA, &escolha("capa", "claro", "grande")).unwrap();
    assert_eq!(linhas(&conexao, "aparelhos"), antes);
    assert_eq!(linhas(&conexao, "neste_aparelho").len(), 2);
}

#[test]
fn aparencia_que_esta_versao_nao_entende_volta_ao_padrao() {
    let pasta = Pasta::nova();
    let conexao = banco::abrir(&pasta.0).unwrap();
    let futura = r#"INSERT INTO neste_aparelho VALUES ('aparencia', '{"cor":"roxa"}')"#;
    conexao.execute(futura, []).unwrap();
    let lida: Aparencia = neste_aparelho::ler(&conexao, APARENCIA).unwrap();
    assert_eq!(lida, Aparencia::default());
}

#[test]
fn guardar_com_o_banco_fechado_avisa() {
    let pasta = Pasta::nova();
    let dados = Dados::em(pasta.0.clone());
    let erro = dados.usar(|c| neste_aparelho::guardar(c, APARENCIA, &Aparencia::default()));
    assert_eq!(erro.unwrap_err().codigo, "banco_fechado");
}
