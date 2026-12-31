//! O erro que sai de um comando: a mensagem é para a pessoa ler, e o código não leva nenhum dado dela.

use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct Erro {
    pub codigo: String,
    pub mensagem: &'static str,
}
