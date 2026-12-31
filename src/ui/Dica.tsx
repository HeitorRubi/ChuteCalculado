import { Icone } from './Icone'

/** Dica de primeira vez: uma por tela, e some no "Entendi". Cor neutra, porque azul quer dizer IA. */
export function Dica({ texto, entendi }: { texto: string; entendi: () => void }) {
  return (
    <div className="dica" role="note">
      <Icone nome="lampada" />
      <span>{texto}</span>
      <button type="button" onClick={entendi}>
        Entendi
      </button>
    </div>
  )
}
