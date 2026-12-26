import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceamento as cfg } from '../src/configuracao/balanceamento.js';
import { MotorJogo } from '../src/jogo/motor.js';

function partida() {
  let agora = 0;
  const jogo = new MotorJogo({ relogio: () => agora });
  const avancar = (ms) => { agora += ms; };
  const evento = (tipo, usuarioId, dados, nome = usuarioId) => jogo.receberEvento({ tipo, usuarioId, nome, dados });
  const comentar = (id, texto, nome) => evento('comentario', id, { texto }, nome);
  const curtir = (id, quantidade, nome) => evento('curtida', id, { quantidade }, nome);
  return { jogo, avancar, evento, comentar, curtir };
}

test('o chat vence só com comentários, curtidas e compartilhamentos', () => {
  const { jogo, avancar, evento, comentar, curtir } = partida();
  const chat = ['Ana', 'Bia', 'Caio', 'Dani', 'Eva', 'Fred'];
  assert.equal(jogo.estado().fase, 'aguardando');
  assert.equal(jogo.iniciar(), true);
  for (const [indice, nome] of chat.entries()) comentar(nome, String((indice % 3) + 1));
  avancar(15_000);

  for (let janela = 1; janela <= 7; janela++) {
    const voto = [3, 6].includes(janela) ? 'B' : 'A';
    for (const nome of chat) {
      assert.equal(comentar(nome, voto), true);
      assert.equal(curtir(nome, 30), true);
      if (janela === 3) assert.equal(evento('compartilhar', nome), true);
    }
    avancar(janela === 1 ? 15_000 : cfg.votacaoMs);
    assert.equal(jogo.estado().votacao.indice, janela === 7 ? janela : janela + 1);
  }

  const estado = jogo.estado();
  assert.deepEqual(estado.resultado, { tipo: 'vitoria', motivo: 'chefao' });
  assert.equal(estado.chefao.vida, 0);
  assert.ok(estado.muralha.vida > 0);
  assert.ok(estado.tempoRestanteMs > 0);
  assert.equal(estado.ranking.length, chat.length);
  assert.ok(estado.ranking.every(({ pontosGratis, pontosPresentes }) => pontosGratis > 0 && pontosPresentes === 0));

  assert.equal(jogo.iniciar(), true);
  assert.equal(jogo.estado().nivel, 2);
  assert.ok(jogo.estado().chefao.vidaMaxima > estado.chefao.vidaMaxima);
  avancar(cfg.rodadaMs);
  assert.deepEqual(jogo.estado().resultado, { tipo: 'derrota', motivo: 'muralha' });
  assert.equal(jogo.estado().muralha.vida, 0);
  jogo.iniciar();
  assert.equal(jogo.estado().nivel, 1);
});

test('classes, cooldown, um voto por janela, empate e janela vazia', () => {
  const { jogo, avancar, comentar } = partida();
  jogo.iniciar();
  assert.equal(comentar('ana', ' 3 '), true);
  assert.equal(comentar('ana', 'A'), false);
  assert.equal(comentar('bia', '1'), true);
  assert.equal(comentar('caio', '2'), true);
  assert.equal(comentar('duda', 'acho que B'), false);
  avancar(cfg.intervaloComentarioMs);
  assert.equal(comentar('ana', 'b'), true);
  assert.equal(comentar('bia', 'A'), true);
  avancar(cfg.intervaloComentarioMs);
  assert.equal(comentar('ana', 'A'), false);
  assert.equal(jogo.estado().votacao.A, 1);
  assert.equal(jogo.estado().votacao.B, 1);
  avancar(cfg.votacaoMs - 2 * cfg.intervaloComentarioMs);

  const estado = jogo.estado();
  const decisao = estado.historico.find(({ tipo }) => tipo === 'votacao');
  assert.equal(decisao.escolha, 'B');
  assert.equal(decisao.reforco, cfg.muralha.reforcoVoto + cfg.classes.curandeiro.reforco);
  assert.equal(estado.chefao.vida, cfg.chefao.vida);
  assert.equal(comentar('ana', 'B'), true);
  avancar(cfg.votacaoMs * 2);
  assert.equal(jogo.estado().historico.at(-2).escolha, null);
});

test('pausa congela tempo, votação e ataque do chefão, e reinício limpa a rodada', () => {
  const { jogo, avancar, comentar } = partida();
  assert.equal(jogo.pausar(), false);
  jogo.iniciar();
  assert.equal(jogo.iniciar(), false);
  avancar(cfg.votacaoMs - 500);
  assert.equal(comentar('Ana', 'A'), true);
  assert.equal(jogo.pausar(), true);
  const pausado = jogo.estado();
  avancar(cfg.rodadaMs);
  assert.equal(comentar('Bia', 'B'), false);
  assert.deepEqual(jogo.estado(), pausado);
  assert.equal(jogo.retomar(), true);
  assert.equal(jogo.retomar(), false);
  avancar(499);
  assert.equal(jogo.estado().votacao.A, 1);
  avancar(1);
  assert.equal(jogo.estado().votacao.indice, 2);
  assert.equal(jogo.estado().chefao.vida, cfg.chefao.vida - cfg.votacao.danoBase);
  assert.equal(jogo.estado().muralha.vida, pausado.muralha.vida - cfg.chefao.dano);
  assert.equal(comentar('Ana', 'A'), false);
  avancar(cfg.intervaloComentarioMs - 500);
  assert.equal(comentar('Ana', 'A'), true);
  jogo.reiniciar();
  const reiniciado = jogo.estado();
  assert.equal(reiniciado.numeroRodada, 2);
  assert.equal(reiniciado.tempoRestanteMs, cfg.rodadaMs);
  assert.equal(reiniciado.muralha.vida, cfg.muralha.vida);
  assert.deepEqual(reiniciado.ranking, []);
});

test('tempo esgotado dá derrota com o chefão e a muralha ainda de pé', () => {
  const { jogo, avancar, comentar } = partida();
  jogo.iniciar();
  comentar('Ana', '3');
  avancar(cfg.intervaloComentarioMs);
  for (let janela = 0; janela < cfg.rodadaMs / cfg.votacaoMs; janela++) {
    assert.equal(comentar('Ana', 'B'), true);
    avancar(janela === 0 ? cfg.votacaoMs - cfg.intervaloComentarioMs : cfg.votacaoMs);
  }
  const estado = jogo.estado();
  assert.deepEqual(estado.resultado, { tipo: 'derrota', motivo: 'tempo' });
  assert.equal(estado.tempoRestanteMs, 0);
  assert.equal(estado.votacao.restanteMs, 0);
  assert.ok(estado.muralha.vida > 0);
  assert.equal(estado.chefao.vida, cfg.chefao.vida);
  assert.equal(comentar('Bia', 'A'), false);
});

test('a última votação pode vencer no instante do limite de tempo', () => {
  const { jogo, avancar, comentar, curtir } = partida();
  jogo.iniciar();
  comentar('Ana', '3');
  avancar(cfg.intervaloComentarioMs);
  curtir('Ana', cfg.curtidas.meta * Math.floor((cfg.chefao.vida - 1) / cfg.curtidas.danoEspecial));
  for (let janela = 1; janela <= 8; janela++) {
    comentar('Ana', [7, 8].includes(janela) ? 'A' : 'B');
    avancar(janela === 1 ? cfg.votacaoMs - cfg.intervaloComentarioMs : cfg.votacaoMs);
  }
  assert.deepEqual(jogo.estado().resultado, { tipo: 'vitoria', motivo: 'chefao' });
  assert.equal(jogo.estado().tempoRestanteMs, 0);
});

test('seguir vale uma vez na sessão e compartilhar uma vez a cada rodada', () => {
  const { jogo, avancar, evento, comentar } = partida();
  jogo.iniciar();
  avancar(2 * cfg.intervaloChefaoMs);
  assert.equal(evento('seguir', '1', {}, 'Mário'), true);
  assert.equal(evento('seguir', '1', {}, 'Outro nome'), false);
  assert.equal(comentar('1', '2'), false);
  const antes = jogo.estado().muralha.vida;
  assert.equal(evento('compartilhar', '1'), true);
  assert.equal(evento('compartilhar', '1'), false);
  const estado = jogo.estado();
  assert.equal(estado.muralha.vida, antes + cfg.muralha.reforcoCompartilhar);
  assert.equal(estado.ranking[0].classe, 'cavaleiro');
  assert.equal(estado.historico.filter(({ tipo }) => tipo === 'entradaCavaleiro').length, 1);
  jogo.reiniciar();
  assert.equal(evento('seguir', '1'), false);
  assert.equal(evento('compartilhar', '1'), true);
  assert.equal(jogo.estado().muralha.vida, cfg.muralha.vida);
  assert.equal(jogo.estado().ranking[0].classe, 'cavaleiro');
});

test('curtidas acumulam barra, preservam saldo e pontuam mesmo sem uma classe', () => {
  const { jogo, curtir } = partida();
  jogo.iniciar();
  const { meta, danoEspecial } = cfg.curtidas;
  assert.equal(curtir('Ana', meta - 1), true);
  assert.equal(jogo.estado().chefao.vida, cfg.chefao.vida);
  assert.equal(curtir('Bia', meta + 11), true);
  const estado = jogo.estado();
  assert.equal(estado.chefao.vida, cfg.chefao.vida - danoEspecial * 2);
  assert.equal(estado.curtidas.barra, 10);
  assert.ok(estado.ranking.every(({ pontosGratis, classe }) => pontosGratis === cfg.pontos.limiteCurtidas && classe === null));
  assert.equal(curtir('Caio', 2), true);
  assert.equal(curtir('Caio', 3), true);
  assert.equal(jogo.estado().ranking.find(({ nome }) => nome === 'Caio').pontosGratis, 1);
});

test('presentes consolidam combo, aplicam faixas de valor e ignoram repetições', () => {
  const { jogo, evento } = partida();
  const presentear = (usuarioId, id, valorTotal, finalizado = true) => evento('presente', usuarioId, { id, valorTotal, finalizado });
  jogo.iniciar();
  assert.equal(presentear('Ana', 'combo', 100, false), false);
  assert.equal(presentear('Ana', 'combo', 200, false), false);
  assert.equal(jogo.estado().chefao.vida, cfg.chefao.vida);
  assert.equal(presentear('Ana', 'combo', 250), true);
  assert.equal(presentear('Ana', 'combo', 250), false);
  assert.equal(presentear('Ana', 'outro', 50), true);
  assert.equal(presentear('Bia', 'outro', 49), true);
  const estado = jogo.estado();
  assert.equal(estado.chefao.vida, cfg.chefao.vida - cfg.presentes.dragao.dano - cfg.presentes.meteoros.dano);
  assert.deepEqual(estado.historico.map(({ tipo }) => tipo), ['inicio', 'dragao', 'meteoros', 'skin']);
  assert.equal(estado.ranking.find(({ nome }) => nome === 'Bia').skin, 'real');
  jogo.reiniciar();
  assert.equal(presentear('Ana', 'combo', 250), false);
});

test('nomes são filtrados e pontos de entrada, curtidas e presentes respeitam os limites', () => {
  const { jogo, avancar, comentar, curtir, evento } = partida();
  jogo.iniciar();
  comentar('Ana', '1', 'P0RR@');
  avancar(cfg.intervaloComentarioMs);
  comentar('Ana', '2', 'P0RR@');
  for (let indice = 0; indice < 5; indice++) {
    assert.equal(curtir('Ana', 200, 'P0RR@'), true);
    assert.equal(evento('presente', 'Bia', { id: String(indice), valorTotal: 1, finalizado: true }, 'Bía'), true);
  }
  const [ana, bia] = jogo.estado().ranking;
  assert.equal(ana.nome, 'Espectador');
  assert.equal(ana.pontos, cfg.pontos.entrada + cfg.pontos.limiteCurtidas);
  assert.equal(bia.nome, 'Bía');
  assert.equal(bia.pontos, cfg.pontos.limitePresentes);
  evento('seguir', 'Caio', {}, 'p.u.t.a');
  assert.equal(jogo.estado().historico.at(-1).nome, 'Espectador');
});

test('eventos inválidos não alteram a rodada e o estado publicado é independente', () => {
  const { jogo, curtir, evento } = partida();
  jogo.iniciar();
  const inicial = jogo.estado();
  assert.equal(jogo.receberEvento(null), false);
  assert.equal(curtir('Ana', -1), false);
  assert.equal(curtir('Ana', 2.3), false);
  assert.equal(curtir('Ana', Infinity), false);
  assert.equal(evento('seguir', ''), false);
  assert.equal(evento('desconhecido', 'Ana'), false);
  assert.equal(evento('presente', 'Ana', { id: '', valorTotal: 50, finalizado: true }), false);
  assert.deepEqual(jogo.estado(), inicial);
  inicial.chefao.vida = 0;
  inicial.historico[0].tipo = 'fim';
  assert.equal(jogo.estado().chefao.vida, cfg.chefao.vida);
  assert.equal(jogo.estado().historico[0].tipo, 'inicio');
});

test('o elenco publica todos os participantes da rodada com identidades locais estáveis', () => {
  const { jogo, evento, comentar, curtir } = partida();
  jogo.iniciar();
  for (let i = 0; i < 90; i++) assert.equal(curtir(`origem:${i}`, 1, `Espectador ${i}`), true);
  assert.equal(comentar('origem:89', '2'), true);

  const antes = jogo.estado();
  assert.equal(antes.elenco.length, 90);
  assert.equal(antes.totalParticipantes, 90);
  assert.equal(antes.ranking.length, cfg.limiteRanking);
  assert.equal(new Set(antes.elenco.map(({ id }) => id)).size, 90);
  assert.deepEqual(antes.elenco.at(-1), { id: 90, nome: 'Espectador 89', classe: 'mago', skin: null });

  assert.equal(evento('seguir', 'origem:89'), true);
  assert.equal(jogo.estado().elenco.at(-1).id, antes.elenco.at(-1).id);
  assert.equal(jogo.estado().elenco.at(-1).classe, 'cavaleiro');
  jogo.reiniciar();
  assert.deepEqual(jogo.estado().elenco, []);
});
