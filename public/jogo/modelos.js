import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const cache = new Map();
const rigsPreparados = new WeakSet();
const aventureiros = '/assets/KayKit_Adventurers_2.0_FREE';
const esqueletos = '/assets/KayKit_Skeletons_1.1_FREE';
const castelo = '/assets/kenney_castle-kit/Models/GLB%20format';

function modelo(url) {
  if (!cache.has(url)) {
    cache.set(url, loader.loadAsync(url).catch((erro) => {
      cache.delete(url);
      throw new Error(`Não foi possível carregar ${decodeURI(url.split('/').at(-1))}.`, { cause: erro });
    }));
  }
  return cache.get(url);
}

export function pecaCastelo(nome) {
  return modelo(`${castelo}/${nome}.glb`);
}

async function animacoes(pasta) {
  const pastaRig = `${pasta}/Animations/gltf/Rig_Medium`;
  const [geral, movimento] = await Promise.all([
    modelo(`${pastaRig}/Rig_Medium_General.glb`),
    modelo(`${pastaRig}/Rig_Medium_MovementBasic.glb`),
  ]);
  return new Map([...geral.animations, ...movimento.animations].map((clipe) => [clipe.name, clipe]));
}

const aventureiro = (nome) => modelo(`${aventureiros}/Characters/gltf/${nome}.glb`);
const item = (nome) => modelo(`${aventureiros}/Assets/gltf/${nome}.gltf`);
const ossos = (nome) => modelo(`${esqueletos}/characters/gltf/Skeleton_${nome}.glb`);
const itemEsqueleto = (nome) => modelo(`${esqueletos}/assets/gltf/Skeleton_${nome}.gltf`);

export async function guerreiro() {
  const [cavaleiro, clipes, espada, escudo] = await Promise.all([
    aventureiro('Knight'), animacoes(aventureiros), item('sword_1handed'), item('shield_badge'),
  ]);
  return { modelo: compactarRig(cavaleiro.scene), clipes, espada: espada.scene, escudo: escudo.scene };
}

function compactarRig(cena) {
  if (rigsPreparados.has(cena)) return cena;
  rigsPreparados.add(cena);
  const lotes = [];
  cena.updateMatrixWorld(true);
  cena.traverse((malha) => {
    if (!malha.isSkinnedMesh || Array.isArray(malha.material)) return;
    const lote = lotes.find(([base]) => base.parent === malha.parent && base.material === malha.material &&
      base.skeleton === malha.skeleton && base.matrix.equals(malha.matrix) && base.bindMatrix.equals(malha.bindMatrix));
    if (lote) lote.push(malha);
    else lotes.push([malha]);
  });
  for (const [base, ...partes] of lotes) {
    if (!partes.length) continue;
    const geometria = mergeGeometries([base, ...partes].map((item) => item.geometry));
    if (!geometria) continue;
    base.geometry = geometria;
    for (const parte of partes) parte.removeFromParent();
  }
  return cena;
}

function tingir(original, cor) {
  const cena = clone(original);
  cena.traverse((objeto) => {
    if (!objeto.isMesh) return;
    objeto.material = objeto.material.clone();
    objeto.material.color.set(cor);
  });
  return cena;
}

export async function carregarExercitos(cavaleiro) {
  const [rogue, mago, minion, chefe, besta, cajado, lamina, machado, escudo, clipesEsqueletos] = await Promise.all([
    aventureiro('Rogue_Hooded'), aventureiro('Mage'), ossos('Minion'), ossos('Warrior'),
    item('crossbow_1handed'), item('staff'), itemEsqueleto('Blade'), itemEsqueleto('Axe'), itemEsqueleto('Shield_Large_A'), animacoes(esqueletos),
  ]);
  const { clipes } = cavaleiro;
  const modeloRogue = compactarRig(rogue.scene);
  const modeloMago = compactarRig(mago.scene);
  return {
    recruta: { modelo: modeloRogue, clipes, direita: cavaleiro.espada, ataque: 'Throw' },
    arqueiro: { modelo: modeloRogue, clipes, direita: besta.scene, ataque: 'Use_Item' },
    mago: { modelo: modeloMago, clipes, direita: cajado.scene, ataque: 'Use_Item' },
    curandeiro: { modelo: tingir(modeloMago, '#88ffd0'), clipes, direita: tingir(cajado.scene, '#86ffd2'), ataque: 'Use_Item' },
    cavaleiro: { modelo: cavaleiro.modelo, clipes, direita: cavaleiro.espada, esquerda: cavaleiro.escudo, ataque: 'Throw' },
    esqueleto: { modelo: compactarRig(minion.scene), clipes: clipesEsqueletos, direita: lamina.scene, ataque: 'Throw' },
    chefao: { modelo: compactarRig(chefe.scene), clipes: clipesEsqueletos, direita: machado.scene, esquerda: escudo.scene, ataque: 'Throw' },
  };
}
