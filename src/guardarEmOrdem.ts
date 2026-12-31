let ultima: Promise<unknown> = Promise.resolve()

/** Uma de cada vez: em cliques rápidos, a última escolha tem que ser a última guardada. */
export function guardarEmOrdem(guardar: () => Promise<unknown>) {
  const esta = ultima.then(guardar)
  ultima = Promise.allSettled([esta])
  return esta
}
