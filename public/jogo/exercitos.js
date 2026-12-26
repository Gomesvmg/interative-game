import * as THREE from 'three';
import { criarPersonagem, virar } from './personagens.js';
import { criarProjeteis } from './projeteis.js';

const limite = 60;
const quantidadeEsqueletos = 12;
const vagasDefensores = limite - quantidadeEsqueletos - 2;
const corClasse = { recruta: '#e7dbbf', arqueiro: '#b5ee92', mago: '#cfb9ff', curandeiro: '#99f3c2', cavaleiro: '#ffdaa0' };
const armaClasse = { recruta: 'espada', arqueiro: 'flecha', mago: 'magia', curandeiro: 'cura', cavaleiro: 'espada' };
const escalaChefao = 3.65;

function vaga(n) {
  const coluna = n % 12;
  const lado = coluna % 2 === 0 ? -1 : 1;
  return [lado * (2.8 + Math.floor(coluna / 2) * 2.3), 7.5 + Math.floor(n / 12) * 2.6];
}

export function criarExercitos(cena, arquivos, sobreposicao, obstaculos, atualizarContagem) {
  const instanciasLivres = new Map(Object.keys(arquivos).map((tipo) => [tipo, []]));
  const vagas = Array(vagasDefensores).fill(null);
  const defensores = new Map();
  const fila = new Set();
  const oponentes = [];
  const projeteis = criarProjeteis(cena);
  const ponto = new THREE.Vector3();
  const origem = new THREE.Vector3();
  const chegada = new THREE.Vector3();
  const projecao = new THREE.Vector3();
  const intersecao = new THREE.Vector3();
  const visada = new THREE.Ray();
  const nomesVisiveis = [];
  const sombra = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x262514, transparent: true, opacity: .21, depthWrite: false }), limite);
  sombra.frustumCulled = false;
  sombra.count = 0;
  cena.add(sombra);
  const apoio = new THREE.Object3D();
  let pendentes = [];
  let chefao;
  let elenco = new Map();
  let rodada;
  let ultimoEvento = 0;
  let tempo = 0;
  let fase = 'aguardando';
  let fim;
  let pronto = false;

  function obter(tipo, nome) {
    const personagem = instanciasLivres.get(tipo).pop() ?? criarPersonagem(tipo, arquivos[tipo]);
    personagem.corpo.scale.setScalar(tipo === 'chefao' ? escalaChefao : 1);
    personagem.corpo.rotation.set(0, 0, 0);
    personagem.etiqueta.textContent = nome;
    personagem.etiqueta.hidden = true;
    personagem.etiqueta.classList.toggle('nome-chefao', tipo === 'chefao');
    personagem.etiqueta.style.color = corClasse[tipo] ?? '#ffd0ab';
    personagem.limpar();
    cena.add(personagem.corpo);
    if (nome) sobreposicao.append(personagem.etiqueta);
    return { personagem, caminho: [], emAcaoAte: 0, passoAnimacao: 0, caido: false };
  }

  function liberar(unidade) {
    const { personagem } = unidade;
    unidade.liberada = true;
    personagem.corpo.removeFromParent();
    personagem.etiqueta.remove();
    personagem.limpar();
    const livres = instanciasLivres.get(personagem.tipo);
    if (livres.length < quantidadeEsqueletos) livres.push(personagem);
  }

  function notificar() {
    atualizarContagem({ defensores: defensores.size, espera: fila.size, inimigos: oponentes.length + Number(Boolean(chefao)), limite });
  }

  function defesa(id, indice, origem = null) {
    const espectador = elenco.get(id);
    const ator = obter(espectador.classe ?? 'recruta', espectador.nome);
    ator.id = id;
    ator.indice = indice;
    if (origem) {
      ator.personagem.corpo.position.copy(origem.personagem.corpo.position);
      ator.personagem.corpo.rotation.copy(origem.personagem.corpo.rotation);
      ator.caminho = origem.caminho;
    } else {
      const faixa = indice % 2 === 0 ? -.9 : .9;
      const destino = vaga(indice);
      ator.personagem.corpo.position.set(destino[0] * .81, 0, -8 - Math.floor(indice / 12) * 3.5);
      ator.caminho = [[faixa, -5.1], [faixa, 5.25], destino];
    }
    vagas[indice] = ator;
    defensores.set(id, ator);
  }

  function preencherVagas() {
    if (fim) return;
    for (const [indice, unidade] of vagas.entries()) {
      if (unidade || !fila.size) continue;
      const id = fila.values().next().value;
      fila.delete(id);
      defesa(id, indice);
    }
    notificar();
  }

  function invadir(n) {
    const unidade = obter('esqueleto', '');
    const lado = n % 2 === 0 ? -1 : 1;
    const x = lado * (6 + Math.floor(n / 2) * 2.7);
    unidade.indice = n;
    unidade.personagem.corpo.position.set(x + lado * 1.3, 0, 19 + n % 3 * 3.15);
    unidade.caminho = [[x, 4.3 + n % 3 * .35]];
    oponentes[n] = unidade;
  }

  function armarCerco(nivel) {
    chefao = obter('chefao', `Chefão esqueleto · Nível ${nivel}`);
    chefao.personagem.corpo.position.set(2.1, 0, 20);
    chefao.personagem.corpo.rotation.y = Math.PI;
    chefao.caminho = [[3.4, 11.9]];
    for (let i = 0; i < quantidadeEsqueletos; i++) invadir(i);
  }

  function redefinir(estado) {
    for (const unidade of defensores.values()) liberar(unidade);
    for (const unidade of oponentes) liberar(unidade);
    if (chefao) liberar(chefao);
    defensores.clear();
    fila.clear();
    vagas.fill(null);
    oponentes.length = 0;
    projeteis.limpar();
    pendentes = [];
    chefao = undefined;
    fim = undefined;
    tempo = 0;
    ultimoEvento = 0;
    rodada = estado.numeroRodada;
    if (rodada !== undefined) armarCerco(estado.nivel);
  }

  function depois(segundos, tarefa) {
    pendentes.push({ quando: tempo + segundos, tarefa });
  }

  function atacar(unidade, tipo, alvo) {
    if (unidade.caido || unidade.liberada) return;
    const corpo = unidade.personagem.corpo;
    virar(corpo, alvo.x - corpo.position.x, alvo.z - corpo.position.z, .42);
    unidade.emAcaoAte = tempo + 1.05;
    unidade.personagem.animar('ataque', 1.24);
    if (!tipo) return;
    const destino = alvo.clone();
    depois(.25, () => {
      if (unidade.caido || unidade.liberada) return;
      origem.copy(corpo.position).y += unidade === chefao ? 4.8 : 1.36;
      projeteis.lancar(tipo, origem, destino);
    });
  }

  function tombar(unidade) {
    if (unidade.caido || unidade.liberada) return;
    unidade.caido = true;
    unidade.personagem.animar('caindo');
  }

  function avancarFila(numero) {
    const candidatos = vagas.filter((unidade) => unidade && !unidade.caido && !unidade.caminho.length);
    for (let i = 0; i < Math.min(3, candidatos.length, fila.size); i++) {
      const eliminado = candidatos[(numero * 7 + i) % candidatos.length];
      tombar(eliminado);
      depois(1.85, () => {
        if (defensores.get(eliminado.id) !== eliminado || fim) return;
        liberar(eliminado);
        defensores.delete(eliminado.id);
        vagas[eliminado.indice] = null;
        fila.add(eliminado.id);
        preencherVagas();
      });
    }
  }

  function cargaInimiga(acao) {
    if (chefao) atacar(chefao, 'osso', ponto.set(4.7, 3, 3.2));
    for (const unidade of oponentes) {
      if (unidade.caminho.length || unidade.caido) continue;
      const { x, z } = unidade.personagem.corpo.position;
      depois((unidade.indice % 4) * .13, () => atacar(unidade, null, ponto.set(x, 1, z - 2)));
    }
    if (fila.size) depois(.8, () => avancarFila(acao.numero));
  }

  function salva(acao) {
    const curar = acao.escolha === 'B';
    const alvos = oponentes.filter((unidade) => !unidade.caido);
    const atiradores = vagas.filter((unidade) => unidade && !unidade.caido && !unidade.caminho.length &&
      (!curar || unidade.personagem.tipo === 'curandeiro'));
    for (const [i, unidade] of atiradores.entries()) {
      const alvo = i % 3 === 0 || !alvos.length ? chefao : alvos[(acao.numero + i) % alvos.length];
      depois((i % 6) * .095, () => {
        if (curar) {
          chegada.set(unidade.personagem.corpo.position.x * .83, 3.7, 3.25);
        } else if (alvo) {
          chegada.copy(alvo.personagem.corpo.position).y += alvo === chefao ? 4.1 : 1.15;
        } else return;
        atacar(unidade, curar ? 'cura' : armaClasse[unidade.personagem.tipo], chegada);
      });
    }
    if (!curar && alvos.length && atiradores.length) {
      const perdedor = alvos[acao.numero % alvos.length];
      depois(.85, () => tombar(perdedor));
      depois(2.8, () => {
        if (fim || oponentes[perdedor.indice] !== perdedor) return;
        liberar(perdedor);
        invadir(perdedor.indice);
      });
    }
  }

  function encerrar(resultado, animado) {
    if (fim) return;
    fim = resultado;
    const concluir = () => {
      if (resultado === 'vitoria') {
        if (chefao) tombar(chefao);
        for (const unidade of oponentes) tombar(unidade);
        for (const unidade of defensores.values()) {
          unidade.caido = false;
          unidade.caminho = [];
          unidade.emAcaoAte = tempo + 4.8;
          unidade.personagem.animar('brindando', .86 + unidade.indice % 5 * .065);
        }
      } else {
        for (const unidade of defensores.values()) tombar(unidade);
      }
    };
    if (animado) depois(1.05, concluir);
    else concluir();
  }

  function receber(estado, sincronizar = false) {
    if (!pronto || rodada !== estado.numeroRodada) redefinir(estado);
    fase = estado.fase;
    elenco = new Map((estado.elenco ?? []).map((pessoa) => [pessoa.id, pessoa]));
    for (const pessoa of elenco.values()) {
      const unidade = defensores.get(pessoa.id);
      if (!unidade) fila.add(pessoa.id);
      else if (!unidade.caido && unidade.personagem.tipo !== (pessoa.classe ?? 'recruta')) {
        liberar(unidade);
        defesa(pessoa.id, unidade.indice, unidade);
      }
    }
    if (chefao) preencherVagas();
    else notificar();

    const historico = estado.historico ?? [];
    if (pronto && !sincronizar) {
      for (const acao of historico) {
        if (acao.numero <= ultimoEvento) continue;
        if (acao.tipo === 'ataqueChefao') cargaInimiga(acao);
        if (acao.tipo === 'votacao' && acao.escolha) salva(acao);
      }
    }
    ultimoEvento = historico.at(-1)?.numero ?? 0;
    if (estado.resultado) encerrar(estado.resultado.tipo, pronto && !sincronizar);
    pronto = true;
  }

  function mover(unidade, dt, velocidade, alvoX = 0, alvoZ = 0) {
    const { personagem, caminho } = unidade;
    if (!unidade.caido && tempo >= unidade.emAcaoAte) {
      const pos = personagem.corpo.position;
      if (caminho.length) {
        const [x, z] = caminho[0];
        const dx = x - pos.x;
        const dz = z - pos.z;
        const distancia = Math.hypot(dx, dz);
        if (distancia <= .05) caminho.shift();
        else {
          const progresso = Math.min(1, dt * velocidade / distancia);
          pos.x += dx * progresso;
          pos.z += dz * progresso;
          virar(personagem.corpo, dx, dz, dt);
        }
        personagem.animar('marcha', velocidade > 5 ? 1.25 : .94);
      } else {
        personagem.animar('parado');
        virar(personagem.corpo, alvoX - pos.x, alvoZ - pos.z, dt);
      }
    }
    unidade.passoAnimacao += dt;
    if (unidade === chefao || unidade.passoAnimacao >= .031) {
      personagem.atualizarPose(unidade.passoAnimacao);
      unidade.passoAnimacao = 0;
    }
  }

  function nomeNaTela(unidade, camera, largura, altura) {
    const { personagem, caido } = unidade;
    if (!personagem.etiqueta.parentElement) return;
    const { position, scale } = personagem.corpo;
    ponto.copy(position).y += scale.y * 2.7;
    projecao.copy(ponto).project(camera);
    let oculto = caido || projecao.z < -1 || projecao.z > 1 || Math.abs(projecao.x) > 1 || Math.abs(projecao.y) > 1;
    if (!oculto) {
      const distancia = visada.direction.subVectors(ponto, camera.position).length();
      visada.origin.copy(camera.position);
      visada.direction.normalize();
      oculto = obstaculos.some((caixa) => visada.intersectBox(caixa, intersecao) && camera.position.distanceToSquared(intersecao) < (distancia - .2) ** 2);
    }
    const x = (projecao.x + 1) * largura * .5;
    const y = (1 - projecao.y) * altura * .5;
    const fonte = Math.max(8, largura * (personagem.tipo === 'chefao' ? .0266 : .0202));
    const meiaLargura = (personagem.etiqueta.textContent.length * .28 + .46) * fonte;
    if (!oculto) {
      oculto = nomesVisiveis.some((nome) => Math.abs(nome.y - y) < fonte * 1.45 &&
        Math.abs(nome.x - x) < nome.meiaLargura + meiaLargura);
    }
    personagem.etiqueta.hidden = oculto;
    if (oculto) return;
    nomesVisiveis.push({ x, y, meiaLargura });
    const transformacao = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    if (personagem.etiqueta.style.transform !== transformacao) personagem.etiqueta.style.transform = transformacao;
  }

  function desenharSombras(guardiao) {
    let indice = 0;
    function contato(corpo, largura, comprimento) {
      apoio.position.copy(corpo.position).y += .095;
      apoio.scale.set(largura, 1, comprimento);
      apoio.updateMatrix();
      sombra.setMatrixAt(indice++, apoio.matrix);
    }
    contato(guardiao, .48, .34);
    if (chefao) contato(chefao.personagem.corpo, 1.86, 1.25);
    for (const unidade of oponentes) contato(unidade.personagem.corpo, .48, unidade.caido ? .95 : .39);
    for (const unidade of defensores.values()) contato(unidade.personagem.corpo, .49, unidade.caido ? .82 : .39);
    sombra.count = indice;
    sombra.instanceMatrix.needsUpdate = true;
  }

  function atualizar(dt, camera, largura, altura, guardiao) {
    desenharSombras(guardiao);
    if (!chefao) return;
    if (fase !== 'pausada') {
      tempo += dt;
      const prontas = pendentes.filter((item) => item.quando <= tempo);
      pendentes = pendentes.filter((item) => item.quando > tempo);
      for (const item of prontas) item.tarefa();
      const posChefao = chefao.personagem.corpo.position;
      mover(chefao, dt, 3.2, 0, 24);
      for (const unidade of oponentes) mover(unidade, dt, 4.15, unidade.personagem.corpo.position.x);
      for (const unidade of defensores.values()) mover(unidade, dt, 6 + unidade.indice % 5 * .55, posChefao.x, posChefao.z);
      projeteis.atualizar(dt);
    }
    nomesVisiveis.length = 0;
    nomeNaTela(chefao, camera, largura, altura);
    for (const unidade of defensores.values()) nomeNaTela(unidade, camera, largura, altura);
  }

  return { receber, atualizar };
}
