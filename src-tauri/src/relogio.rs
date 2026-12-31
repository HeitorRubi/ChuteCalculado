//! A hora do app, em UTC. Só o robô de testes pode mudar, com o arquivo `relogio.txt` na pasta de dados dele.

use chrono::{DateTime, SecondsFormat, Utc};

pub fn agora() -> DateTime<Utc> {
    #[cfg(feature = "passeio")]
    if let Some(hora) = hora_do_passeio() {
        return hora;
    }
    Utc::now()
}

/// O formato único de hora no banco e no registro: ordenar o texto ordena no tempo.
pub fn escrever(hora: DateTime<Utc>) -> String {
    hora.to_rfc3339_opts(SecondsFormat::Millis, true)
}

// Hora que não dá para ler fecha o app na hora: seguir com a hora real faria o teste errar sem dizer por quê
#[cfg(feature = "passeio")]
fn hora_do_passeio() -> Option<DateTime<Utc>> {
    let arquivo = std::path::PathBuf::from(std::env::var_os("CHUTE_DADOS")?).join("relogio.txt");
    if !arquivo.exists() {
        return None;
    }
    let texto = std::fs::read_to_string(arquivo).map_err(|erro| erro.to_string());
    match texto.and_then(|t| t.trim().parse().map_err(|erro| format!("{erro}: {t}"))) {
        Ok(hora) => Some(hora),
        Err(erro) => {
            eprintln!("relogio.txt não tem uma hora que dê para ler: {erro}");
            std::process::exit(1)
        }
    }
}
