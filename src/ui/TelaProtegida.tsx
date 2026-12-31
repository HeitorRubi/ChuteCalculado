import { invoke } from '@tauri-apps/api/core'
import { Component, type ReactNode } from 'react'

type TelaProtegidaProps = { tela: string; children: ReactNode; ajuda: ReactNode; focar: () => void }

/** Se a tela quebrar, só ela sai: o menu e o resto do app continuam. */
export class TelaProtegida extends Component<TelaProtegidaProps, { quebrou: boolean }> {
  state = { quebrou: false }

  static getDerivedStateFromError() {
    return { quebrou: true }
  }

  componentDidCatch() {
    // Só a pista de que aconteceu e em que tela: a mensagem do erro poderia levar um texto da pessoa
    void invoke('tela_quebrou', { tela: this.props.tela })
    // Quebrou num clique dentro dela: o botão sumiu, e o foco foi junto
    if (document.activeElement === document.body) this.props.focar()
  }

  tentar = () => {
    this.setState({ quebrou: false })
    this.props.focar()
  }

  render() {
    if (!this.state.quebrou) return this.props.children
    return (
      <div className="quebrada" role="alert">
        <h1>Esta tela teve um problema</h1>
        <p>O resto do app continua funcionando, e os seus dados estão guardados. Se tentar de novo não resolver, salve um relatório.</p>
        <button type="button" onClick={this.tentar}>
          Tentar de novo
        </button>
        {this.props.ajuda}
      </div>
    )
  }
}
