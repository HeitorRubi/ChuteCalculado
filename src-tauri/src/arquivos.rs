use std::io;
use std::path::{Path, PathBuf};

/// Os arquivos da pasta que servem, em ordem de nome. O que a pessoa ou o Windows puserem lá fica de fora.
pub fn em_ordem(pasta: &Path, serve: impl Fn(&Path) -> bool) -> io::Result<Vec<PathBuf>> {
    let mut arquivos = std::fs::read_dir(pasta)?
        .map(|item| item.map(|i| i.path()))
        .collect::<io::Result<Vec<_>>>()?;
    arquivos.retain(|arquivo| serve(arquivo));
    arquivos.sort();
    Ok(arquivos)
}
