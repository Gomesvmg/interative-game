import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { criarSimulador } from './eventos/simulador.js';
import { MotorJogo } from './jogo/motor.js';

const publico = new URL('../public/', import.meta.url);
const endereco = '127.0.0.1';
const porta = Number(process.env.PORT ?? 3333);
const chave = randomBytes(18).toString('base64url');
const jogo = new MotorJogo();
const simulador = criarSimulador((evento) => jogo.receberEvento(evento));
const app = express();
const servidor = createServer(app);
const transmissoes = new WebSocketServer({ server: servidor, path: '/estado', maxPayload: 1024 });

app.disable('x-powered-by');
app.use((_req, res, proximo) => {
  res.set('Cache-Control', 'no-store');
  proximo();
});

for (const tela of ['jogo', 'painel']) {
  app.get(`/${tela}`, (_req, res) => res.sendFile(fileURLToPath(new URL(`${tela}/index.html`, publico))));
}
app.get('/', (_req, res) => res.redirect('/painel'));
const three = new URL('../node_modules/three/', import.meta.url);
app.use('/three/build', express.static(fileURLToPath(new URL('build/', three)), { index: false }));
app.use('/three/addons', express.static(fileURLToPath(new URL('examples/jsm/', three)), { index: false }));
app.use(express.static(fileURLToPath(publico), { index: false, redirect: false }));

function autorizar(req, res, proximo) {
  const recebido = Buffer.from(req.get('authorization') ?? '');
  const esperado = Buffer.from(`Bearer ${chave}`);
  if (recebido.length !== esperado.length || !timingSafeEqual(recebido, esperado)) {
    return res.status(401).json({ mensagem: 'Confira a chave exibida no terminal.' });
  }
  proximo();
}

app.use('/api/painel', autorizar, express.json({ limit: '4kb' }));
app.get('/api/painel', (_req, res) => res.json(simulador.estado()));

const comandos = {
  iniciar: () => jogo.iniciar(),
  pausar: () => jogo.pausar(),
  retomar: () => jogo.retomar(),
  reiniciar: () => { jogo.reiniciar(); return true; },
};

app.post('/api/painel/acao', (req, res) => {
  const acao = req.body?.acao;
  if (typeof acao !== 'string' || !Object.hasOwn(comandos, acao)) {
    return res.status(400).json({ mensagem: 'Comando desconhecido.' });
  }
  if (!comandos[acao]()) return res.status(409).json({ mensagem: 'Comando indisponível nesta fase.' });
  publicar();
  res.json({ ok: true });
});

app.post('/api/painel/evento', (req, res) => {
  if (jogo.estado().fase !== 'ativa') return res.status(409).json({ mensagem: 'Inicie ou retome a rodada para simular eventos.' });
  const resultado = simulador.manual(req.body ?? {});
  if (!resultado) {
    return res.status(422).json({ mensagem: 'Evento recusado. Confira a fase da rodada, os dados e os limites por pessoa.' });
  }
  if (resultado === 'pendente') return res.status(202).json({ pendente: true });
  publicar();
  res.json({ ok: true });
});

app.post('/api/painel/simulador', (req, res) => {
  if (!simulador.configurar(req.body?.ativo, req.body?.quantidade)) {
    return res.status(422).json({ mensagem: 'Quantidade de espectadores inválida.' });
  }
  res.json(simulador.estado());
});

app.use('/api/painel', (erro, _req, res, _proximo) => {
  const status = erro.status === 413 ? 413 : 400;
  res.status(status).json({ mensagem: status === 413 ? 'Evento grande demais.' : 'Dados da solicitação inválidos.' });
});

function publicar(estado = jogo.estado()) {
  const mensagem = JSON.stringify(estado);
  for (const cliente of transmissoes.clients) {
    if (cliente.readyState === WebSocket.OPEN && cliente.bufferedAmount < 64 * 1024) cliente.send(mensagem);
  }
}

transmissoes.on('connection', (cliente) => {
  cliente.on('error', () => cliente.terminate());
  cliente.send(JSON.stringify(jogo.estado()));
});

const atualizacao = setInterval(() => {
  simulador.atualizar(jogo.estado(), performance.now());
  if (transmissoes.clients.size) publicar();
}, 200);
servidor.on('close', () => clearInterval(atualizacao));

servidor.listen(porta, endereco, () => {
  const url = `http://${endereco}:${servidor.address().port}`;
  console.log(`Cerco ao Reino | ${url}/jogo\nPainel | ${url}/painel\nChave do painel | ${chave}`);
});
