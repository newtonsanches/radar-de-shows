import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { avaliarRegiao, locaisDoPerfil, distanciaKm, criarGeo, pontuar } from '../js/recomendar.js';
import { doRadar, doCatalogo, juntar, grafiaCerta } from '../js/sugestoes.js';

const municipios = JSON.parse(await readFile(new URL('../data/municipios.json', import.meta.url), 'utf8'));
const geo = criarGeo(municipios);

test('municípios do IBGE: lista completa, com coordenadas', () => {
  assert.ok(municipios.total > 5500);
  assert.equal(Object.keys(municipios.ufs).length, 27);
  assert.ok(geo.coord('são paulo', 'SP'));
  assert.ok(geo.cidades('MG').includes('Belo Horizonte'));
});

test('distância: São Paulo a Campinas fica perto de 80 km em linha reta', () => {
  const km = distanciaKm(geo.coord('São Paulo', 'SP'), geo.coord('Campinas', 'SP'));
  assert.ok(km > 60 && km < 100, String(km));
});

test('perfil antigo vira lugares sem perder nada', () => {
  assert.deepEqual(locaisDoPerfil({ cidades: ['Campinas'], cidadesUf: ['SP'], estados: ['MG'] }),
    [{ cidade: 'Campinas', uf: 'SP', raio: 0 }, { uf: 'MG', raio: 'estado' }, { uf: 'SP', raio: 'estado' }]);
  assert.deepEqual(locaisDoPerfil({ locais: [], cidades: ['X'] }), []);
});

test('raio: show dentro do raio pontua; fora do raio não; estado inteiro e vizinho', () => {
  const show = { cidade: 'São Paulo', uf: 'SP' };
  const raio100 = { locais: [{ cidade: 'Campinas', uf: 'SP', raio: 100 }] };
  const r = avaliarRegiao(show, raio100, geo);
  assert.equal(r.tipo, 'raio'); assert.match(r.motivo, /km de Campinas/);
  assert.equal(avaliarRegiao(show, { locais: [{ cidade: 'Campinas', uf: 'SP', raio: 30 }] }, geo), null);
  assert.equal(avaliarRegiao(show, { locais: [{ cidade: 'Campinas', uf: 'SP', raio: 0 }] }, geo), null);
  assert.equal(avaliarRegiao(show, { locais: [{ uf: 'SP', raio: 'estado' }] }, geo).tipo, 'estado');
  assert.equal(avaliarRegiao(show, { locais: [{ uf: 'MG', raio: 'estado' }] }, geo).tipo, 'vizinho');
  assert.equal(avaliarRegiao(show, { locais: [{ cidade: 'São Paulo', uf: 'SP', raio: 0 }] }, geo).tipo, 'cidade');
  // sem as coordenadas (geo ainda não carregou), o raio simplesmente não conta
  assert.equal(avaliarRegiao(show, raio100, null), null);
  // ordem de valor: cidade > raio > estado > vizinho
  const p = (perfil) => pontuar(show, perfil, new Date('2027-01-01'), geo).pontos;
  assert.ok(p({ locais: [{ cidade: 'São Paulo', uf: 'SP', raio: 0 }] }) > p(raio100));
  assert.ok(p(raio100) > p({ locais: [{ uf: 'SP', raio: 'estado' }] }));
});

test('ídolos: sugere grafia pelo Radar e pelo catálogo; grava a grafia certa', async () => {
  const shows = [{ artista: 'Gilberto Gil' }, { artista: 'Planeta Brasil', artistas_extras: ['Gilberto Gil', 'Gilsons'] }];
  assert.deepEqual(doRadar('gil', shows).map((x) => x.nome).sort(), ['Gilberto Gil', 'Gilsons']);
  const falso = async (u) => ({ ok: true, json: async () => ({ results: [{ artistName: 'Gilberto Gil', primaryGenreName: 'MPB' }, { artistName: 'João Gilberto' }] }) });
  const cat = await doCatalogo('gilbeto gil', { f: falso });
  assert.deepEqual(cat[0], { nome: 'Gilberto Gil', origem: 'MPB' });
  assert.equal(juntar(doRadar('gilberto', shows), cat).length, 2); // não repete
  assert.equal(grafiaCerta('gilberto gil', cat), 'Gilberto Gil');
  assert.equal(grafiaCerta('Banda Nova', cat), 'Banda Nova');
  // catálogo fora do ar: cai no MusicBrainz; tudo fora: lista vazia, sem erro
  let chamadas = 0;
  const mb = async (u) => { chamadas++; if (u.includes('itunes')) throw new Error('off'); return { ok: true, json: async () => ({ artists: [{ name: 'Iron Maiden', score: 100, country: 'GB' }, { name: 'Lixo', score: 20 }] }) }; };
  assert.deepEqual((await doCatalogo('iron maden', { f: mb })).map((x) => x.nome), ['Iron Maiden']);
  assert.deepEqual(await doCatalogo('xyz', { f: async () => { throw new Error('off'); } }), []);
  assert.equal(chamadas, 2);
});
