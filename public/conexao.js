export function conectarEstado(aoReceber, aoMudarConexao) {
  let espera = 500;
  let ultimaMensagem = 0;

  function conectar() {
    const url = new URL('/estado', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    const vigia = setInterval(() => {
      if (performance.now() - ultimaMensagem > 6_000) socket.close();
    }, 2_000);

    socket.addEventListener('open', () => {
      espera = 500;
      ultimaMensagem = performance.now();
      aoMudarConexao(true);
    });
    socket.addEventListener('message', ({ data }) => {
      ultimaMensagem = performance.now();
      aoReceber(JSON.parse(data));
    });
    socket.addEventListener('close', () => {
      clearInterval(vigia);
      aoMudarConexao(false);
      setTimeout(conectar, espera);
      espera = Math.min(espera * 2, 5_000);
    });
    socket.addEventListener('error', () => socket.close());
    ultimaMensagem = performance.now();
  }

  conectar();
}

export function formatarTempo(ms = 0) {
  const total = Math.ceil(ms / 1_000);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
