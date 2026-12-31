import { invoke } from '@tauri-apps/api/core'
import { useEffect, useRef, useState } from 'react'
import capa from '../assets/capa.png'
import { mensagemDoErro } from './erro'
import { Configuracoes } from './modulos/m8_dados/Configuracoes'
import { SalvarRelatorio } from './modulos/m8_dados/SalvarRelatorio'
import { useAparencia, type Aparencia } from './modulos/m8_dados/aparencia'
import { useDicas } from './modulos/m8_dados/useDicas'
import { Dica } from './ui/Dica'
import { Menu } from './ui/Menu'
import { TelaProtegida } from './ui/TelaProtegida'
import { trazerParaAVista } from './ui/trazerParaAVista'

const TELAS = {
  inicio: { titulo: 'Início', icone: 'quadradinhos' },
  configuracoes: { titulo: 'Configurações', icone: 'engrenagem' },
} as const

type Tela = keyof typeof TELAS

const DICAS: Partial<Record<Tela, string>> = {
  configuracoes: 'Troque à vontade: cada escolha aparece na hora, e dá para voltar atrás quando quiser.',
}

const AVISO_NA_TELA_MS = 6_000

export function App() {
  // Só tem aparência em uso depois que os dados abrem
  const { emUso, aviso, aplicar, mudar } = useAparencia()
  const [erro, setErro] = useState('')
  const [tela, setTela] = useState<Tela>('inicio')

  // Num objeto, para o mesmo texto de novo contar o tempo do começo
  const [avisoDeBaixo, setAvisoDeBaixo] = useState({ texto: '' })
  const dicas = useDicas<Tela>((texto) => setAvisoDeBaixo({ texto }))
  const conteudo = useRef<HTMLElement>(null)

  // O botão clicado some: sem isto, quem usa o teclado volta para o começo do app
  const focarNaTela = () => conteudo.current?.focus()

  function abrir(nova: Tela) {
    setTela(nova)
    void invoke('abrir_tela', { tela: nova })
  }

  useEffect(() => {
    invoke<number>('letra_do_aparelho')
      .then((vezes) => {
        document.documentElement.style.setProperty('--letra-do-aparelho', String(vezes))
        return invoke<Aparencia>('abrir_dados')
      })
      .then(
        (guardada) => {
          aplicar(guardada)
          abrir('inicio')
          void dicas.carregar()
        },
        (falha) => setErro(mensagemDoErro(falha)),
      )
  }, [])

  useEffect(() => {
    if (!avisoDeBaixo.texto) return
    const relogio = setTimeout(() => setAvisoDeBaixo({ texto: '' }), AVISO_NA_TELA_MS)
    return () => clearTimeout(relogio)
  }, [avisoDeBaixo])

  if (erro) {
    return (
      <main className="tela">
        <Inicio frase={erro} />
        <SalvarRelatorio />
      </main>
    )
  }
  if (!emUso) {
    return (
      <>
        <img className="capa-abertura" src={capa} alt="" />
        <p className="espera">Abrindo os seus dados…</p>
      </>
    )
  }
  const textoDaDica = dicas.mostrar(tela) && DICAS[tela]
  const entendi = () => {
    dicas.entendi(tela)
    focarNaTela()
  }
  const dica = textoDaDica && <Dica texto={textoDaDica} entendi={entendi} />
  return (
    <div className="app">
      <Menu telas={TELAS} aberta={tela} abrir={abrir} />
      {/* A chave faz a tela nova começar do topo */}
      <main className="tela" key={tela} ref={conteudo} tabIndex={-1}>
        {aviso && tela !== 'configuracoes' && (
          <p role="alert" ref={trazerParaAVista}>
            A sua escolha de aparência não foi guardada. Volte a Configurações e clique nela de novo.
          </p>
        )}
        <TelaProtegida tela={tela} ajuda={<SalvarRelatorio />} focar={focarNaTela}>
          {tela === 'inicio' ? (
            <Inicio frase="O app está de pé. O seu ciclo aparece aqui nas próximas ondas." />
          ) : (
            <Configuracoes emUso={emUso} aviso={aviso} mudar={mudar} dica={dica} verDicasDeNovo={dicas.verDeNovo} />
          )}
        </TelaProtegida>
      </main>
      {/* Tem o próprio espaço, entre a tela e o menu: não cobre botão nenhum */}
      <p className="aviso-de-baixo" role="status">
        {avisoDeBaixo.texto}
      </p>
    </div>
  )
}

// Provisória: na onda 06, o ciclo toma este lugar
function Inicio({ frase }: { frase: string }) {
  return (
    <>
      <img className="capa" src={capa} alt="" />
      <h1 className="nome-do-app">ChuteCalculado</h1>
      <p>{frase}</p>
    </>
  )
}
