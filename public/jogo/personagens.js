import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export function criarPersonagem(tipo, arquivos) {
  const rig = clone(arquivos.modelo);
  const corpo = new THREE.Group();
  corpo.add(rig);
  for (const [lado, item] of [['r', arquivos.direita], ['l', arquivos.esquerda]]) {
    const encaixe = rig.getObjectByName(`handslot${lado}`);
    if (encaixe && item) encaixe.add(item.clone());
  }

  const mixer = new THREE.AnimationMixer(rig);
  const estados = {
    parado: 'Idle_A', marcha: 'Walking_A', ataque: arquivos.ataque,
    caindo: 'Death_A', brindando: 'Jump_Full_Short',
  };
  const acoes = new Map(Object.entries(estados).map(([estado, nome]) => {
    const clipe = arquivos.clipes.get(nome);
    if (!clipe) throw new Error(`O modelo ${tipo} precisa da animação ${nome}.`);
    const acao = mixer.clipAction(clipe);
    if (estado === 'ataque' || estado === 'caindo') {
      acao.setLoop(THREE.LoopOnce, 1);
      acao.clampWhenFinished = true;
    }
    return [estado, acao];
  }));
  let atual;

  function animar(estado, variante = 1) {
    const proxima = acoes.get(estado);
    if (proxima === atual) return;
    atual?.fadeOut(.14);
    proxima.reset().setEffectiveWeight(1).setEffectiveTimeScale(variante).fadeIn(.14).play();
    atual = proxima;
  }

  function limpar() {
    mixer.stopAllAction();
    atual = undefined;
    animar('parado');
    mixer.update(.16);
  }

  const etiqueta = document.createElement('span');
  etiqueta.className = 'nome nome-tropa';
  return { corpo, animar, limpar, atualizarPose: (dt) => mixer.update(dt), etiqueta, tipo };
}

export function virar(corpo, dx, dz, dt) {
  if (dx * dx + dz * dz < .002) return;
  const diferenca = Math.atan2(dx, dz) - corpo.rotation.y;
  corpo.rotation.y += Math.atan2(Math.sin(diferenca), Math.cos(diferenca)) * (1 - Math.exp(-14 * dt));
}
