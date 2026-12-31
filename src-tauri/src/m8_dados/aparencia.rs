//! Cor, tema e tamanho do texto. Valem só para este aparelho.

use serde::{Deserialize, Serialize};

// `default`: opção que ainda não existia quando a escolha foi guardada fica no padrão, sem perder as outras
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Aparencia {
    cor: Cor,
    tema: Tema,
    letra: Letra,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Cor {
    #[default]
    Grafite,
    Capa,
    Clara,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Tema {
    Claro,
    Escuro,
    #[default]
    Automatico,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Letra {
    #[default]
    Normal,
    Grande,
    MuitoGrande,
}

/// Quanto a pessoa aumentou a letra no Windows: 1 é o normal, e 2 é o dobro. O WebView2 não faz isso sozinho, e o do Android faz.
pub fn letra_do_aparelho() -> f64 {
    #[cfg(windows)]
    if let Ok(vezes) =
        windows::UI::ViewManagement::UISettings::new().and_then(|ajustes| ajustes.TextScaleFactor())
    {
        return vezes;
    }
    1.0
}
