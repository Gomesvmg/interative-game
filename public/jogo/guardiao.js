import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const passo = 4.2;
const corrida = 8.2;
const raio = .48;
const alturaDosOlhos = 2.12;
const teclasJogaveis = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight']);
const distanciaIdeal = 9;
const angulosDeContorno = [1.12, -1.12, 1.9, -1.9, 2.65, -2.65];

export function livre(x, z, mapa) {
  const { oeste, leste, norte, sul } = mapa.limites;
  if (x - raio < oeste || x + raio > leste || z - raio < norte || z + raio > sul) return false;
  for (const { min, max } of mapa.obstaculos) {
    if (min.y > alturaDosOlhos || max.y <= 0) continue;
    const dx = x - THREE.MathUtils.clamp(x, min.x, max.x);
    const dz = z - THREE.MathUtils.clamp(z, min.z, max.z);
    if (dx * dx + dz * dz < raio * raio) return false;
  }
  return true;
}

export function criarGuardiao(cena, arquivos) {
  const rig = clone(arquivos.modelo);
  const grupo = new THREE.Group();
  grupo.name = 'Guardião do Reino';
  grupo.position.set(0, 0, 27);
  grupo.rotation.y = Math.PI;
  grupo.add(rig);
  for (const [lado, acessorio] of [['r', arquivos.espada], ['l', arquivos.escudo]]) {
    const mao = rig.getObjectByName(`handslot${lado}`);
    if (!mao) throw new Error('O ponto de encaixe do equipamento não está no rig.');
    const arma = acessorio.clone();
    mao.add(arma);
  }

  const mixer = new THREE.AnimationMixer(rig);
  const acoes = new Map();
  for (const [estado, nome] of Object.entries({ parado: 'Idle_A', andando: 'Walking_A', correndo: 'Running_A' })) {
    const clipe = arquivos.clipes.get(nome);
    if (!clipe) throw new Error(`Animação ${nome} não encontrada no KayKit.`);
    acoes.set(estado, mixer.clipAction(clipe));
  }
  let atual = acoes.get('parado').play();
  mixer.update(0);
  cena.add(grupo);

  function animar(estado, dt) {
    const proxima = acoes.get(estado);
    if (atual !== proxima) {
      atual.fadeOut(.17);
      proxima.reset().setEffectiveWeight(1).fadeIn(.17).play();
      atual = proxima;
    }
    mixer.update(dt);
  }

  return { grupo, animar };
}

export function controlarGuardiao(canvas, botao, camera, guardiao, mapa) {
  const teclas = new Set();
  const alvo = new THREE.Vector3();
  const deslocamento = new THREE.Vector3();
  const ponto = new THREE.Vector3();
  const raioCamera = new THREE.Ray();
  let yaw = 0;
  let pitch = .12;
  let usandoMouse = false;
  let arrastando = false;
  let capturado = false;
  let distanciaCamera = distanciaIdeal;
  let contornoAtual = 0;

  function olhar(dx, dy) {
    yaw = (yaw + dx * .003) % (Math.PI * 2);
    pitch = THREE.MathUtils.clamp(pitch + dy * .003, -.12, .96);
  }

  function ativar() {
    usandoMouse = true;
    botao.hidden = true;
    canvas.focus();
    canvas.requestPointerLock?.()?.catch(() => {});
  }

  botao.addEventListener('click', ativar);
  canvas.addEventListener('pointerdown', (evento) => {
    if (evento.button !== 0) return;
    if (!usandoMouse) { ativar(); return; }
    if (document.pointerLockElement === canvas) return;
    canvas.focus();
    arrastando = true;
    canvas.setPointerCapture(evento.pointerId);
  });
  canvas.addEventListener('lostpointercapture', () => { arrastando = false; });
  document.addEventListener('pointerlockchange', () => {
    arrastando = false;
    const ativo = document.pointerLockElement === canvas;
    if (!ativo) {
      teclas.clear();
      if (capturado) {
        botao.textContent = 'Capturar mouse';
        botao.hidden = false;
      }
    }
    capturado = ativo;
  });
  document.addEventListener('pointermove', (evento) => {
    if (document.pointerLockElement === canvas || arrastando) olhar(evento.movementX, evento.movementY);
  });
  document.addEventListener('keydown', (evento) => {
    if (!teclasJogaveis.has(evento.code) || evento.altKey || evento.ctrlKey || evento.metaKey) return;
    if (!usandoMouse || (document.activeElement !== canvas && document.pointerLockElement !== canvas)) return;
    teclas.add(evento.code);
    evento.preventDefault();
  });
  document.addEventListener('keyup', (evento) => teclas.delete(evento.code));
  window.addEventListener('blur', () => teclas.clear());
  document.addEventListener('visibilitychange', () => teclas.clear());

  function mover(dt) {
    const horizontal = Number(teclas.has('KeyD')) - Number(teclas.has('KeyA'));
    const vertical = Number(teclas.has('KeyW')) - Number(teclas.has('KeyS'));
    const rapido = teclas.has('ShiftLeft') || teclas.has('ShiftRight');
    const direcao = Math.atan2(horizontal, vertical) + yaw;
    const { position, rotation } = guardiao.grupo;
    let andou = false;
    if (horizontal || vertical) {
      const multiplicador = dt * (rapido ? corrida : passo);
      const dx = Math.sin(direcao) * multiplicador;
      const dz = -Math.cos(direcao) * multiplicador;
      if (Math.abs(dx) > .00001 && livre(position.x + dx, position.z, mapa)) {
        position.x += dx;
        andou = true;
      }
      if (Math.abs(dz) > .00001 && livre(position.x, position.z + dz, mapa)) {
        position.z += dz;
        andou = true;
      }
      const frente = Math.PI - direcao;
      const giro = Math.atan2(Math.sin(frente - rotation.y), Math.cos(frente - rotation.y));
      rotation.y += giro * (1 - Math.exp(-18 * dt));
    }
    guardiao.animar(andou ? (rapido ? 'correndo' : 'andando') : 'parado', dt);
  }

  function alcanceCamera(angulo) {
    deslocamento.set(-Math.sin(angulo) * Math.cos(pitch), Math.sin(pitch), Math.cos(angulo) * Math.cos(pitch));
    raioCamera.set(alvo, deslocamento);
    let disponivel = distanciaIdeal;
    for (const obstaculo of mapa.obstaculos) {
      if (raioCamera.intersectBox(obstaculo, ponto)) {
        disponivel = Math.min(disponivel, Math.max(.42, alvo.distanceTo(ponto) - .22));
      }
    }
    return disponivel;
  }

  function atualizarCamera(dt) {
    alvo.copy(guardiao.grupo.position).y += 2.85;
    let contorno = 0;
    let melhorAlcance = alcanceCamera(yaw);
    if (melhorAlcance < 4.5) {
      for (const alternativa of angulosDeContorno) {
        const alcance = alcanceCamera(yaw + alternativa);
        if (alcance > melhorAlcance) {
          contorno = alternativa;
          melhorAlcance = alcance;
        }
        if (melhorAlcance >= 5.1) break;
      }
    }
    contornoAtual = THREE.MathUtils.damp(contornoAtual, contorno, 13, dt);
    const disponivel = alcanceCamera(yaw + contornoAtual);
    distanciaCamera = Math.min(disponivel, THREE.MathUtils.damp(distanciaCamera, disponivel, 10, dt));
    camera.position.copy(alvo).addScaledVector(deslocamento, distanciaCamera);
    camera.position.y = Math.max(.34, camera.position.y);
    guardiao.grupo.visible = distanciaCamera >= 1.95;
    camera.lookAt(alvo);
    camera.updateMatrixWorld();
  }

  return { mover, atualizarCamera };
}
