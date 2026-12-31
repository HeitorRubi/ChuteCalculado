/** Para o `ref` de um aviso: só rola se ele nascer fora do que está à vista. */
export const trazerParaAVista = (aviso: HTMLElement | null) => aviso?.scrollIntoView({ block: 'nearest' })
