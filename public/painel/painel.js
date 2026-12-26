import { conectarEstado, formatarTempo } from '/conexao.js';

const el = (id) => document.getElementById(id);
const login = el('login');
const evento = el('evento');
const simulador = el('simulador');
const controles = [...el('controles').querySelectorAll('button')];
const controleFases = { iniciar: ['aguardando', 'encerrada'], pausar: ['ativa'], retomar: ['pausada'], reiniciar: ['ativa', 'pausada', 'encerrada'] };
const nomesFases = { aguardando: 'Aguardando', ativa: 'Em andamento', pausada: 'Pausada', encerrada: 'Encerrada' };
let chave = sessionStorage.getItem('cerco-painel') ?? '';
let autorizado = false;
let conectado = false;
let partida = { fase: 'aguardando' };
let publico;
let aviso;
let historicoVisto;
let rankingVisto;

function mensagem(texto, erro = false) {
  const caixa = el('mensagem');
  caixa.textContent = texto;
  caixa.classList.toggle('erro', erro);
  caixa.hidden = false;
  clearTimeout(aviso);
  aviso = setTimeout(() => { caixa.hidden = true; }, 4_500);
}

async function requisicao(rota, dados) {
  const resposta = await fetch(`/api/painel${rota}`, {
    method: dados ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: dados ? JSON.stringify(dados) : undefined,
  });
  const resultado = await resposta.json();
  if (resposta.status === 401) bloquear();
  if (!resposta.ok) throw new Error(resultado.mensagem);
  return resultado;
}

function habilitarControles() {
  for (const botao of controles) {
    botao.disabled = !autorizado || !conectado || !controleFases[botao.dataset.acao].includes(partida.fase);
  }
  evento.querySelector('fieldset').disabled = !autorizado || !conectado || partida.fase !== 'ativa';
  simulador.querySelector('fieldset').disabled = !autorizado || !conectado;
  login.hidden = autorizado;
  el('sair').hidden = !autorizado;
}

function renderSimulador(dados) {
  publico = dados;
  simulador.elements.quantidade.value = dados.quantidade;
  simulador.elements.quantidade.max = dados.maximo;
  el('status-simulador').textContent = dados.ativo ? `Ligado · ${dados.quantidade}` : 'Desligado';
  el('status-simulador').classList.toggle('ativa', dados.ativo);
  el('alternar-simulador').textContent = dados.ativo ? 'Desativar público' : 'Ativar público';
}

async function desbloquear() {
  renderSimulador(await requisicao(''));
  sessionStorage.setItem('cerco-painel', chave);
  el('chave').value = '';
  autorizado = true;
  habilitarControles();
}

function bloquear() {
  chave = '';
  autorizado = false;
  sessionStorage.removeItem('cerco-painel');
  habilitarControles();
}

function barra(id, texto, valor, maximo) {
  el(id).max = maximo ?? 1;
  el(id).value = valor ?? 0;
  el(texto).textContent = maximo === undefined ? '—' : `${valor} / ${maximo}`;
}

function descrever(acao) {
  switch (acao.tipo) {
    case 'inicio': return `Rodada de nível ${acao.nivel} iniciada`;
    case 'fim': return acao.resultado === 'vitoria' ? 'O chefão caiu' : `Derrota · ${acao.motivo === 'tempo' ? 'tempo esgotado' : 'muralha destruída'}`;
    case 'ataqueChefao': return `O chefão atingiu a muralha · ${acao.dano} de dano`;
    case 'votacao': return acao.escolha === 'A' ? `Ataque aprovado · ${acao.dano} de dano` : acao.escolha === 'B' ? `Reforço aprovado · +${acao.reforco} de muralha` : 'Votação sem votos';
    case 'golpeEspecial': return `Golpe especial das curtidas · ${acao.dano} de dano`;
    case 'entradaCavaleiro': return `${acao.nome} virou cavaleiro`;
    case 'compartilhamento': return `${acao.nome} reforçou a muralha · +${acao.reforco}`;
    case 'dragao': return `${acao.nome} invocou o dragão · ${acao.dano} de dano`;
    case 'meteoros': return `${acao.nome} invocou meteoros · ${acao.dano} de dano`;
    case 'skin': return `${acao.nome} ganhou a skin real`;
    default: return acao.tipo;
  }
}

function renderLista(id, lista, render, vazio) {
  const itens = lista.map((item) => {
    const li = document.createElement('li');
    render(li, item);
    return li;
  });
  if (!itens.length) {
    const li = document.createElement('li');
    li.className = 'vazio';
    li.textContent = vazio;
    itens.push(li);
  }
  el(id).replaceChildren(...itens);
}

function render(estado) {
  partida = estado;
  el('fase').textContent = estado.resultado ? (estado.resultado.tipo === 'vitoria' ? 'Vitória' : 'Derrota') : nomesFases[estado.fase];
  el('fase').classList.toggle('ativa', estado.fase === 'ativa');
  el('tempo').textContent = estado.tempoRestanteMs === undefined ? '--:--' : formatarTempo(estado.tempoRestanteMs);
  el('nivel').textContent = estado.nivel ?? estado.proximoNivel;
  el('participantes').textContent = estado.totalParticipantes ?? 0;
  el('tempo-voto').textContent = estado.votacao ? formatarTempo(estado.votacao.restanteMs) : '--:--';
  el('votos-a').textContent = estado.votacao?.A ?? 0;
  el('votos-b').textContent = estado.votacao?.B ?? 0;
  barra('chefao', 'vida-chefao', estado.chefao?.vida, estado.chefao?.vidaMaxima);
  barra('muralha', 'vida-muralha', estado.muralha?.vida, estado.muralha?.vidaMaxima);
  barra('curtidas', 'valor-curtidas', estado.curtidas?.barra, estado.curtidas?.meta);

  const historico = estado.historico ?? [];
  const chaveHistorico = `${estado.numeroRodada}/${historico.at(-1)?.numero}`;
  if (historicoVisto !== chaveHistorico) {
    historicoVisto = chaveHistorico;
    renderLista('historico', historico.slice(-5).reverse(), (li, acao) => { li.textContent = descrever(acao); }, 'Aguardando a primeira rodada.');
  }
  const chaveRanking = JSON.stringify(estado.ranking);
  if (rankingVisto !== chaveRanking) {
    rankingVisto = chaveRanking;
    renderLista('ranking', estado.ranking.slice(0, 5), (li, jogador) => {
      li.textContent = jogador.classe ? `${jogador.nome} · ${jogador.classe}` : jogador.nome;
      const pontos = document.createElement('strong');
      pontos.textContent = `${jogador.pontos} pts`;
      li.append(pontos);
    }, 'Aguardando contribuições.');
  }
  habilitarControles();
}

login.addEventListener('submit', async (event) => {
  event.preventDefault();
  chave = el('chave').value.trim();
  try { await desbloquear(); } catch (erro) { mensagem(erro.message, true); }
});
el('sair').addEventListener('click', bloquear);
el('controles').addEventListener('click', async (event) => {
  const acao = event.target.closest('button')?.dataset.acao;
  if (!acao) return;
  try { await requisicao('/acao', { acao }); } catch (erro) { mensagem(erro.message, true); }
});

function selecionarTipo() {
  for (const tipo of ['comentario', 'curtida', 'presente']) {
    const grupo = el(`campos-${tipo}`);
    grupo.hidden = evento.elements.tipo.value !== tipo;
    for (const input of grupo.querySelectorAll('input')) input.disabled = grupo.hidden;
  }
}
el('tipo').addEventListener('change', selecionarTipo);
selecionarTipo();

evento.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { tipo, usuarioId, nome, texto, quantidade, combo, valorTotal, finalizado } = evento.elements;
  const dadosPorTipo = {
    comentario: { texto: texto.value }, curtida: { quantidade: quantidade.valueAsNumber },
    presente: { id: combo.value, valorTotal: valorTotal.valueAsNumber, finalizado: finalizado.checked },
  };
  try {
    const resposta = await requisicao('/evento', { tipo: tipo.value, usuarioId: usuarioId.value, nome: nome.value, dados: dadosPorTipo[tipo.value] ?? {} });
    mensagem(resposta.pendente ? 'Combo em andamento. O efeito será aplicado no fechamento.' : 'Evento aplicado à rodada.');
  } catch (erro) { mensagem(erro.message, true); }
});

simulador.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    renderSimulador(await requisicao('/simulador', { ativo: !publico.ativo, quantidade: simulador.elements.quantidade.valueAsNumber }));
  } catch (erro) { mensagem(erro.message, true); }
});

conectarEstado(render, (online) => {
  conectado = online;
  el('conexao').textContent = online ? 'Conectado' : 'Reconectando';
  el('conexao').classList.toggle('online', online);
  habilitarControles();
});
if (chave) desbloquear().catch((erro) => mensagem(erro.message, true));
