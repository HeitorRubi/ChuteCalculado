use serde_json::json;

use super::*;
use crate::tests::Pasta;

fn linhas(pasta: &Pasta) -> Vec<serde_json::Value> {
    let arquivos = dias(&pasta.0).unwrap();
    let texto: String = arquivos
        .iter()
        .map(|a| fs::read_to_string(a).unwrap())
        .collect();
    texto
        .lines()
        .filter(|l| !l.is_empty())
        .map(|l| serde_json::from_str(l).unwrap())
        .collect()
}

fn erro(codigo: &str) -> Erro {
    Erro {
        codigo: codigo.into(),
        mensagem: "O caderno da Maria não abriu",
    }
}

#[test]
fn s0_20_acao_certa_e_acao_com_erro_deixam_uma_linha_cada() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    assert_eq!(registro.acao("M2_4", "pausar", || Ok(7)).unwrap(), 7);
    let falha = registro.acao("M7_6", "ler_edital", || {
        Err::<(), _>(erro("prazo_estourado"))
    });
    assert_eq!(falha.unwrap_err().codigo, "prazo_estourado");
    let mut linhas = linhas(&pasta);
    for linha in &mut linhas {
        let campos = linha.as_object_mut().unwrap();
        assert!(campos.remove("h").unwrap().as_str().unwrap().ends_with('Z'));
        assert!(campos.remove("ms").unwrap().is_u64());
    }
    let certa = json!({"m": "M2", "passo": "M2_4", "acao": "pausar", "ok": true});
    let errada = json!({"m": "M7", "passo": "M7_6", "acao": "ler_edital", "ok": false, "erro": "prazo_estourado"});
    assert_eq!(linhas, [certa, errada]);
}

#[test]
fn s0_20_parada_do_app_fica_anotada_com_o_lugar() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    registro.parada(Some(Location::caller()));
    let linha = linhas(&pasta).remove(0);
    assert_eq!(
        (&linha["ok"], &linha["acao"]),
        (&json!(false), &json!("parou"))
    );
    let erro = linha["erro"].as_str().unwrap();
    assert!(erro.starts_with("panico_mod.rs:"), "{erro}");
}

#[test]
fn s0_20_registro_que_nao_grava_nao_impede_a_acao() {
    let pasta = Pasta::nova();
    fs::create_dir_all(&pasta.0).unwrap();
    let ocupada = pasta.0.join("registros");
    fs::write(&ocupada, "um arquivo no lugar da pasta").unwrap();
    let registro = Registro::em(ocupada);
    assert_eq!(registro.acao("M2_4", "pausar", || Ok(7)).unwrap(), 7);
}

#[test]
fn s0_11_do_erro_so_vai_o_codigo() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    let sumiu = std::io::Error::other(r"C:\Users\Maria\prova.pdf não abriu");
    registro
        .acao("M8_1", "abrir_dados", || Err::<(), Erro>(sumiu.into()))
        .unwrap_err();
    registro
        .acao("M8_1", "abrir_dados", || Err::<(), _>(erro("banco")))
        .unwrap_err();
    let texto = fs::read_to_string(&dias(&pasta.0).unwrap()[0]).unwrap();
    assert!(texto.contains("arquivo_Other"), "{texto}");
    for proibido in ["Maria", "prova", "Users"] {
        assert!(
            !texto.contains(proibido),
            "{proibido} está no registro: {texto}"
        );
    }
}

#[test]
fn o_registro_nunca_passa_do_limite_e_guarda_o_mais_novo() {
    let pasta = Pasta::nova();
    let mut registro = Registro::em(pasta.0.clone());
    registro.limite = 2_000;
    fs::create_dir_all(&pasta.0).unwrap();
    for dia in ["2020-01-01", "2020-01-02"] {
        fs::write(pasta.0.join(format!("{dia}.jsonl")), "{}\n".repeat(300)).unwrap();
    }
    let tamanho = |p: &Path| -> u64 {
        let arquivos = dias(p).unwrap();
        arquivos
            .iter()
            .map(|a| fs::metadata(a).unwrap().len())
            .sum()
    };
    for numero in 0..100 {
        // Linhas cada vez maiores: a metade mais nova pesa mais que a mais antiga
        let nome = format!("acao{}", "x".repeat(numero * 5));
        registro.acao("M2_4", &nome, || Ok(())).unwrap();
        assert!(tamanho(&pasta.0) <= 2_000, "passou na ação {numero}");
        assert_eq!(linhas(&pasta).pop().unwrap()["acao"], nome);
    }
    assert!(
        !pasta.0.join("2020-01-01.jsonl").exists() && !pasta.0.join("2020-01-02.jsonl").exists()
    );
}

#[test]
fn s0_r004_erro_logo_depois_de_uma_linha_cortada_continua_no_registro() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    registro.acao("M2_4", "pausar", || Ok(())).unwrap();
    // O PC desligou no meio da gravação, e o app abriu de novo no mesmo dia
    let hoje = dias(&pasta.0).unwrap().remove(0);
    let inteiro = fs::read_to_string(&hoje).unwrap();
    fs::write(&hoje, &inteiro.trim_end()[..inteiro.trim_end().len() - 5]).unwrap();
    registro
        .acao("M8_1", "abrir_dados", || Err::<(), _>(erro("banco")))
        .unwrap_err();
    let ultimas = registro.ultimas(10).unwrap();
    assert_eq!(ultimas.len(), 1);
    assert_eq!(ultimas[0].erro.as_deref(), Some("banco"));
}

#[test]
fn s0_r006_enquanto_outro_app_mexe_no_registro_este_espera_a_vez() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    let outro_app = fs::File::create(pasta.0.join("vez")).unwrap();
    outro_app.lock().unwrap();
    std::thread::scope(|s| {
        s.spawn(|| registro.acao("M2_4", "pausar", || Ok(())).unwrap());
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(dias(&pasta.0).unwrap().is_empty(), "gravou sem esperar");
        outro_app.unlock().unwrap();
    });
    assert_eq!(registro.ultimas(10).unwrap().len(), 1);
}

#[test]
fn registro_que_so_da_para_ler_continua_saindo_no_relatorio() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    registro.acao("M2_4", "pausar", || Ok(())).unwrap();
    // Uma pasta no lugar do arquivo: criar falha, como com o disco cheio
    fs::remove_file(pasta.0.join("vez")).unwrap();
    fs::create_dir(pasta.0.join("vez")).unwrap();
    assert_eq!(registro.ultimas(10).unwrap().len(), 1);
}

#[test]
fn s0_r007_sobra_de_um_corte_interrompido_e_apagada() {
    let pasta = Pasta::nova();
    // O app morreu no meio do corte e só voltou no dia seguinte
    fs::write(pasta.0.join("cortado"), "sobra").unwrap();
    let registro = Registro::em(pasta.0.clone());
    registro.acao("M2_4", "pausar", || Ok(())).unwrap();
    assert!(!pasta.0.join("cortado").exists());
}

#[test]
fn depois_de_abrir_uma_tela_cada_linha_diz_em_qual_a_pessoa_estava() {
    let pasta = Pasta::nova();
    let registro = Registro::em(pasta.0.clone());
    registro.acao("M8_1", "abrir_dados", || Ok(())).unwrap();
    *registro.tela_aberta() = Some(Tela::Configuracoes);
    registro
        .acao("M8_15", "guardar_aparencia", || Ok(()))
        .unwrap();
    let telas: Vec<_> = linhas(&pasta).iter().map(|l| l["tela"].clone()).collect();
    assert_eq!(telas, [json!(null), json!("configuracoes")]);
}
