-- O que vale só neste aparelho e nunca vai para outro
CREATE TABLE neste_aparelho (
  chave TEXT PRIMARY KEY NOT NULL,
  valor TEXT NOT NULL
) STRICT;

-- As cinco primeiras colunas existem em todo registro
CREATE TABLE aparelhos (
  id TEXT PRIMARY KEY NOT NULL,
  aparelho TEXT NOT NULL REFERENCES aparelhos (id),
  aconteceu_em TEXT NOT NULL,
  mudou_em TEXT NOT NULL,
  apagado_em TEXT
) STRICT;
