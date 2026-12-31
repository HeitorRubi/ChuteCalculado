/** O que um comando do Rust devolve quando falha. A mensagem já vem pronta para a pessoa ler. */
type Erro = { codigo: string; mensagem: string }

/** O próprio Tauri também pode falhar, e aí não vem mensagem nossa. */
export const mensagemDoErro = (erro: Partial<Erro>) => erro.mensagem ?? 'O app teve um problema. Feche e abra de novo.'
