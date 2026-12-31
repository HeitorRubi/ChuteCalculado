import { invoke } from '@tauri-apps/api/core'
import { useState } from 'react'
import { guardarEmOrdem } from '../../guardarEmOrdem'

/** As dicas de primeira vez. `avisar` conta para a pessoa o que aconteceu, no aviso de baixo. */
export function useDicas<Tela extends string>(avisar: (texto: string) => void) {
  // Até o Rust responder, nenhuma aparece: melhor do que piscar uma dica já lida
  const [vistas, setVistas] = useState<Tela[]>()

  // Quem já clicou não perde o clique para uma resposta que chegou depois
  const carregar = () => invoke<Tela[]>('dicas_vistas').then((lidas) => setVistas((atuais) => atuais ?? lidas))

  function guardar(novas: Tela[], avisos: { certo?: string; errado: string }) {
    setVistas(novas)
    guardarEmOrdem(() => invoke('guardar_dicas_vistas', { dicas: novas })).then(
      // Sem frase, limpa: o aviso de que não guardou deixou de ser verdade
      () => avisar(avisos.certo ?? ''),
      () => avisar(avisos.errado),
    )
  }

  return {
    carregar,
    mostrar: (tela: Tela) => !!vistas && !vistas.includes(tela),
    entendi: (tela: Tela) => guardar([...(vistas ?? []), tela], { errado: 'Não consegui guardar. Esta dica pode aparecer de novo.' }),
    verDeNovo: () => guardar([], { certo: 'As dicas voltaram.', errado: 'As dicas voltaram, mas não consegui guardar. Clique de novo.' }),
  }
}
