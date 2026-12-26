const termosOfensivos = new Set([
  'arrombado', 'arrombada', 'buceta', 'caralho', 'desgracado', 'desgracada',
  'foder', 'foda', 'fodase', 'merda', 'nazista', 'piranha', 'porra', 'puta',
  'puto', 'retardado', 'retardada', 'vagabundo', 'vagabunda', 'viado',
]);

const substituicoes = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', '$': 's' };

export function filtrarNome(nome) {
  if (typeof nome !== 'string' || nome.length > 256) return 'Espectador';

  const limpo = nome.normalize('NFKC').replace(/\p{C}/gu, '');
  const formaBusca = limpo.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[013457@$]/g, (caractere) => substituicoes[caractere]);
  const palavras = formaBusca.match(/[a-z]+/g) ?? [];
  if (palavras.some((palavra) => termosOfensivos.has(palavra)) ||
      termosOfensivos.has(palavras.join(''))) return 'Espectador';

  const exibicao = limpo.replace(/[^\p{L}\p{M}\p{N} _.-]/gu, ' ').trim().replace(/\s+/g, ' ');
  const abreviado = Array.from(exibicao).slice(0, 24).join('').trim();
  return /[\p{L}\p{N}]/u.test(abreviado) ? abreviado : 'Espectador';
}
