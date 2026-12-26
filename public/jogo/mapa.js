import * as THREE from 'three';
import { pecaCastelo } from './modelos.js';

const limites = { oeste: -38, leste: 38, norte: -43, sul: 55 };
const coresGrama = ['#82955c', '#879d60', '#98a76b', '#7a8d5e', '#8e9e70'];
const coresPedra = ['#b7a88f', '#bfb299', '#a99e89', '#d2c4a6', '#8f9383'];
const novaMatriz = new THREE.Object3D();

function sorteador(semente) {
  return () => {
    semente = (Math.imul(semente, 1_664_525) + 1_013_904_223) >>> 0;
    return semente / 4_294_967_296;
  };
}

function instancia(cena, geometria, material, itens, sombras) {
  const mesh = new THREE.InstancedMesh(geometria, material, itens.length);
  mesh.castShadow = sombras;
  mesh.receiveShadow = true;
  for (const [i, [x, y, z, sx, sy, sz, angulo, cor]] of itens.entries()) {
    novaMatriz.position.set(x, y, z);
    novaMatriz.scale.set(sx, sy, sz);
    novaMatriz.rotation.set(0, angulo, 0);
    novaMatriz.updateMatrix();
    mesh.setMatrixAt(i, novaMatriz.matrix);
    if (cor) mesh.setColorAt(i, new THREE.Color(cor));
  }
  mesh.computeBoundingSphere();
  cena.add(mesh);
  return mesh;
}

function ceu(cena) {
  cena.fog = new THREE.FogExp2(0xcbd8cd, .009);
  const esfera = new THREE.Mesh(new THREE.SphereGeometry(145, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      horizonte: { value: new THREE.Color('#f4e2b7') },
      alto: { value: new THREE.Color('#468eac') },
      sol: { value: new THREE.Vector3(-.5, .43, -.74).normalize() },
    },
    vertexShader: `varying vec3 mundo;
      void main() { mundo = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 mundo; uniform vec3 horizonte, alto, sol;
      void main() {
        vec3 dir = normalize(mundo);
        float brilho = max(dot(dir, sol), 0.0);
        vec3 cor = mix(horizonte, alto, smoothstep(-.02, .71, dir.y));
        cor += vec3(.64, .39, .16) * (pow(brilho, 16.0) * .46 + smoothstep(.9973, .9988, brilho));
        gl_FragColor = vec4(cor, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  esfera.renderOrder = -1;
  cena.add(esfera);
  const luzAmbiente = new THREE.HemisphereLight(0xfff1cc, 0x718969, 1.55);
  const luzSol = new THREE.DirectionalLight(0xffe0ac, 2.25);
  luzSol.position.set(-31, 53, 34);
  luzSol.castShadow = true;
  luzSol.shadow.mapSize.set(2048, 2048);
  Object.assign(luzSol.shadow.camera, { left: -47, right: 47, bottom: -45, top: 45, near: 1, far: 145 });
  luzSol.shadow.normalBias = .055;
  luzSol.shadow.bias = -.0002;
  cena.add(luzAmbiente, luzSol);
}

function chao(cena, aleatorio) {
  const material = new THREE.MeshStandardMaterial({ roughness: .96 });
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x83955f, roughness: 1 }));
  piso.rotation.x = -Math.PI / 2;
  piso.position.y = -.04;
  piso.receiveShadow = true;
  cena.add(piso);

  const placas = [];
  for (let z = -34; z < 47; z += 1.32) {
    const patio = z < -6 && z > -26;
    const largura = patio ? 14 : (z < 29 ? 4.1 : 2.4);
    for (let x = -largura; x < largura; x += 1.45) {
      placas.push([x + .68 + (aleatorio() - .5) * .14, -.06, z + (aleatorio() - .5) * .15,
        1.29 + aleatorio() * .09, .12, 1.18, (aleatorio() - .5) * .09, coresPedra[Math.floor(aleatorio() * coresPedra.length)]]);
    }
  }
  instancia(cena, new THREE.BoxGeometry(), material, placas, false);

  const folhas = [];
  for (let i = 0; i < 2_900; i++) {
    const x = (aleatorio() - .5) * 131;
    const z = (aleatorio() - .46) * 150;
    if (Math.abs(x) < 5 || (z > -36 && z < 0 && Math.abs(x) < 24)) continue;
    const altura = .16 + aleatorio() * .31;
    folhas.push([x, altura * .43, z, .27 + aleatorio() * .22, altura, .17, aleatorio() * 6.28,
      coresGrama[Math.floor(aleatorio() * coresGrama.length)]]);
  }
  instancia(cena, new THREE.ConeGeometry(.65, 1, 3), material, folhas, false);

  const montes = [];
  const nuvens = [];
  for (let i = 0; i < 21; i++) {
    const angulo = i * Math.PI / 10.5;
    const raio = 76 + aleatorio() * 29;
    const altura = 9 + aleatorio() * 20;
    montes.push([Math.cos(angulo) * raio, altura * .16, Math.sin(angulo) * raio,
      15 + aleatorio() * 13, altura, 14 + aleatorio() * 12, angulo, i % 2 ? '#73908c' : '#a9b996']);
    for (let j = 0; j < 4; j++) {
      nuvens.push([Math.cos(angulo) * raio + j * 5, 30 + i % 4 * 4 + j % 2, Math.sin(angulo) * raio,
        5 + aleatorio() * 3, 1.6 + aleatorio(), 3 + aleatorio() * 2, angulo, i % 2 ? '#fff1d9' : '#ebf3ed']);
    }
  }
  instancia(cena, new THREE.DodecahedronGeometry(1, 0), material, montes, false);
  instancia(cena, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), nuvens, false);
}

function montarPecas(cena, montagens, carregados) {
  for (const [nome, poses] of montagens) {
    const original = carregados.get(nome).scene;
    original.updateMatrixWorld(true);
    original.traverse((peca) => {
      if (!peca.isMesh) return;
      const lote = new THREE.InstancedMesh(peca.geometry, peca.material, poses.length);
      const matriz = new THREE.Matrix4();
      for (const [i, pose] of poses.entries()) {
        lote.setMatrixAt(i, matriz.multiplyMatrices(pose, peca.matrixWorld));
      }
      lote.castShadow = true;
      lote.receiveShadow = true;
      lote.name = nome;
      lote.computeBoundingSphere();
      cena.add(lote);
    });
  }
}

export async function criarMapa(cena) {
  const aleatorio = sorteador(325);
  const montagens = new Map();
  const obstaculos = [];

  function peca(nome, x, y, z, tamanho, angulo = 0) {
    novaMatriz.position.set(x, y, z);
    novaMatriz.scale.setScalar(tamanho);
    novaMatriz.rotation.set(0, angulo, 0);
    novaMatriz.updateMatrix();
    if (!montagens.has(nome)) montagens.set(nome, []);
    montagens.get(nome).push(novaMatriz.matrix.clone());
  }

  function colisor(x, z, largura, profundidade, altura, base = 0) {
    obstaculos.push(new THREE.Box3(
      new THREE.Vector3(x - largura / 2, base, z - profundidade / 2),
      new THREE.Vector3(x + largura / 2, base + altura, z + profundidade / 2),
    ));
  }

  function torre(x, z, tamanho, telhado = true) {
    peca('tower-square-base', x, 0, z, tamanho);
    peca('tower-square-mid-windows', x, tamanho, z, tamanho);
    peca(telhado ? 'tower-square-top-roof-high' : 'tower-square-top', x, tamanho * 2, z, tamanho);
    peca('flag-wide', x, tamanho * (telhado ? 3.22 : 2.25), z, 4.2, Math.PI / 2);
    colisor(x, z, tamanho * .98, tamanho * .98, tamanho * 2.5);
  }

  function muralha(x, z, lateral) {
    peca('wall', x, 0, z, 6, lateral ? 0 : Math.PI / 2);
    colisor(x, z, 6, 6, 7.7);
  }

  for (const lado of [-1, 1]) {
    for (const x of [7.25, 13.25, 19.25]) muralha(lado * x, 0, false);
    for (const z of [-6, -12, -18, -24, -30]) muralha(lado * 24, z, true);
    for (const z of [0, -36]) torre(lado * 24, z, 7.8);
    for (const x of [3, 9, 15, 21]) muralha(lado * x, -36, false);
    torre(lado * 10, -29, 7.4, false);
  }
  torre(0, -32, 10.1);
  peca('tower-square-arch', 0, 0, 0, 9.2);
  peca('tower-square-mid-windows', 0, 9.2, 0, 9.2);
  peca('tower-square-top', 0, 18.4, 0, 9.2);
  peca('flag-wide', 0, 20.8, 0, 5.2, Math.PI / 2);
  colisor(-3.18, 0, 2.65, 8.55, 21);
  colisor(3.18, 0, 2.65, 8.55, 21);
  colisor(0, 0, 4.1, 8.55, 16.5, 4.1);
  for (const lado of [-1, 1]) {
    peca('gate', lado * 2.08, 0, -.5, 4.3);
    peca('flag-banner-long', lado * 3.15, 10.5, 4.34, 4.4, Math.PI / 2);
    peca('flag-pennant', lado * 5.4, 0, 13.5, 4.9, Math.PI / 2);
  }

  for (const [x, z, escala] of [[-13, 16, 2.1], [14, 25, 2.4], [-16, 35, 2.4]]) {
    peca('siege-ram', x, 0, z, escala, Math.PI / 2);
    colisor(x, z, escala * 1.22, escala * 1.85, escala * 1.2);
  }
  for (let i = 0; i < 39; i++) {
    const x = (i % 2 ? -1 : 1) * (29 + aleatorio() * 31);
    const z = -49 + aleatorio() * 112;
    const escala = 2 + aleatorio() * 3.3;
    peca('tree-large', x, 0, z, escala, aleatorio() * Math.PI);
    colisor(x, z, escala * .4, escala * .4, escala * 1.65);
  }
  for (const [x, z, escala] of [[-16, 10, 3], [17, 19, 2.3], [-11, 48, 2.9], [23, 39, 2.6], [-17, -17, 1.9], [18, -20, 2]]) {
    peca('rocks-large', x, 0, z, escala);
    colisor(x, z, escala, escala * 1.12, escala * .51);
  }

  const carregados = new Map(await Promise.all([...montagens.keys()].map(async (nome) => [nome, await pecaCastelo(nome)])));
  ceu(cena);
  chao(cena, aleatorio);
  montarPecas(cena, montagens, carregados);
  return { obstaculos, limites };
}

export function zona(x, z) {
  if (Math.abs(x) < 4.4 && Math.abs(z) < 4.4) return 'Portão principal';
  if (Math.abs(x) < 24 && z < 0 && z > -36) return 'Pátio do castelo';
  return 'Campo de batalha';
}
