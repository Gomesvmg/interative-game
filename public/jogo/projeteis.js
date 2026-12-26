import * as THREE from 'three';

const maximo = 120;
const configuracoes = {
  flecha: { cor: '#fff2ca', largura: .092, comprimento: .82, arco: 2.4, velocidade: 19 },
  magia: { cor: '#a28cff', largura: .23, comprimento: .88, arco: 1.1, velocidade: 15 },
  cura: { cor: '#85ffc2', largura: .21, comprimento: .72, arco: 1.3, velocidade: 14 },
  espada: { cor: '#f5cf8e', largura: .14, comprimento: .68, arco: .6, velocidade: 20 },
  osso: { cor: '#ffa784', largura: .23, comprimento: 1, arco: 1.35, velocidade: 19 },
};

export function criarProjeteis(cena) {
  const malha = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial(), maximo);
  malha.name = 'Projéteis';
  malha.frustumCulled = false;
  malha.count = 0;
  cena.add(malha);
  const corpo = new THREE.Object3D();
  const eixo = new THREE.Vector3(0, 1, 0);
  const direcao = new THREE.Vector3();
  const projeteis = [];

  function lancar(tipo, origem, alvo) {
    if (projeteis.length >= maximo) return;
    const config = configuracoes[tipo];
    projeteis.push({ config, origem: origem.clone(), alvo: alvo.clone(), tempo: 0,
      duracao: Math.max(.25, origem.distanceTo(alvo) / config.velocidade), cor: new THREE.Color(config.cor) });
  }

  function atualizar(dt) {
    let visiveis = 0;
    for (const projetil of projeteis) {
      projetil.tempo += dt;
      const { config, origem, alvo, tempo, duracao, cor } = projetil;
      const t = tempo / duracao;
      if (t >= 1) continue;
      projeteis[visiveis] = projetil;
      corpo.position.lerpVectors(origem, alvo, t);
      corpo.position.y += Math.sin(t * Math.PI) * config.arco;
      direcao.subVectors(alvo, origem);
      direcao.y += Math.cos(t * Math.PI) * config.arco * Math.PI;
      corpo.quaternion.setFromUnitVectors(eixo, direcao.normalize());
      corpo.scale.set(config.largura, config.comprimento, config.largura);
      corpo.updateMatrix();
      malha.setMatrixAt(visiveis, corpo.matrix);
      malha.setColorAt(visiveis, cor);
      visiveis++;
    }
    projeteis.length = visiveis;
    malha.count = visiveis;
    if (visiveis) {
      malha.instanceMatrix.needsUpdate = true;
      malha.instanceColor.needsUpdate = true;
    }
  }

  return { lancar, atualizar, limpar: () => { projeteis.length = 0; malha.count = 0; } };
}
