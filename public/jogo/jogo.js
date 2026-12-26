import * as THREE from 'three';
import { conectarEstado, formatarTempo } from '/conexao.js';
import { carregarExercitos, guerreiro } from './modelos.js';
import { criarMapa, zona } from './mapa.js';
import { controlarGuardiao, criarGuardiao } from './guardiao.js';
import { criarExercitos } from './exercitos.js';

const el = (id) => document.getElementById(id);
const tela = el('jogo');
const canvas = el('mundo');
const nome = el('nome');
const carregar = el('carregamento');
const explorar = el('explorar');
const pontoNome = new THREE.Vector3();
const fases = { aguardando: 'Aguardando rodada', ativa: 'Rodada em andamento', pausada: 'Rodada pausada', encerrada: 'Rodada encerrada' };
let ultimaFase = 'Aguardando rodada';
let ultimoResultado;
let estadoRecebido;
let exercitos;
let primeiraMensagem = true;

function barra(id, valor, maximo) {
  el(id).max = maximo ?? 1;
  el(id).value = valor ?? 0;
}

function resultado(estado) {
  const chave = estado.resultado ? estado.numeroRodada : undefined;
  if (chave === ultimoResultado) return;
  ultimoResultado = chave;
  el('fim').hidden = !estado.resultado;
  if (!estado.resultado) return;
  el('resultado').textContent = estado.resultado.tipo === 'vitoria' ? 'Vitória do reino' : 'O reino caiu';
  el('ranking').replaceChildren(...estado.ranking.slice(0, 5).map((jogador) => {
    const li = document.createElement('li');
    li.textContent = `${jogador.nome} · ${jogador.pontos} pts`;
    return li;
  }));
}

conectarEstado((estado) => {
  estadoRecebido = estado;
  exercitos?.receber(estado, primeiraMensagem);
  primeiraMensagem = false;
  ultimaFase = fases[estado.fase];
  el('fase').textContent = ultimaFase;
  el('nivel').textContent = `Nível ${estado.nivel ?? estado.proximoNivel}`;
  el('tempo').textContent = estado.tempoRestanteMs === undefined ? '—:—' : formatarTempo(estado.tempoRestanteMs);
  for (const id of ['chefao', 'muralha']) {
    const vida = estado[id];
    barra(id, vida?.vida, vida?.vidaMaxima);
    el(`vida-${id}`).textContent = vida ? `${vida.vida} / ${vida.vidaMaxima}` : '—';
  }
  barra('curtidas', estado.curtidas?.barra, estado.curtidas?.meta);
  el('votos-a').textContent = estado.votacao?.A ?? 0;
  el('votos-b').textContent = estado.votacao?.B ?? 0;
  resultado(estado);
}, (online) => {
  if (!online) primeiraMensagem = true;
  el('fase').textContent = online ? ultimaFase : 'Reconectando ao servidor…';
});

function contarTropas({ defensores, espera, inimigos, limite }) {
  const tropas = el('tropas');
  tropas.hidden = !inimigos;
  const texto = `${defensores + inimigos + 1}/${limite} em campo · ${defensores} do chat${espera ? ` · ${espera} na fila` : ''}`;
  if (tropas.textContent !== texto) tropas.textContent = texto;
}

async function iniciar() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch (erro) {
    throw new Error('O navegador precisa de WebGL 2 para abrir o mapa. Confira a aceleração gráfica.', { cause: erro });
  }
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const cena = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 9 / 16, .13, 170);
  const base = guerreiro();
  const [mapa, arquivos, modelosTropas] = await Promise.all([criarMapa(cena), base, base.then(carregarExercitos)]);
  const guardiao = criarGuardiao(cena, arquivos);
  const controle = controlarGuardiao(canvas, explorar, camera, guardiao, mapa);
  exercitos = criarExercitos(cena, modelosTropas, el('nomes-tropas'), mapa.obstaculos, contarTropas);
  if (estadoRecebido) exercitos.receber(estadoRecebido, true);
  let largura = 0;
  let altura = 0;

  const ajustar = () => {
    largura = tela.clientWidth;
    altura = tela.clientHeight;
    if (!largura || !altura) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1080 / largura, 1920 / altura));
    renderer.setSize(largura, altura, false);
    camera.aspect = largura / altura;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(ajustar).observe(tela);
  ajustar();
  carregar.hidden = true;
  explorar.hidden = false;
  let anterior;
  let localAnterior;
  let quadros = 0;
  let inicioMedicao;
  let custoQuadros = 0;
  const mostrarFps = new URLSearchParams(location.search).get('fps') === '1';
  const gl = renderer.getContext();
  const infoGpu = mostrarFps && gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = infoGpu ? gl.getParameter(infoGpu.UNMASKED_RENDERER_WEBGL) : '';
  renderer.setAnimationLoop((agora) => {
    const inicioQuadro = mostrarFps ? performance.now() : 0;
    const intervalo = (agora - (anterior ?? agora)) / 1000;
    const dt = Math.min(.045, intervalo);
    anterior = agora;
    controle.mover(dt);
    controle.atualizarCamera(dt);
    exercitos.atualizar(Math.min(1, intervalo), camera, largura, altura, guardiao.grupo);

    const posicao = guardiao.grupo.position;
    pontoNome.copy(posicao).y += 2.62;
    pontoNome.project(camera);
    nome.hidden = !guardiao.grupo.visible || pontoNome.z > 1 || Math.abs(pontoNome.x) > .97 || Math.abs(pontoNome.y) > .98;
    if (!nome.hidden) {
      nome.style.left = `${(pontoNome.x + 1) * 50}%`;
      nome.style.top = `${(1 - pontoNome.y) * 50}%`;
    }
    const local = zona(posicao.x, posicao.z);
    if (localAnterior !== local) {
      localAnterior = local;
      el('local').textContent = local;
    }
    renderer.render(cena, camera);
    if (mostrarFps) {
      inicioMedicao ??= agora;
      if (agora - inicioMedicao >= 1500) {
        const fps = Math.round(quadros * 1000 / (agora - inicioMedicao));
        const marcador = el('fps');
        marcador.hidden = false;
        marcador.textContent = `${fps} FPS · ${canvas.width} × ${canvas.height}`;
        const custoMedio = (custoQuadros / Math.max(1, quadros)).toFixed(1);
        marcador.title = `${custoMedio} ms de CPU por quadro · ${renderer.info.render.calls} chamadas de desenho · ${renderer.info.render.triangles} triângulos · aba ${document.visibilityState}${gpu ? ` · ${gpu}` : ''}`;
        inicioMedicao = agora;
        quadros = 0;
        custoQuadros = 0;
      }
      custoQuadros += performance.now() - inicioQuadro;
      quadros++;
    }
  });

  canvas.addEventListener('webglcontextlost', () => {
    carregar.hidden = false;
    carregar.textContent = 'A renderização 3D foi interrompida. Recarregue a tela para continuar.';
  });
}

iniciar().catch((erro) => {
  console.error(erro);
  carregar.textContent = erro.message;
});
