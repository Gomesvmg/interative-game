import { randomUUID } from 'node:crypto';
import { balanceamento as cfg } from '../configuracao/balanceamento.js';

const nomes = ['Aurora', 'Bento', 'Cora', 'Dante', 'Estela', 'Flora', 'Gael', 'Helena', 'Íris', 'Jade', 'Lino', 'Maya'];
const turmas = ['do Vale', 'da Serra', 'do Porto', 'da Lua', 'da Mata', 'do Farol', 'da Ponte', 'do Norte'];
const tipos = new Set(['comentario', 'curtida', 'seguir', 'compartilhar', 'presente']);

export function criarSimulador(emitir) {
  const regras = cfg.simulador;
  let ativo = false;
  let quantidade = regras.espectadores;
  let rodada;
  let janela;
  let espectadores = [];
  let pausadoEm;

  function sortear(minimo, maximo) {
    return minimo + Math.floor(Math.random() * (maximo - minimo + 1));
  }

  function manual({ tipo, usuarioId, nome, dados } = {}) {
    if (!tipos.has(tipo) || typeof usuarioId !== 'string' || !usuarioId.trim() || usuarioId.length > 64 ||
        typeof nome !== 'string' || nome.length > 256 || !dados || typeof dados !== 'object') return false;
    const evento = { tipo, usuarioId: `manual:${usuarioId.trim()}`, nome, dados };
    if (tipo !== 'presente') return emitir(evento);

    const { id, valorTotal, finalizado } = dados;
    if ((id !== undefined && (typeof id !== 'string' || id.length > 64)) ||
        !Number.isSafeInteger(valorTotal) || valorTotal <= 0 || typeof finalizado !== 'boolean') return false;
    const combo = id?.trim();
    if (!finalizado && !combo) return false;

    const aplicado = emitir({ ...evento, dados: { id: combo || randomUUID(), valorTotal, finalizado } });
    return finalizado ? aplicado : 'pendente';
  }

  function configurar(ligado, tamanho = quantidade) {
    if (typeof ligado !== 'boolean' || !Number.isInteger(tamanho) || tamanho < 1 || tamanho > regras.maxEspectadores) {
      return false;
    }
    if (ligado !== ativo || tamanho !== quantidade) rodada = undefined;
    ativo = ligado;
    quantidade = tamanho;
    return true;
  }

  function atualizar(estado, agora) {
    if (!ativo) return;
    if (estado.fase === 'pausada') {
      pausadoEm ??= agora;
      return;
    }
    if (estado.fase !== 'ativa') return;

    if (rodada !== estado.numeroRodada) {
      rodada = estado.numeroRodada;
      janela = undefined;
      pausadoEm = undefined;
      espectadores = Array.from({ length: quantidade }, (_, indice) => ({
        id: `simulado:${indice + 1}`,
        nome: `${nomes[indice % nomes.length]} ${turmas[Math.floor(indice / nomes.length)]}`,
        classe: String((indice % 3) + 1),
        proximaAcao: agora + sortear(regras.primeiraAcaoMinMs, regras.primeiraAcaoMaxMs),
        etapa: 'entrada',
      }));
    }
    if (pausadoEm !== undefined) {
      for (const pessoa of espectadores) pessoa.proximaAcao += agora - pausadoEm;
      pausadoEm = undefined;
    }
    if (janela !== estado.votacao.indice) {
      janela = estado.votacao.indice;
      for (const pessoa of espectadores) pessoa.votar = Math.random() < regras.votosPorJanela;
    }

    const muralhaBaixa = estado.muralha.vida / estado.muralha.vidaMaxima < regras.muralhaCritica;
    for (const pessoa of espectadores) {
      if (agora < pessoa.proximaAcao) continue;
      pessoa.proximaAcao = agora + sortear(regras.intervaloMinMs, regras.intervaloMaxMs);
      const enviar = (tipo, dados = {}) => emitir({ tipo, usuarioId: pessoa.id, nome: pessoa.nome, dados });
      if (pessoa.etapa === 'entrada') {
        enviar('comentario', { texto: pessoa.classe });
        if (Math.random() < regras.chanceSeguir) enviar('seguir');
        pessoa.etapa = 'participando';
        continue;
      }

      if (pessoa.votar) {
        enviar('comentario', { texto: muralhaBaixa ? 'B' : 'A' });
        pessoa.votar = false;
      }
      if (!pessoa.compartilhou && muralhaBaixa && Math.random() < regras.chanceCompartilhar) {
        enviar('compartilhar');
        pessoa.compartilhou = true;
      }
      enviar('curtida', { quantidade: sortear(1, regras.curtidasPorAcao) });
    }
  }

  return { manual, configurar, atualizar, estado: () => ({ ativo, quantidade, maximo: regras.maxEspectadores }) };
}
