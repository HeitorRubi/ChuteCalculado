import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import capa from '../assets/capa.png'
import { mensagemDoErro } from './erro'
import { SalvarRelatorio } from './modulos/m8_dados/SalvarRelatorio'

const TUDO_CERTO = 'O app está de pé. As telas chegam nas próximas ondas.'

export function App() {
  const [texto, setTexto] = useState<string>()

  useEffect(() => {
    invoke('abrir_dados').then(
      () => setTexto(TUDO_CERTO),
      (erro) => setTexto(mensagemDoErro(erro)),
    )
  }, [])

  if (!texto) {
    return (
      <>
        <img className="capa-abertura" src={capa} alt="" />
        <p className="espera">Abrindo os seus dados…</p>
      </>
    )
  }
  return (
    <main className="inicio">
      <img className="inicio-capa" src={capa} alt="" />
      <div className="inicio-texto">
        <h1>ChuteCalculado</h1>
        <p>{texto}</p>
        <SalvarRelatorio />
      </div>
    </main>
  )
}
