//! Onde o app guarda tudo. O passeio usa uma pasta temporária e nunca pode tocar nos dados da pessoa.

use std::env;
use std::fs;
use std::path::{Path, PathBuf, absolute};

const VARIAVEL_DA_PASTA: &str = "CHUTE_DADOS";
const VARIAVEL_DO_PASSEIO: &str = "CHUTE_PASSEIO";

/// A pasta indicada de fora, ou `None` para usar a pasta normal do app.
pub fn indicada() -> Result<Option<PathBuf>, String> {
    let pasta = env::var_os(VARIAVEL_DA_PASTA).filter(|valor| !valor.is_empty());
    let passeio =
        cfg!(feature = "passeio") || env::var(VARIAVEL_DO_PASSEIO).is_ok_and(|v| v == "1");
    conferir(pasta.map(PathBuf::from), passeio)
}

fn conferir(pasta: Option<PathBuf>, passeio: bool) -> Result<Option<PathBuf>, String> {
    let Some(pasta) = pasta else {
        return if passeio {
            Err(format!(
                "passeio sem {VARIAVEL_DA_PASTA}: o app não abre, para não usar os dados da pessoa"
            ))
        } else {
            Ok(None)
        };
    };
    if passeio {
        exigir_temporaria(&pasta)?;
    } else {
        fs::create_dir_all(&pasta).map_err(|erro| descrever(&pasta, &erro))?;
    }
    absolute(&pasta)
        .map(Some)
        .map_err(|erro| descrever(&pasta, &erro))
}

// Compara os caminhos reais: um atalho ou `..` dentro da pasta temporária poderia levar para fora dela
fn exigir_temporaria(pasta: &Path) -> Result<(), String> {
    let real = pasta
        .canonicalize()
        .map_err(|erro| descrever(pasta, &erro))?;
    let temporaria = env::temp_dir();
    let temporaria = temporaria
        .canonicalize()
        .map_err(|erro| descrever(&temporaria, &erro))?;
    if real != temporaria && real.starts_with(&temporaria) {
        return Ok(());
    }
    Err(format!(
        "passeio só abre com {VARIAVEL_DA_PASTA} dentro da pasta temporária, e recebeu {}",
        pasta.display()
    ))
}

fn descrever(pasta: &Path, erro: &std::io::Error) -> String {
    format!("não consegui usar a pasta {}: {erro}", pasta.display())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nova_temporaria(nome: &str) -> PathBuf {
        let pasta = env::temp_dir().join(format!("chute-{nome}-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        pasta
    }

    #[test]
    fn s0_01_sem_pasta_indicada_usa_a_normal() {
        assert_eq!(conferir(None, false), Ok(None));
    }

    #[test]
    fn s0_01_pasta_indicada_e_criada_e_usada() {
        let mae = nova_temporaria("criada");
        let pasta = mae.join("dados");
        assert_eq!(
            conferir(Some(pasta.clone()), false),
            Ok(Some(pasta.clone()))
        );
        assert!(pasta.is_dir());
        fs::remove_dir_all(mae).unwrap();
    }

    #[test]
    fn s0_01_passeio_aceita_pasta_temporaria() {
        let pasta = nova_temporaria("aceita");
        assert_eq!(conferir(Some(pasta.clone()), true), Ok(Some(pasta.clone())));
        fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn s0_01_passeio_recusa_pasta_perigosa() {
        let temporaria = env::temp_dir();
        let casos = [
            None,
            Some(temporaria.clone()),
            Some(temporaria.join("chute-que-nao-existe")),
            Some(temporaria.join("..")),
            Some(PathBuf::from(env!("CARGO_MANIFEST_DIR"))),
        ];
        for caso in casos {
            assert!(
                conferir(caso.clone(), true).is_err(),
                "deveria recusar {caso:?}"
            );
        }
    }
}
