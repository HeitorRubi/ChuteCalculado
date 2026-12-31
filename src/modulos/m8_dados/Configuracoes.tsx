import type { ComponentProps, ReactNode } from 'react'
import { EscolherAparencia } from './EscolherAparencia'
import { SalvarRelatorio } from './SalvarRelatorio'

type ConfiguracoesProps = ComponentProps<typeof EscolherAparencia> & { dica: ReactNode; verDicasDeNovo: () => void }

export function Configuracoes({ dica, verDicasDeNovo, ...aparencia }: ConfiguracoesProps) {
  return (
    <>
      <h1>Configurações</h1>
      {dica}
      <EscolherAparencia {...aparencia} />
      <section aria-labelledby="titulo-ajuda">
        <h2 id="titulo-ajuda">Ajuda</h2>
        <button type="button" className="dicas-de-novo" onClick={verDicasDeNovo}>
          Ver as dicas de novo
        </button>
        <SalvarRelatorio />
      </section>
    </>
  )
}
