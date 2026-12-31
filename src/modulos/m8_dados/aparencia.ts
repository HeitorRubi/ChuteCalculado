import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { mensagemDoErro } from '../../erro'
import { guardarEmOrdem } from '../../guardarEmOrdem'

export type Aparencia = { cor: 'grafite' | 'capa' | 'clara'; tema: 'claro' | 'escuro' | 'automatico'; letra: 'normal' | 'grande' | 'muito_grande' }

export type AparenciaDoApp = ReturnType<typeof useAparencia>

/** Fica no App, e não na tela de Configurações: a escolha e o aviso continuam quando a pessoa troca de tela. */
export function useAparencia() {
  const [emUso, setEmUso] = useState<Aparencia>()
  const [aviso, setAviso] = useState<{ onde: keyof Aparencia; texto: string }>()

  // Troca na hora: o resto é com o CSS, que lê estes atributos
  function aplicar(nova: Aparencia) {
    setEmUso(nova)
    Object.assign(document.documentElement.dataset, nova)
  }

  function mudar(nova: Aparencia, onde: keyof Aparencia) {
    aplicar(nova)
    guardarEmOrdem(() => invoke('guardar_aparencia', { aparencia: nova })).then(
      () => setAviso(undefined),
      (erro) => setAviso({ onde, texto: mensagemDoErro(erro) }),
    )
  }

  return { emUso, aviso, aplicar, mudar }
}
