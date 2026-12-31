import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { mensagemDoErro } from '../../erro'

const SALVANDO = 'Salvando…'

export function SalvarRelatorio() {
  const [aviso, setAviso] = useState('')

  function salvar() {
    // Em vez de desligar o botão, que faria quem usa o teclado perder o lugar
    if (aviso === SALVANDO) return
    setAviso(SALVANDO)
    invoke<string>('salvar_relatorio').then(setAviso, (erro) => setAviso(mensagemDoErro(erro)))
  }

  return (
    <div className="relatorio">
      <button type="button" onClick={salvar}>
        Salvar relatório
      </button>
      <p role="status">{aviso}</p>
    </div>
  )
}
