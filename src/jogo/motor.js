import { balanceamento as cfg } from '../configuracao/balanceamento.js';
import { filtrarNome } from './nomes.js';

const classesPorComentario = new Map([
  ['1', 'arqueiro'], ['2', 'mago'], ['3', 'curandeiro'],
]);

function inteiroPositivo(valor) {
  return Number.isSafeInteger(valor) && valor > 0;
}

export class MotorJogo {
  #relogio;
  #ultimoInstante = -Infinity;
  #rodada = null;
  #numeroRodada = 0;
  #proximoNivel = 1;
  #cavaleiros = new Set();
  #presentesConcluidos = new Set();

  constructor({ relogio = () => performance.now() } = {}) {
    this.#relogio = relogio;
  }

  iniciar() {
    const agora = this.#atualizar();
    if (this.#rodada && this.#rodada.fase !== 'encerrada') return false;
    this.#abrirRodada(agora);
    return true;
  }

  pausar() {
    const agora = this.#atualizar();
    if (this.#rodada?.fase !== 'ativa') return false;
    this.#rodada.fase = 'pausada';
    this.#rodada.pausadaEm = agora;
    return true;
  }

  retomar() {
    const agora = this.#atualizar();
    const rodada = this.#rodada;
    if (rodada?.fase !== 'pausada') return false;

    const pausaMs = agora - rodada.pausadaEm;
    rodada.terminaEm += pausaMs;
    rodada.proximoAtaqueEm += pausaMs;
    rodada.votacao.terminaEm += pausaMs;
    for (const jogador of rodada.jogadores.values()) {
      jogador.ultimoComentarioEm += pausaMs;
    }
    rodada.fase = 'ativa';
    rodada.instante = agora;
    return true;
  }

  reiniciar() {
    this.#proximoNivel = 1;
    this.#abrirRodada(this.#agora());
  }

  // dados: comentário { texto }, curtida { quantidade }, presente
  // { id, valorTotal, finalizado }. O id identifica a ocorrência ou o combo
  // dentro do usuário. Eventos de seguir e compartilhar dispensam dados.
  receberEvento(evento) {
    const agora = this.#atualizar();
    const { tipo, usuarioId, nome, dados } = evento ?? {};
    if (this.#rodada?.fase !== 'ativa' || typeof usuarioId !== 'string' || !usuarioId.trim()) {
      return false;
    }

    switch (tipo) {
      case 'comentario': return this.#comentar(usuarioId, nome, dados?.texto, agora);
      case 'curtida': return this.#curtir(usuarioId, nome, dados?.quantidade);
      case 'seguir': return this.#seguir(usuarioId, nome);
      case 'compartilhar': return this.#compartilhar(usuarioId, nome);
      case 'presente': return this.#receberPresente(usuarioId, nome, dados);
      default: return false;
    }
  }

  estado() {
    this.#atualizar();
    const rodada = this.#rodada;
    if (!rodada) return { fase: 'aguardando', proximoNivel: this.#proximoNivel, ranking: [], elenco: [] };

    const { votacao } = rodada;
    const ranking = Array.from(rodada.jogadores.values(), ({ nome, classe, skin, pontosGratis, pontosPresentes }) => ({
      nome, classe, skin, pontos: pontosGratis + pontosPresentes, pontosGratis, pontosPresentes,
    }));
    const classes = { arqueiro: 0, mago: 0, curandeiro: 0, cavaleiro: 0 };
    for (const jogador of ranking) {
      if (jogador.classe) classes[jogador.classe]++;
    }
    return {
      fase: rodada.fase,
      numeroRodada: rodada.numero,
      nivel: rodada.nivel,
      proximoNivel: this.#proximoNivel,
      duracaoMs: cfg.rodadaMs,
      tempoRestanteMs: Math.max(0, rodada.terminaEm - rodada.instante),
      resultado: rodada.resultado && { ...rodada.resultado },
      chefao: { vida: rodada.vidaChefao, vidaMaxima: rodada.vidaMaximaChefao },
      muralha: { vida: rodada.vidaMuralha, vidaMaxima: cfg.muralha.vida },
      curtidas: { barra: rodada.barraCurtidas, meta: cfg.curtidas.meta },
      votacao: {
        indice: votacao.indice,
        restanteMs: rodada.fase === 'encerrada' ? 0 : votacao.terminaEm - rodada.instante,
        A: votacao.A.quantidade,
        B: votacao.B.quantidade,
      },
      totalParticipantes: ranking.length,
      classes,
      elenco: Array.from(rodada.jogadores.values(), ({ numero, nome, classe, skin }) => ({ id: numero, nome, classe, skin })),
      ranking: ranking.sort((a, b) => b.pontos - a.pontos || b.pontosGratis - a.pontosGratis)
        .slice(0, cfg.limiteRanking),
      historico: rodada.historico.map((item) => ({ ...item })),
    };
  }

  #agora() {
    this.#ultimoInstante = Math.max(this.#ultimoInstante, this.#relogio());
    return this.#ultimoInstante;
  }

  #novaVotacao(indice, terminaEm) {
    return {
      indice, terminaEm, votantes: new Set(),
      A: { quantidade: 0, bonus: 0 },
      B: { quantidade: 0, bonus: 0 },
    };
  }

  #abrirRodada(agora) {
    const nivel = this.#proximoNivel;
    const vidaChefao = cfg.chefao.vida + (nivel - 1) * cfg.chefao.vidaPorNivel;
    this.#rodada = {
      fase: 'ativa', numero: ++this.#numeroRodada, nivel, instante: agora,
      terminaEm: agora + cfg.rodadaMs,
      proximoAtaqueEm: agora + cfg.intervaloChefaoMs,
      danoChefao: cfg.chefao.dano + (nivel - 1) * cfg.chefao.danoPorNivel,
      vidaChefao, vidaMaximaChefao: vidaChefao, vidaMuralha: cfg.muralha.vida,
      barraCurtidas: 0,
      votacao: this.#novaVotacao(1, agora + Math.min(cfg.votacaoMs, cfg.rodadaMs)),
      jogadores: new Map(), historico: [], sequencia: 0, resultado: null,
    };
    this.#registrar('inicio', { nivel });
  }

  #atualizar() {
    const agora = this.#agora();
    const rodada = this.#rodada;
    if (rodada?.fase !== 'ativa') return agora;

    while (rodada.fase === 'ativa') {
      const proximo = Math.min(rodada.terminaEm, rodada.proximoAtaqueEm, rodada.votacao.terminaEm);
      if (proximo > agora) {
        rodada.instante = agora;
        break;
      }

      rodada.instante = proximo;
      // A ação do chat tem prioridade se o ataque do chefão cair no mesmo instante.
      if (proximo === rodada.votacao.terminaEm) this.#fecharVotacao();
      if (rodada.fase !== 'ativa') break;
      if (proximo === rodada.proximoAtaqueEm) this.#ataqueChefao();
      if (rodada.fase === 'ativa' && proximo === rodada.terminaEm) this.#encerrar('derrota', 'tempo');
    }

    return agora;
  }

  #ataqueChefao() {
    const rodada = this.#rodada;
    rodada.proximoAtaqueEm += cfg.intervaloChefaoMs;
    const dano = Math.min(rodada.vidaMuralha, rodada.danoChefao);
    rodada.vidaMuralha -= dano;
    this.#registrar('ataqueChefao', { dano });
    if (rodada.vidaMuralha === 0) this.#encerrar('derrota', 'muralha');
  }

  #fecharVotacao() {
    const rodada = this.#rodada;
    const { A, B, indice, terminaEm } = rodada.votacao;
    if (A.quantidade > B.quantidade) {
      const dano = cfg.votacao.danoBase + Math.min(A.bonus, cfg.votacao.limiteBonusAtaque);
      this.#atacar(dano, 'votacao', { escolha: 'A' });
    } else if (B.quantidade > 0) {
      const reforco = cfg.muralha.reforcoVoto + Math.min(B.bonus, cfg.votacao.limiteBonusReforco);
      this.#reforcar(reforco, 'votacao', { escolha: 'B' });
    } else {
      this.#registrar('votacao', { escolha: null });
    }
    if (rodada.fase === 'ativa' && terminaEm < rodada.terminaEm) {
      rodada.votacao = this.#novaVotacao(indice + 1, Math.min(terminaEm + cfg.votacaoMs, rodada.terminaEm));
    }
  }

  #jogador(id, nome) {
    const jogadores = this.#rodada.jogadores;
    if (!jogadores.has(id)) {
      jogadores.set(id, {
        numero: jogadores.size + 1,
        nome: filtrarNome(nome), classe: this.#cavaleiros.has(id) ? 'cavaleiro' : null,
        skin: null, entrou: false, compartilhou: false, ultimoComentarioEm: -Infinity,
        pontosGratis: 0, pontosPresentes: 0, pontosCurtidas: 0, restoCurtidas: 0,
      });
    }
    return jogadores.get(id);
  }

  #comentar(id, nome, texto, agora) {
    if (typeof texto !== 'string') return false;
    const comando = texto.trim().toUpperCase();
    const classe = classesPorComentario.get(comando);
    if (!classe && comando !== 'A' && comando !== 'B') return false;
    if (classe && this.#cavaleiros.has(id)) return false;

    const jogador = this.#jogador(id, nome);
    if (agora - jogador.ultimoComentarioEm < cfg.intervaloComentarioMs) return false;

    if (classe) {
      if (jogador.classe === classe) return false;
      jogador.classe = classe;
      if (!jogador.entrou) jogador.pontosGratis += cfg.pontos.entrada;
      jogador.entrou = true;
    } else {
      const { votacao } = this.#rodada;
      if (votacao.votantes.has(id)) return false;
      votacao.votantes.add(id);
      const opcao = votacao[comando];
      opcao.quantidade++;
      if (jogador.classe) {
        opcao.bonus += cfg.classes[jogador.classe][comando === 'A' ? 'ataque' : 'reforco'];
      }
      jogador.pontosGratis += cfg.pontos.voto;
    }
    jogador.ultimoComentarioEm = agora;
    return true;
  }

  #curtir(id, nome, quantidade) {
    if (!inteiroPositivo(quantidade)) return false;
    const jogador = this.#jogador(id, nome);
    const porPonto = cfg.pontos.curtidasPorPonto;
    const resto = jogador.restoCurtidas + (quantidade % porPonto);
    const pontos = Math.min(cfg.pontos.limiteCurtidas - jogador.pontosCurtidas,
      Math.floor(quantidade / porPonto) + Math.floor(resto / porPonto));
    jogador.restoCurtidas = resto % porPonto;
    jogador.pontosCurtidas += pontos;
    jogador.pontosGratis += pontos;

    const rodada = this.#rodada;
    const meta = cfg.curtidas.meta;
    const barra = rodada.barraCurtidas + (quantidade % meta);
    const golpes = Math.floor(quantidade / meta) + Math.floor(barra / meta);
    rodada.barraCurtidas = barra % meta;
    if (golpes > 0) this.#atacar(golpes * cfg.curtidas.danoEspecial, 'golpeEspecial', { golpes });
    return true;
  }

  #seguir(id, nome) {
    if (this.#cavaleiros.has(id)) return false;
    this.#cavaleiros.add(id);
    const jogador = this.#jogador(id, nome);
    jogador.classe = 'cavaleiro';
    jogador.pontosGratis += cfg.pontos.seguir;
    this.#registrar('entradaCavaleiro', { nome: jogador.nome });
    return true;
  }

  #compartilhar(id, nome) {
    const jogador = this.#jogador(id, nome);
    if (jogador.compartilhou) return false;
    jogador.compartilhou = true;
    jogador.pontosGratis += cfg.pontos.compartilhar;
    this.#reforcar(cfg.muralha.reforcoCompartilhar, 'compartilhamento', { nome: jogador.nome });
    return true;
  }

  #receberPresente(id, nome, dados) {
    if (dados?.finalizado !== true || !inteiroPositivo(dados.valorTotal) ||
        typeof dados.id !== 'string' || !dados.id.trim()) return false;
    const chave = JSON.stringify([id, dados.id]);
    if (this.#presentesConcluidos.has(chave)) return false;
    this.#presentesConcluidos.add(chave);

    const jogador = this.#jogador(id, nome);
    jogador.pontosPresentes = Math.min(cfg.pontos.limitePresentes, jogador.pontosPresentes + cfg.pontos.presente);
    const { dragao, meteoros } = cfg.presentes;
    const detalhes = { nome: jogador.nome };
    if (dados.valorTotal >= dragao.valorMinimo) {
      this.#atacar(dragao.dano, 'dragao', detalhes);
    } else if (dados.valorTotal >= meteoros.valorMinimo) {
      this.#atacar(meteoros.dano, 'meteoros', detalhes);
    } else {
      jogador.skin = 'real';
      this.#registrar('skin', { ...detalhes, skin: jogador.skin });
    }
    return true;
  }

  #atacar(valor, tipo, detalhes) {
    const rodada = this.#rodada;
    const dano = Math.min(valor, rodada.vidaChefao);
    rodada.vidaChefao -= dano;
    this.#registrar(tipo, { ...detalhes, dano });
    if (rodada.vidaChefao === 0) this.#encerrar('vitoria', 'chefao');
  }

  #reforcar(valor, tipo, detalhes) {
    const rodada = this.#rodada;
    const reforco = Math.min(valor, cfg.muralha.vida - rodada.vidaMuralha);
    rodada.vidaMuralha += reforco;
    this.#registrar(tipo, { ...detalhes, reforco });
  }

  #registrar(tipo, detalhes) {
    const rodada = this.#rodada;
    rodada.historico.push({ numero: ++rodada.sequencia, tipo, ...detalhes });
    if (rodada.historico.length > cfg.limiteHistorico) rodada.historico.shift();
  }

  #encerrar(tipo, motivo) {
    const rodada = this.#rodada;
    rodada.fase = 'encerrada';
    rodada.resultado = { tipo, motivo };
    this.#proximoNivel = tipo === 'vitoria' ? rodada.nivel + 1 : 1;
    this.#registrar('fim', { resultado: tipo, motivo });
  }
}
