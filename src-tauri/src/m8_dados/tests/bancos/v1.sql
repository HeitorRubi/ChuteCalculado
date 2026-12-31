-- Banco como a versão 1 deixava, com dados. Não muda mais: é a prova de que ele abre nas versões seguintes
CREATE TABLE neste_aparelho (
  chave TEXT PRIMARY KEY NOT NULL,
  valor TEXT NOT NULL
) STRICT;
CREATE TABLE aparelhos (
  id TEXT PRIMARY KEY NOT NULL,
  aparelho TEXT NOT NULL REFERENCES aparelhos (id),
  aconteceu_em TEXT NOT NULL,
  mudou_em TEXT NOT NULL,
  apagado_em TEXT
) STRICT;
INSERT INTO neste_aparelho VALUES ('id', 'pc');
INSERT INTO aparelhos VALUES ('pc', 'pc', '2027-01-10T14:03:22.120Z', '2027-01-10T14:03:22.120Z', NULL);
INSERT INTO aparelhos VALUES ('celular', 'celular', '2027-02-01T09:00:00.000Z', '2027-02-03T10:00:00.000Z', '2027-02-03T10:00:00.000Z');
PRAGMA user_version = 1;
