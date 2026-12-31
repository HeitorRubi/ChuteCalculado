import capa from '../assets/capa.png'

export function App() {
  return (
    <main className="inicio">
      <img className="inicio-capa" src={capa} alt="" />
      <div className="inicio-texto">
        <h1>ChuteCalculado</h1>
        <p>O app está de pé. As telas chegam nas próximas ondas.</p>
      </div>
    </main>
  )
}
