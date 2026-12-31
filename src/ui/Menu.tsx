import { Icone, type NomeDoIcone } from './Icone'

type MenuProps<Tela extends string> = {
  telas: Record<Tela, { titulo: string; icone: NomeDoIcone }>
  aberta: Tela
  abrir: (tela: Tela) => void
}

/** À esquerda no computador e embaixo no celular. Só entra aqui a seção que já existe. */
export function Menu<Tela extends string>({ telas, aberta, abrir }: MenuProps<Tela>) {
  return (
    <nav className="menu" aria-label="Menu">
      {(Object.keys(telas) as Tela[]).map((tela) => (
        <button key={tela} type="button" aria-current={tela === aberta ? 'page' : undefined} onClick={() => abrir(tela)}>
          <Icone nome={telas[tela].icone} />
          {telas[tela].titulo}
        </button>
      ))}
    </nav>
  )
}
