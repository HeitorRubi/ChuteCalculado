import { trazerParaAVista } from '../../ui/trazerParaAVista'
import type { Aparencia, AparenciaDoApp } from './aparencia'

const CORES = { grafite: 'Grafite', capa: 'Azul da capa', clara: 'Clara' }
const LETRAS = { normal: 'Normal', grande: 'Grande', muito_grande: 'Muito grande' }
const TEMAS = { claro: 'Claro', escuro: 'Escuro', automatico: 'Automático' }

type EscolherAparenciaProps = { emUso: Aparencia } & Pick<AparenciaDoApp, 'aviso' | 'mudar'>

export function EscolherAparencia({ emUso, aviso, mudar }: EscolherAparenciaProps) {
  const avisoDe = (onde: keyof Aparencia) => (aviso?.onde === onde ? aviso.texto : '')

  return (
    <section className="aparencia" aria-labelledby="titulo-aparencia">
      <h2 id="titulo-aparencia">Aparência</h2>
      <Opcoes titulo="Cores" opcoes={CORES} escolhida={emUso.cor} mudar={(cor) => mudar({ ...emUso, cor }, 'cor')} aviso={avisoDe('cor')} comAmostra />
      <Opcoes titulo="Tema" opcoes={TEMAS} escolhida={emUso.tema} mudar={(tema) => mudar({ ...emUso, tema }, 'tema')} aviso={avisoDe('tema')} />
      <p>Automático segue o tema do aparelho.</p>
      <Opcoes titulo="Tamanho do texto" opcoes={LETRAS} escolhida={emUso.letra} mudar={(letra) => mudar({ ...emUso, letra }, 'letra')} aviso={avisoDe('letra')} />
      <p>As escolhas valem só para este aparelho.</p>
    </section>
  )
}

type OpcoesProps<T extends string> = {
  titulo: string
  opcoes: Record<T, string>
  escolhida: T
  mudar: (nova: T) => void
  aviso: string
  comAmostra?: boolean
}

function Opcoes<T extends string>({ titulo, opcoes, escolhida, mudar, aviso, comAmostra }: OpcoesProps<T>) {
  // A opção já marcada não dispara onChange, e é nela que a pessoa insiste quando não deu para guardar
  const insistir = (opcao: T) => opcao === escolhida && mudar(opcao)

  return (
    <fieldset className={comAmostra ? 'opcoes com-amostra' : 'opcoes'}>
      <legend>{titulo}</legend>
      <div>
        {(Object.keys(opcoes) as T[]).map((opcao) => (
          <label key={opcao}>
            <input
              type="radio"
              name={titulo}
              aria-label={opcoes[opcao]}
              checked={opcao === escolhida}
              onChange={() => mudar(opcao)}
              onClick={() => insistir(opcao)}
              onKeyDown={({ key, repeat }) => key === ' ' && !repeat && insistir(opcao)}
            />
            {comAmostra && <Amostra cor={opcao} />}
            <span>{opcoes[opcao]}</span>
            {comAmostra && <small>{opcao === escolhida && '✓ Em uso'}</small>}
          </label>
        ))}
      </div>
      {aviso && (
        <p role="alert" ref={trazerParaAVista}>
          {aviso}
        </p>
      )}
    </fieldset>
  )
}

// Usa as cores da própria opção, no claro ou no escuro que está valendo
function Amostra({ cor }: { cor: string }) {
  return (
    <span className="amostra" data-cor={cor} aria-hidden="true">
      <b>36</b>
      <u />
      {[1, 2, 3, 4, 5].map((n) => (
        <i key={n} />
      ))}
    </span>
  )
}
