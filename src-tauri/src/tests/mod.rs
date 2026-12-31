//! O que os testes de vários módulos usam.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Pasta temporária que some no fim do teste, passe ou falhe
pub struct Pasta(pub PathBuf);

impl Pasta {
    pub fn nova() -> Self {
        static PROXIMA: AtomicUsize = AtomicUsize::new(0);
        let numero = PROXIMA.fetch_add(1, Ordering::Relaxed);
        let pasta = std::env::temp_dir().join(format!("chute-{}-{numero}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        Self(pasta)
    }
}

impl Drop for Pasta {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}
