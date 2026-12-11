import JSZip from 'jszip';
import type {
  BingoSorteio,
  CadastroCampanha,
  Campanha,
  CartelaManual,
  Folha,
  LoteImpressao,
  Maco,
  ResultadoImportacaoTxt,
  TipoCampanha,
} from '../types/bingo';
import {
  MAX_LOTES_POR_VEZ,
  NUMERO_INICIAL,
  agoraFormatado,
  calcularSituacaoCartelasManuais,
  calcularSituacaoSorteio,
  formatarNumeroFolha,
  intervaloProximoLote,
  normalizarCodigo,
  novaCartela,
  numerosDoLote,
  slug,
} from './bingoLogic';

const DB_NAME = 'bingo_qr_campanhas_db';
const DB_VERSION = 2;
const KEY_CAMPANHA_ABERTA = 'bingo_qr_campanha_aberta';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('campanhas')) {
        const s = db.createObjectStore('campanhas', { keyPath: 'id', autoIncrement: true });
        s.createIndex('nome', 'nome', { unique: true });
      }
      if (!db.objectStoreNames.contains('lotes')) {
        const s = db.createObjectStore('lotes', { keyPath: 'id' });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
      }
      if (!db.objectStoreNames.contains('folhas')) {
        const s = db.createObjectStore('folhas', { keyPath: 'id' });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
        s.createIndex('campanhaLote', ['campanhaId', 'loteNumero'], { unique: false });
      }
      if (!db.objectStoreNames.contains('macos')) {
        const s = db.createObjectStore('macos', { keyPath: 'id', autoIncrement: true });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
      }
      if (!db.objectStoreNames.contains('cadastros')) {
        const s = db.createObjectStore('cadastros', { keyPath: 'id' });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
        s.createIndex('macoId', 'macoId', { unique: false });
      }
      if (!db.objectStoreNames.contains('cartelasManuais')) {
        const s = db.createObjectStore('cartelasManuais', { keyPath: 'id' });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
      }
      if (!db.objectStoreNames.contains('bingos')) {
        const s = db.createObjectStore('bingos', { keyPath: 'id', autoIncrement: true });
        s.createIndex('campanhaId', 'campanhaId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getCampanhaAbertaId(): number | null {
  const raw = localStorage.getItem(KEY_CAMPANHA_ABERTA);
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function setCampanhaAbertaId(id: number | null): void {
  if (id === null) {
    localStorage.removeItem(KEY_CAMPANHA_ABERTA);
  } else {
    localStorage.setItem(KEY_CAMPANHA_ABERTA, String(id));
  }
}

// ---------- Campanhas ----------

export async function listarCampanhas(): Promise<Campanha[]> {
  const db = await openDb();
  const tx = db.transaction('campanhas', 'readonly');
  const rows = await reqPromise(tx.objectStore('campanhas').getAll());
  return (rows as Campanha[]).sort((a, b) => a.id - b.id);
}

export async function obterCampanha(id: number): Promise<Campanha | null> {
  const db = await openDb();
  const tx = db.transaction('campanhas', 'readonly');
  const row = await reqPromise(tx.objectStore('campanhas').get(id));
  return (row as Campanha | undefined) ?? null;
}

export async function criarCampanha(
  nome: string,
  modoScannerLivre = false,
  tipo: TipoCampanha = 'qr',
  totalBolas = 75
): Promise<Campanha> {
  const nomeLimpo = nome.trim();
  if (!nomeLimpo) throw new Error('Informe o nome da campanha');
  const todas = await listarCampanhas();
  if (todas.some((c) => c.nome.toLowerCase() === nomeLimpo.toLowerCase())) {
    throw new Error('Já existe uma campanha com esse nome');
  }
  const bolasVal = Math.max(30, Math.min(75, Math.round(totalBolas || 75)));
  const ultima = todas[todas.length - 1];
  const proximoNumero = ultima ? ultima.proximoNumero : NUMERO_INICIAL;

  const db = await openDb();
  const tx = db.transaction('campanhas', 'readwrite');
  const nova: Omit<Campanha, 'id'> = {
    nome: nomeLimpo,
    tipo,
    criadoEm: agoraFormatado(),
    proximoNumero,
    qtdCartelas: null,
    premiosImpressao: tipo === 'manual' ? ['1º Prêmio'] : [],
    imgEsqDataUrl: null,
    imgDirDataUrl: null,
    imgEsqName: null,
    imgDirName: null,
    imgMarcaDaguaDataUrl: null,
    imgMarcaDaguaName: null,
    marcaDaguaOpacidade: 0.12,
    totalBolas: bolasVal,
    encerrada: false,
    modoScannerLivre,
  };
  const id = (await reqPromise(tx.objectStore('campanhas').add(nova))) as number;
  await txDone(tx);
  return { ...nova, id };
}

export async function atualizarModoScannerLivre(cid: number, ativo: boolean): Promise<void> {
  const camp = await obterCampanha(cid);
  if (!camp) return;
  const db = await openDb();
  const tx = db.transaction('campanhas', 'readwrite');
  tx.objectStore('campanhas').put({ ...camp, modoScannerLivre: ativo });
  await txDone(tx);
}

export async function apagarCampanha(cid: number): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(
    ['campanhas', 'lotes', 'folhas', 'macos', 'cadastros', 'cartelasManuais', 'bingos'],
    'readwrite'
  );
  const deleteByIndex = async (storeName: string, indexName: string) => {
    const store = tx.objectStore(storeName);
    const keys = await reqPromise(store.index(indexName).getAllKeys(cid));
    for (const k of keys) store.delete(k);
  };
  await deleteByIndex('lotes', 'campanhaId');
  await deleteByIndex('folhas', 'campanhaId');
  await deleteByIndex('macos', 'campanhaId');
  await deleteByIndex('cadastros', 'campanhaId');
  await deleteByIndex('cartelasManuais', 'campanhaId');
  await deleteByIndex('bingos', 'campanhaId');
  tx.objectStore('campanhas').delete(cid);
  await txDone(tx);
  if (getCampanhaAbertaId() === cid) {
    setCampanhaAbertaId(null);
  }
}

// ---------- Configuração ----------

export async function salvarConfiguracaoCampanha(
  cid: number,
  qtdCartelas: number,
  premios: string[],
  imgEsq?: { dataUrl: string; name: string } | null,
  imgDir?: { dataUrl: string; name: string } | null,
  imgMarcaDagua?: { dataUrl: string; name: string } | null | 'remover',
  marcaDaguaOpacidade?: number,
  totalBolas?: number
): Promise<void> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  if (camp.encerrada) throw new Error('Campanha encerrada');
  const lotes = await listarLotes(cid);
  if (lotes.length > 0) throw new Error('Configuração travada: já existem lotes gerados');
  if (!Number.isInteger(qtdCartelas) || qtdCartelas < 1 || qtdCartelas > 50) {
    throw new Error('A quantidade de cartelas deve ficar entre 1 e 50');
  }
  const bolasVal = totalBolas ?? camp.totalBolas ?? 75;
  if (!Number.isInteger(bolasVal) || bolasVal < 30 || bolasVal > 75) {
    throw new Error('A quantidade de bolas deve ficar entre 30 e 75');
  }
  const premiosLimpos = premios.map((p) => p.trim()).filter(Boolean);
  if (premiosLimpos.length === 0) {
    throw new Error('Informe pelo menos um prêmio');
  }

  let marcaUrl = camp.imgMarcaDaguaDataUrl ?? null;
  let marcaNome = camp.imgMarcaDaguaName ?? null;
  if (imgMarcaDagua === 'remover') {
    marcaUrl = null;
    marcaNome = null;
  } else if (imgMarcaDagua) {
    marcaUrl = imgMarcaDagua.dataUrl;
    marcaNome = imgMarcaDagua.name;
  }

  const db = await openDb();
  const tx = db.transaction('campanhas', 'readwrite');
  tx.objectStore('campanhas').put({
    ...camp,
    qtdCartelas,
    totalBolas: bolasVal,
    premiosImpressao: premiosLimpos,
    imgEsqDataUrl: imgEsq ? imgEsq.dataUrl : camp.imgEsqDataUrl,
    imgEsqName: imgEsq ? imgEsq.name : camp.imgEsqName,
    imgDirDataUrl: imgDir ? imgDir.dataUrl : camp.imgDirDataUrl,
    imgDirName: imgDir ? imgDir.name : camp.imgDirName,
    imgMarcaDaguaDataUrl: marcaUrl,
    imgMarcaDaguaName: marcaNome,
    marcaDaguaOpacidade:
      marcaDaguaOpacidade !== undefined
        ? marcaDaguaOpacidade
        : camp.marcaDaguaOpacidade ?? 0.12,
  });
  await txDone(tx);
}

export async function salvarConfiguracaoManual(
  cid: number,
  premios: string[],
  totalBolas: number
): Promise<void> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  if (camp.encerrada) throw new Error('Campanha encerrada');
  const bingos = await listarBingos(cid);
  if (bingos.length > 0) {
    throw new Error('Configuração travada: o sorteio já foi iniciado');
  }
  if (!Number.isInteger(totalBolas) || totalBolas < 30 || totalBolas > 75) {
    throw new Error('A quantidade de bolas deve ficar entre 30 e 75');
  }
  const premiosLimpos = premios.map((p) => p.trim()).filter(Boolean);
  if (premiosLimpos.length === 0) {
    throw new Error('Informe pelo menos um prêmio');
  }
  const db = await openDb();
  const tx = db.transaction('campanhas', 'readwrite');
  tx.objectStore('campanhas').put({
    ...camp,
    totalBolas,
    premiosImpressao: premiosLimpos,
  });
  await txDone(tx);
}

// ---------- Lotes e Folhas ----------

export async function listarLotes(cid: number): Promise<LoteImpressao[]> {
  const db = await openDb();
  const tx = db.transaction('lotes', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('lotes').index('campanhaId').getAll(cid)
  )) as LoteImpressao[];
  return rows.sort((a, b) => a.numero - b.numero);
}

export async function listarFolhasCampanha(cid: number): Promise<Folha[]> {
  const db = await openDb();
  const tx = db.transaction('folhas', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('folhas').index('campanhaId').getAll(cid)
  )) as Folha[];
  return rows.sort((a, b) => a.numero.localeCompare(b.numero));
}

export async function listarFolhasDoLote(cid: number, loteNumero: number): Promise<Folha[]> {
  const db = await openDb();
  const tx = db.transaction('folhas', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('folhas').index('campanhaLote').getAll([cid, loteNumero])
  )) as Folha[];
  return rows.sort((a, b) => a.numero.localeCompare(b.numero));
}

export async function gerarLotes(
  cid: number,
  quantidade: number
): Promise<{ gerados: number; primeiro: number; ultimo: number; esgotado: boolean }> {
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > MAX_LOTES_POR_VEZ) {
    throw new Error(`Informe uma quantidade de lotes entre 1 e ${MAX_LOTES_POR_VEZ}`);
  }
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  if (camp.encerrada) throw new Error('Campanha encerrada');
  if (camp.qtdCartelas === null) throw new Error('Configure a campanha antes de gerar lotes');

  const lotesAtuais = await listarLotes(cid);
  const folhasAtuais = await listarFolhasCampanha(cid);
  const usadas = new Set(folhasAtuais.map((f) => f.numerosKey));
  const ultimoLote = lotesAtuais.reduce((max, l) => Math.max(max, l.numero), 0);

  let proximoAtual = camp.proximoNumero;
  const primeiroGerado = ultimoLote + 1;
  let gerados = 0;

  const novosLotes: LoteImpressao[] = [];
  const novasFolhas: Folha[] = [];
  const agora = agoraFormatado();

  for (let i = 0; i < quantidade; i++) {
    if (!intervaloProximoLote(proximoAtual)) break;
    const { numeros, proximo } = numerosDoLote(proximoAtual);
    if (numeros.length === 0) break;

    const numeroLote = ultimoLote + gerados + 1;
    novosLotes.push({
      id: `${cid}_${numeroLote}`,
      campanhaId: cid,
      numero: numeroLote,
      inicio: numeros[0],
      fim: numeros[numeros.length - 1],
      geradoEm: agora,
    });

    for (const n of numeros) {
      let cartela: number[];
      let key: string;
      do {
        cartela = novaCartela(camp.totalBolas ?? 75);
        key = JSON.stringify(cartela);
      } while (usadas.has(key));
      usadas.add(key);

      const numStr = formatarNumeroFolha(n);
      novasFolhas.push({
        id: `${cid}_${numStr}`,
        campanhaId: cid,
        numero: numStr,
        loteNumero: numeroLote,
        qtdCartelas: camp.qtdCartelas,
        numeros: cartela,
        numerosKey: key,
      });
    }

    proximoAtual = proximo;
    gerados += 1;
  }

  if (gerados === 0) {
    return { gerados: 0, primeiro: 0, ultimo: 0, esgotado: true };
  }

  const db = await openDb();
  const tx = db.transaction(['campanhas', 'lotes', 'folhas'], 'readwrite');
  const lotesStore = tx.objectStore('lotes');
  const folhasStore = tx.objectStore('folhas');
  for (const l of novosLotes) lotesStore.put(l);
  for (const f of novasFolhas) folhasStore.put(f);
  tx.objectStore('campanhas').put({ ...camp, proximoNumero: proximoAtual });
  await txDone(tx);

  return {
    gerados,
    primeiro: primeiroGerado,
    ultimo: primeiroGerado + gerados - 1,
    esgotado: gerados < quantidade,
  };
}

export async function apagarLote(cid: number, numeroLote: number): Promise<void> {
  const bingos = await listarBingos(cid);
  if (bingos.length > 0) {
    throw new Error('Já existe sorteio nesta campanha: não é possível apagar lotes.');
  }
  const folhasDoLote = await listarFolhasDoLote(cid, numeroLote);
  const numerosSet = new Set(folhasDoLote.map((f) => f.numero));
  const cadastros = await listarCadastrosCampanha(cid);

  const db = await openDb();
  const tx = db.transaction(['lotes', 'folhas', 'cadastros'], 'readwrite');
  tx.objectStore('lotes').delete(`${cid}_${numeroLote}`);
  for (const f of folhasDoLote) {
    tx.objectStore('folhas').delete(f.id);
  }
  const macosAfetados = new Set<number>();
  for (const c of cadastros) {
    if (numerosSet.has(c.numero)) {
      tx.objectStore('cadastros').delete(c.id);
      if (c.macoId !== null) macosAfetados.add(c.macoId);
    }
  }
  await txDone(tx);

  for (const mid of macosAfetados) {
    await reordenarMaco(cid, mid);
  }
}

// ---------- Maços & Cadastros ----------

export async function listarMacos(cid: number): Promise<Maco[]> {
  const db = await openDb();
  const tx = db.transaction('macos', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('macos').index('campanhaId').getAll(cid)
  )) as Maco[];
  return rows;
}

export async function listarCadastrosCampanha(cid: number): Promise<CadastroCampanha[]> {
  const db = await openDb();
  const tx = db.transaction('cadastros', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('cadastros').index('campanhaId').getAll(cid)
  )) as CadastroCampanha[];
  return rows;
}

export async function reordenarMaco(cid: number, macoId: number): Promise<void> {
  const todos = await listarCadastrosCampanha(cid);
  const doMaco = todos
    .filter((c) => c.macoId === macoId)
    .sort((a, b) => (a.ordem ?? 999999999) - (b.ordem ?? 999999999));

  const db = await openDb();
  const tx = db.transaction('cadastros', 'readwrite');
  const store = tx.objectStore('cadastros');
  doMaco.forEach((item, idx) => {
    store.put({ ...item, ordem: idx + 1 });
  });
  await txDone(tx);
}

export async function abrirMaco(cid: number, nome: string): Promise<Maco> {
  const nomeLimpo = nome.trim();
  if (!nomeLimpo) throw new Error('Informe o número ou nome do maço');
  if (nomeLimpo.includes('|')) throw new Error("O nome do maço não pode conter '|'");

  const macos = await listarMacos(cid);
  if (macos.some((m) => m.fechadoEm === null)) {
    throw new Error('Já existe um maço aberto. Feche o maço atual antes de abrir outro.');
  }
  if (macos.some((m) => m.nome === nomeLimpo)) {
    throw new Error(`Já existe um maço '${nomeLimpo}' nesta campanha. Reabra-o ou use outro nome.`);
  }

  const db = await openDb();
  const tx = db.transaction('macos', 'readwrite');
  const novo: Omit<Maco, 'id'> = {
    campanhaId: cid,
    nome: nomeLimpo,
    criadoEm: agoraFormatado(),
    fechadoEm: null,
  };
  const id = (await reqPromise(tx.objectStore('macos').add(novo))) as number;
  await txDone(tx);
  return { ...novo, id };
}

export async function fecharMaco(cid: number, macoId: number): Promise<number> {
  const macos = await listarMacos(cid);
  const maco = macos.find((m) => m.id === macoId);
  if (!maco) throw new Error('Maço não encontrado');
  const cadastros = await listarCadastrosCampanha(cid);
  const qtd = cadastros.filter((c) => c.macoId === macoId).length;

  const db = await openDb();
  const tx = db.transaction('macos', 'readwrite');
  tx.objectStore('macos').put({ ...maco, fechadoEm: agoraFormatado() });
  await txDone(tx);
  return qtd;
}

export async function reabrirMaco(cid: number, macoId: number): Promise<void> {
  const macos = await listarMacos(cid);
  const aberto = macos.find((m) => m.fechadoEm === null);
  if (aberto && aberto.id !== macoId) {
    throw new Error(`Feche o maço '${aberto.nome}' antes de reabrir outro.`);
  }
  const alvo = macos.find((m) => m.id === macoId);
  if (!alvo) throw new Error('Maço não encontrado');

  const db = await openDb();
  const tx = db.transaction('macos', 'readwrite');
  tx.objectStore('macos').put({ ...alvo, fechadoEm: null });
  await txDone(tx);
}

export async function apagarMacoVazio(cid: number, macoId: number): Promise<void> {
  const cadastros = await listarCadastrosCampanha(cid);
  const qtd = cadastros.filter((c) => c.macoId === macoId).length;
  if (qtd > 0) {
    throw new Error('Retire todas as folhas do maço antes de apagá-lo.');
  }
  const db = await openDb();
  const tx = db.transaction('macos', 'readwrite');
  tx.objectStore('macos').delete(macoId);
  await txDone(tx);
}

export type StatusBipagem = 'ok' | 'ja' | 'naoencontrada' | 'invalido';

export interface ResultadoBipagem {
  status: StatusBipagem;
  numero: string | null;
  detalhe: string;
  ordem?: number;
}

export async function biparFolha(
  cid: number,
  codigoBruto: string,
  macoId: number
): Promise<ResultadoBipagem> {
  const numero = normalizarCodigo(codigoBruto);
  if (!numero) {
    return { status: 'invalido', numero: null, detalhe: 'Código QR ou numérico inválido' };
  }

  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');

  const db = await openDb();
  const txRead = db.transaction('folhas', 'readonly');
  const folha = await reqPromise(txRead.objectStore('folhas').get(`${cid}_${numero}`));
  if (!folha) {
    const lotes = await listarLotes(cid);
    return {
      status: 'naoencontrada',
      numero,
      detalhe:
        lotes.length === 0
          ? `Folha ${numero} não existe: gere os lotes na aba Lotes QR antes de cadastrar folhas`
          : `Folha ${numero} não existe nos lotes desta campanha`,
    };
  }

  const cadastros = await listarCadastrosCampanha(cid);
  const existente = cadastros.find((c) => c.numero === numero);
  if (existente) {
    const macos = await listarMacos(cid);
    const macoExistente = macos.find((m) => m.id === existente.macoId);
    const info = macoExistente
      ? `maço '${macoExistente.nome}' (posição ${existente.ordem ?? '-'})`
      : 'sem maço';
    return {
      status: 'ja',
      numero,
      detalhe: `Folha ${numero} já bipada no ${info}`,
    };
  }

  const maxOrdem = cadastros
    .filter((c) => c.macoId === macoId)
    .reduce((max, c) => Math.max(max, c.ordem ?? 0), 0);
  const novaOrdem = maxOrdem + 1;

  const novo: CadastroCampanha = {
    id: `${cid}_${numero}`,
    campanhaId: cid,
    numero,
    macoId,
    ordem: novaOrdem,
    cadastradoEm: agoraFormatado(),
  };

  const txWrite = db.transaction('cadastros', 'readwrite');
  txWrite.objectStore('cadastros').put(novo);
  await txDone(txWrite);

  return {
    status: 'ok',
    numero,
    ordem: novaOrdem,
    detalhe: `Folha ${numero} registrada (posição ${novaOrdem}º da pilha)`,
  };
}

export async function removerFolhaDoMaco(
  cid: number,
  macoId: number,
  codigoBruto: string
): Promise<string> {
  const numero = normalizarCodigo(codigoBruto);
  if (!numero) throw new Error('Código inválido');

  const db = await openDb();
  const txR = db.transaction('cadastros', 'readonly');
  const reg = (await reqPromise(txR.objectStore('cadastros').get(`${cid}_${numero}`))) as
    | CadastroCampanha
    | undefined;
  if (!reg || reg.macoId !== macoId) {
    throw new Error(`Folha ${numero} não está cadastrada neste maço`);
  }

  const txW = db.transaction('cadastros', 'readwrite');
  txW.objectStore('cadastros').delete(`${cid}_${numero}`);
  await txDone(txW);
  await reordenarMaco(cid, macoId);
  return numero;
}

export async function limparCadastrosInexistentes(cid: number): Promise<number> {
  const [folhas, cadastros] = await Promise.all([
    listarFolhasCampanha(cid),
    listarCadastrosCampanha(cid),
  ]);
  const folhasSet = new Set(folhas.map((f) => f.numero));
  const invalidos = cadastros.filter((c) => !folhasSet.has(c.numero));
  if (invalidos.length === 0) return 0;

  const db = await openDb();
  const tx = db.transaction('cadastros', 'readwrite');
  const store = tx.objectStore('cadastros');
  const macosAfetados = new Set<number>();
  for (const c of invalidos) {
    store.delete(c.id);
    if (c.macoId !== null) macosAfetados.add(c.macoId);
  }
  await txDone(tx);

  for (const mid of macosAfetados) {
    await reordenarMaco(cid, mid);
  }
  return invalidos.length;
}

// ---------- Cartelas à Mão ----------

export async function listarCartelasManuais(cid: number): Promise<CartelaManual[]> {
  const db = await openDb();
  const tx = db.transaction('cartelasManuais', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('cartelasManuais').index('campanhaId').getAll(cid)
  )) as CartelaManual[];
  return rows.sort((a, b) => b.codigo.localeCompare(a.codigo));
}

export async function salvarCartelaManual(
  cid: number,
  nomePessoa: string,
  numeros: number[],
  fotoDataUrl?: string | null
): Promise<CartelaManual> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  const maxBolas = camp.totalBolas ?? 75;
  const limpos = Array.from(
    new Set(numeros.filter((n) => Number.isInteger(n) && n >= 1 && n <= maxBolas))
  ).sort((a, b) => a - b);

  if (limpos.length === 0) {
    throw new Error(`Informe pelo menos um número válido entre 1 e ${maxBolas}`);
  }

  const existentes = await listarCartelasManuais(cid);
  const maiorNum = existentes.reduce((max, c) => {
    const m = c.codigo.match(/^M(\d+)$/i);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  const codigo = `M${String(maiorNum + 1).padStart(3, '0')}`;
  const nomeFinal = nomePessoa.trim() || `Cartela ${codigo}`;

  const nova: CartelaManual = {
    id: `${cid}_${codigo}`,
    campanhaId: cid,
    codigo,
    nomePessoa: nomeFinal,
    numeros: limpos,
    fotoDataUrl: fotoDataUrl ?? null,
    cadastradaEm: agoraFormatado(),
  };

  const db = await openDb();
  const tx = db.transaction('cartelasManuais', 'readwrite');
  tx.objectStore('cartelasManuais').put(nova);
  await txDone(tx);
  return nova;
}

export async function atualizarCartelaManual(cartela: CartelaManual): Promise<void> {
  const camp = await obterCampanha(cartela.campanhaId);
  const maxBolas = camp?.totalBolas ?? 75;
  const limpos = Array.from(
    new Set(cartela.numeros.filter((n) => Number.isInteger(n) && n >= 1 && n <= maxBolas))
  ).sort((a, b) => a - b);

  if (limpos.length === 0) {
    throw new Error(`A cartela precisa ter pelo menos um número entre 1 e ${maxBolas}`);
  }

  const db = await openDb();
  const tx = db.transaction('cartelasManuais', 'readwrite');
  tx.objectStore('cartelasManuais').put({
    ...cartela,
    nomePessoa: cartela.nomePessoa.trim() || `Cartela ${cartela.codigo}`,
    numeros: limpos,
  });
  await txDone(tx);
}

export async function removerCartelaManual(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction('cartelasManuais', 'readwrite');
  tx.objectStore('cartelasManuais').delete(id);
  await txDone(tx);
}

// ---------- Exportar / Importar TXT (100% compatível com app_7a8b21ba.py) ----------

export async function exportarBipagemTxt(cid: number): Promise<{ filename: string; content: string }> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  const macos = (await listarMacos(cid)).sort((a, b) => a.id - b.id);
  const cadastros = await listarCadastrosCampanha(cid);

  const linhasOut: string[] = [`# campanha: ${camp.nome}`];
  for (const m of macos) {
    const fechadoFlag = m.fechadoEm ? 1 : 0;
    linhasOut.push(`# maco: ${m.nome} | fechado: ${fechadoFlag}`);
    const folhasM = cadastros
      .filter((c) => c.macoId === m.id)
      .sort((a, b) => (a.ordem ?? 999999999) - (b.ordem ?? 999999999));
    for (const f of folhasM) {
      linhasOut.push(f.numero);
    }
  }

  const semMaco = cadastros
    .filter((c) => c.macoId === null)
    .sort((a, b) => a.numero.localeCompare(b.numero));
  if (semMaco.length > 0) {
    linhasOut.push('# maco: Sem maço | fechado: 1');
    for (const f of semMaco) {
      linhasOut.push(f.numero);
    }
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return {
    filename: `bipagem_${slug(camp.nome)}_${stamp}.txt`,
    content: linhasOut.join('\n') + '\n',
  };
}

export async function importarBipagemTxt(
  cid: number,
  texto: string
): Promise<ResultadoImportacaoTxt> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');

  const linhas = texto.split(/\r?\n/);
  let campanhaDoArquivo: string | null = null;
  for (const linha of linhas) {
    const m = linha.trim().match(/^#\s*campanha:\s*(.+)$/i);
    if (m) {
      campanhaDoArquivo = m[1].trim();
      break;
    }
  }
  if (campanhaDoArquivo !== null && campanhaDoArquivo !== camp.nome) {
    throw new Error(
      `Este arquivo é da campanha '${campanhaDoArquivo}', mas a campanha aberta é '${camp.nome}'. Nada foi importado.`
    );
  }

  const macosExistentes = await listarMacos(cid);
  const cadastrosExistentes = await listarCadastrosCampanha(cid);
  const folhasSet = new Set((await listarFolhasCampanha(cid)).map((f) => f.numero));
  const jaCadastradasSet = new Set(cadastrosExistentes.map((c) => c.numero));

  const resultado: ResultadoImportacaoTxt = {
    novas: 0,
    ja: 0,
    naoEncontradas: [],
    invalidas: [],
    macosImportados: [],
  };

  let macoCorrente: Maco | null = null;
  const macosByName = new Map(macosExistentes.map((m) => [m.nome, m]));
  const novosCadastros: CadastroCampanha[] = [];
  const ordemPorMaco = new Map<number, number>();
  for (const c of cadastrosExistentes) {
    if (c.macoId !== null) {
      ordemPorMaco.set(c.macoId, Math.max(ordemPorMaco.get(c.macoId) ?? 0, c.ordem ?? 0));
    }
  }

  const garantirMaco = async (nomeMaco: string, fechadoFlag: boolean): Promise<Maco> => {
    const existing = macosByName.get(nomeMaco);
    if (existing) {
      if (fechadoFlag && !existing.fechadoEm) {
        const db = await openDb();
        const tx = db.transaction('macos', 'readwrite');
        const updated = { ...existing, fechadoEm: agoraFormatado() };
        tx.objectStore('macos').put(updated);
        await txDone(tx);
        macosByName.set(nomeMaco, updated);
      }
      if (!resultado.macosImportados.includes(existing.nome)) {
        resultado.macosImportados.push(existing.nome);
      }
      return macosByName.get(nomeMaco)!;
    }

    const db = await openDb();
    const tx = db.transaction('macos', 'readwrite');
    const novo: Omit<Maco, 'id'> = {
      campanhaId: cid,
      nome: nomeMaco,
      criadoEm: agoraFormatado(),
      fechadoEm: fechadoFlag ? agoraFormatado() : null,
    };
    const id = (await reqPromise(tx.objectStore('macos').add(novo))) as number;
    await txDone(tx);
    const created: Maco = { ...novo, id };
    macosByName.set(nomeMaco, created);
    resultado.macosImportados.push(nomeMaco);
    return created;
  };

  for (let i = 0; i < linhas.length; i++) {
    const limpa = linhas[i].trim();
    if (!limpa) continue;
    if (limpa.startsWith('#')) {
      const mMaco = limpa.match(/^#\s*maco:\s*([^|]+?)(?:\s*\|\s*fechado:\s*([01]))?\s*$/i);
      if (mMaco) {
        macoCorrente = await garantirMaco(mMaco[1].trim(), mMaco[2] !== '0');
      }
      continue;
    }

    if (!macoCorrente) {
      macoCorrente = await garantirMaco('Importado sem maço', true);
    }

    const numero = normalizarCodigo(limpa);
    if (!numero) {
      resultado.invalidas.push({ linha: i + 1, texto: limpa.slice(0, 40) });
      continue;
    }
    if (!folhasSet.has(numero)) {
      resultado.naoEncontradas.push(numero);
      continue;
    }
    if (jaCadastradasSet.has(numero)) {
      resultado.ja += 1;
      continue;
    }

    jaCadastradasSet.add(numero);
    const proxOrdem = (ordemPorMaco.get(macoCorrente.id) ?? 0) + 1;
    ordemPorMaco.set(macoCorrente.id, proxOrdem);
    novosCadastros.push({
      id: `${cid}_${numero}`,
      campanhaId: cid,
      numero,
      macoId: macoCorrente.id,
      ordem: proxOrdem,
      cadastradoEm: agoraFormatado(),
    });
    resultado.novas += 1;
  }

  if (novosCadastros.length > 0) {
    const db = await openDb();
    const tx = db.transaction('cadastros', 'readwrite');
    const store = tx.objectStore('cadastros');
    for (const c of novosCadastros) store.put(c);
    await txDone(tx);
  }

  return resultado;
}

// ---------- Bingos / Sorteios ----------

export async function listarBingos(cid: number): Promise<BingoSorteio[]> {
  const db = await openDb();
  const tx = db.transaction('bingos', 'readonly');
  const rows = (await reqPromise(
    tx.objectStore('bingos').index('campanhaId').getAll(cid)
  )) as BingoSorteio[];
  return rows.sort((a, b) => b.id - a.id);
}

export async function iniciarBingo(cid: number): Promise<BingoSorteio> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  if (camp.encerrada) throw new Error('Campanha encerrada');
  const existentes = await listarBingos(cid);
  if (existentes.length > 0) {
    throw new Error('Esta campanha já teve um sorteio. Cada campanha tem um único bingo.');
  }
  if (camp.premiosImpressao.length === 0) {
    throw new Error('Cadastre os prêmios na Configuração antes de iniciar o sorteio');
  }

  const isManual = camp.tipo === 'manual';

  if (isManual) {
    const cartelasManuais = await listarCartelasManuais(cid);
    if (cartelasManuais.length === 0) {
      throw new Error('Cadastre pelo menos uma cartela à mão antes de iniciar o sorteio');
    }
    const agora = agoraFormatado();
    const db = await openDb();
    const tx = db.transaction(['bingos'], 'readwrite');
    const novoBingo: Omit<BingoSorteio, 'id'> = {
      campanhaId: cid,
      criadoEm: agora,
      encerradoEm: null,
      sorteioAtual: 0,
      ultimaBola: null,
      totalBolas: camp.totalBolas ?? 75,
      premios: [...camp.premiosImpressao],
      cadastros: cartelasManuais.map((c) => c.codigo),
      bolas: [],
      resultados: [],
    };
    const id = (await reqPromise(tx.objectStore('bingos').add(novoBingo))) as number;
    await txDone(tx);
    return { ...novoBingo, id };
  }

  // Fecha maços abertos e considera apenas folhas válidas existentes nos lotes
  const [macos, cadastros, folhas] = await Promise.all([
    listarMacos(cid),
    listarCadastrosCampanha(cid),
    listarFolhasCampanha(cid),
  ]);
  const folhasSet = new Set(folhas.map((f) => f.numero));
  const cadastrosValidos = cadastros.filter((c) => folhasSet.has(c.numero));
  const agora = agoraFormatado();

  const db = await openDb();
  const tx = db.transaction(['macos', 'bingos'], 'readwrite');
  const macosStore = tx.objectStore('macos');
  for (const m of macos) {
    if (m.fechadoEm === null) {
      macosStore.put({ ...m, fechadoEm: agora });
    }
  }
  const novoBingo: Omit<BingoSorteio, 'id'> = {
    campanhaId: cid,
    criadoEm: agora,
    encerradoEm: null,
    sorteioAtual: 0,
    ultimaBola: null,
    totalBolas: camp.totalBolas ?? 75,
    premios: [...camp.premiosImpressao],
    cadastros: cadastrosValidos.map((c) => c.numero),
    bolas: [],
    resultados: [],
  };
  const id = (await reqPromise(tx.objectStore('bingos').add(novoBingo))) as number;
  await txDone(tx);
  return { ...novoBingo, id };
}

export async function cancelarBingo(cid: number, bingoId: number): Promise<void> {
  const bingos = await listarBingos(cid);
  const b = bingos.find((x) => x.id === bingoId);
  if (!b) throw new Error('Sorteio não encontrado');
  if (b.sorteioAtual !== 0 || b.bolas.length > 0) {
    throw new Error('Apague as bolas sorteadas antes de cancelar o sorteio');
  }
  const db = await openDb();
  const tx = db.transaction('bingos', 'readwrite');
  tx.objectStore('bingos').delete(bingoId);
  await txDone(tx);
}

export async function registrarBola(cid: number, bingoId: number, numero: number): Promise<void> {
  const camp = await obterCampanha(cid);
  const bingos = await listarBingos(cid);
  const b = bingos.find((x) => x.id === bingoId);
  if (!b || b.encerradoEm !== null) throw new Error('Nenhum sorteio em andamento');
  const maxBolas = b.totalBolas ?? camp?.totalBolas ?? 75;
  if (!Number.isInteger(numero) || numero < 1 || numero > maxBolas) {
    throw new Error(`Digite um número de 1 a ${maxBolas}`);
  }
  if (b.sorteioAtual >= b.premios.length) throw new Error('Todos os prêmios já foram sorteados');
  if (b.bolas.includes(numero)) return;

  const db = await openDb();
  const tx = db.transaction('bingos', 'readwrite');
  tx.objectStore('bingos').put({
    ...b,
    bolas: [...b.bolas, numero],
    ultimaBola: numero,
  });
  await txDone(tx);
}

export async function removerBola(cid: number, bingoId: number, numero: number): Promise<void> {
  const bingos = await listarBingos(cid);
  const b = bingos.find((x) => x.id === bingoId);
  if (!b || b.encerradoEm !== null) return;
  const novas = b.bolas.filter((n) => n !== numero);
  const db = await openDb();
  const tx = db.transaction('bingos', 'readwrite');
  tx.objectStore('bingos').put({
    ...b,
    bolas: novas,
    ultimaBola: novas.length > 0 ? novas[novas.length - 1] : null,
  });
  await txDone(tx);
}

export async function avancarProximoPremio(cid: number, bingoId: number): Promise<void> {
  const [camp, bingos] = await Promise.all([obterCampanha(cid), listarBingos(cid)]);
  const b = bingos.find((x) => x.id === bingoId);
  if (!b || b.encerradoEm !== null) throw new Error('Nenhum sorteio em andamento');

  const novosResultados = [...b.resultados];
  let proximoIndice = b.sorteioAtual;

  if (b.sorteioAtual < b.premios.length) {
    let vencedoras: string[] = [];
    if (camp?.tipo === 'manual') {
      const cartelasManuais = await listarCartelasManuais(cid);
      const codigosSet = new Set(b.cadastros);
      const alvo = cartelasManuais.filter((c) => codigosSet.has(c.codigo));
      vencedoras = calcularSituacaoCartelasManuais(alvo, b.bolas).vencedoras;
    } else {
      const [folhas, cadastros, macos] = await Promise.all([
        listarFolhasCampanha(cid),
        listarCadastrosCampanha(cid),
        listarMacos(cid),
      ]);
      const folhasMap = new Map(folhas.map((f) => [f.numero, f]));
      const cadastrosMap = new Map(cadastros.map((c) => [c.numero, c]));
      const macosMap = new Map(macos.map((m) => [m.id, m]));
      vencedoras = calcularSituacaoSorteio(
        b.cadastros,
        folhasMap,
        cadastrosMap,
        macosMap,
        b.bolas
      ).vencedoras;
    }

    const filtrado = novosResultados.filter((r) => r.ordem !== b.sorteioAtual);
    filtrado.push({
      ordem: b.sorteioAtual,
      nome: b.premios[b.sorteioAtual],
      bolas: [...b.bolas],
      vencedoras,
    });
    novosResultados.splice(0, novosResultados.length, ...filtrado.sort((a, b2) => a.ordem - b2.ordem));
    proximoIndice = b.sorteioAtual + 1;
  }

  const db = await openDb();
  const tx = db.transaction('bingos', 'readwrite');
  tx.objectStore('bingos').put({
    ...b,
    sorteioAtual: proximoIndice,
    bolas: [],
    ultimaBola: null,
    resultados: novosResultados,
  });
  await txDone(tx);
}

export async function reabrirRodadaAnterior(cid: number, bingoId: number): Promise<string> {
  const bingos = await listarBingos(cid);
  const b = bingos.find((x) => x.id === bingoId);
  if (!b || b.encerradoEm !== null) throw new Error('Nenhum sorteio em andamento');
  const ordemAnterior = b.sorteioAtual - 1;
  if (ordemAnterior < 0) throw new Error('Não há rodada anterior para reabrir');
  const res = b.resultados.find((r) => r.ordem === ordemAnterior);
  if (!res) throw new Error('Resultado da rodada anterior não encontrado');

  const novasBolas = [...res.bolas];
  const db = await openDb();
  const tx = db.transaction('bingos', 'readwrite');
  tx.objectStore('bingos').put({
    ...b,
    sorteioAtual: ordemAnterior,
    bolas: novasBolas,
    ultimaBola: novasBolas.length > 0 ? novasBolas[novasBolas.length - 1] : null,
    resultados: b.resultados.filter((r) => r.ordem !== ordemAnterior),
  });
  await txDone(tx);
  return res.nome;
}

export async function encerrarCampanhaComSorteio(cid: number, bingoId: number): Promise<void> {
  const camp = await obterCampanha(cid);
  const bingos = await listarBingos(cid);
  const b = bingos.find((x) => x.id === bingoId);
  if (!camp || !b) throw new Error('Campanha ou sorteio não encontrado');
  if (b.sorteioAtual < b.premios.length) {
    throw new Error('Só é possível encerrar a campanha depois do último prêmio');
  }

  const db = await openDb();
  const tx = db.transaction(['campanhas', 'bingos'], 'readwrite');
  tx.objectStore('bingos').put({
    ...b,
    encerradoEm: agoraFormatado(),
    bolas: [],
    ultimaBola: null,
  });
  tx.objectStore('campanhas').put({ ...camp, encerrada: true });
  await txDone(tx);
}

// ---------- Backup ZIP (.json) ----------

interface BackupPayload {
  version: number;
  campanha: Campanha;
  lotes: LoteImpressao[];
  folhas: Folha[];
  macos: Maco[];
  cadastros: CadastroCampanha[];
  cartelasManuais?: CartelaManual[];
  bingos: BingoSorteio[];
}

export async function exportarBackupZip(cid: number): Promise<{ filename: string; blob: Blob }> {
  const camp = await obterCampanha(cid);
  if (!camp) throw new Error('Campanha não encontrada');
  const [lotes, folhas, macos, cadastros, cartelasManuais, bingos] = await Promise.all([
    listarLotes(cid),
    listarFolhasCampanha(cid),
    listarMacos(cid),
    listarCadastrosCampanha(cid),
    listarCartelasManuais(cid),
    listarBingos(cid),
  ]);

  const payload: BackupPayload = {
    version: 2,
    campanha: camp,
    lotes,
    folhas,
    macos,
    cadastros,
    cartelasManuais,
    bingos,
  };

  const zip = new JSZip();
  zip.file('campanha.json', JSON.stringify(payload));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return {
    filename: `backup_${slug(camp.nome)}_${stamp}.zip`,
    blob,
  };
}

export async function importarBackupZip(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(file);
  const jsonFile = zip.file('campanha.json');
  if (!jsonFile) {
    throw new Error(
      'Arquivo inválido: selecione um backup .zip exportado por este aplicativo (para importar bipagens do PC Python, abra a campanha e use Importar lista .txt).'
    );
  }
  const text = await jsonFile.async('string');
  const data = JSON.parse(text) as BackupPayload;
  if (!data.campanha || !data.campanha.nome) {
    throw new Error('Conteúdo de backup inválido.');
  }

  const todas = await listarCampanhas();
  const local = todas.find((c) => c.nome === data.campanha.nome) ?? null;

  // Verifica conflitos antes de gravar
  if (local) {
    const lotesLocal = new Map((await listarLotes(local.id)).map((l) => [l.numero, `${l.inicio}_${l.fim}`]));
    const folhasLocal = new Map((await listarFolhasCampanha(local.id)).map((f) => [f.numero, f.numerosKey]));
    const cartelasLocal = new Map((await listarFolhasCampanha(local.id)).map((f) => [f.numerosKey, f.numero]));

    const conflitos: string[] = [];
    for (const l of data.lotes ?? []) {
      const chave = `${l.inicio}_${l.fim}`;
      if (lotesLocal.has(l.numero) && lotesLocal.get(l.numero) !== chave) {
        conflitos.push(`lote ${l.numero} difere`);
      }
    }
    for (const f of data.folhas ?? []) {
      if (folhasLocal.has(f.numero) && folhasLocal.get(f.numero) !== f.numerosKey) {
        conflitos.push(`folha ${f.numero} tem cartela diferente`);
      } else if (!folhasLocal.has(f.numero) && cartelasLocal.has(f.numerosKey)) {
        conflitos.push(`cartela da folha ${f.numero} repetida`);
      }
    }
    if (conflitos.length > 0) {
      throw new Error(`Importação recusada (${conflitos.slice(0, 5).join('; ')}). Nada foi gravado.`);
    }
  }

  const db = await openDb();
  let cid: number;
  let acao: string;

  if (!local) {
    const tx = db.transaction('campanhas', 'readwrite');
    const nova: Omit<Campanha, 'id'> = {
      ...data.campanha,
      imgEsqDataUrl: data.campanha.imgEsqDataUrl ?? null,
      imgDirDataUrl: data.campanha.imgDirDataUrl ?? null,
      imgEsqName: data.campanha.imgEsqName ?? null,
      imgDirName: data.campanha.imgDirName ?? null,
      imgMarcaDaguaDataUrl: data.campanha.imgMarcaDaguaDataUrl ?? null,
      imgMarcaDaguaName: data.campanha.imgMarcaDaguaName ?? null,
      marcaDaguaOpacidade: data.campanha.marcaDaguaOpacidade ?? 0.12,
      totalBolas: data.campanha.totalBolas ?? 75,
    };
    delete (nova as Partial<Campanha>).id;
    cid = (await reqPromise(tx.objectStore('campanhas').add(nova))) as number;
    await txDone(tx);
    acao = 'importada';
  } else {
    cid = local.id;
    acao = 'mesclada';
    const tx = db.transaction('campanhas', 'readwrite');
    tx.objectStore('campanhas').put({
      ...local,
      proximoNumero: Math.max(local.proximoNumero, data.campanha.proximoNumero),
      encerrada: local.encerrada || data.campanha.encerrada,
      qtdCartelas: local.qtdCartelas ?? data.campanha.qtdCartelas,
      totalBolas: local.totalBolas ?? data.campanha.totalBolas ?? 75,
      premiosImpressao:
        local.premiosImpressao.length > 0 ? local.premiosImpressao : data.campanha.premiosImpressao,
      imgEsqDataUrl: local.imgEsqDataUrl ?? data.campanha.imgEsqDataUrl,
      imgDirDataUrl: local.imgDirDataUrl ?? data.campanha.imgDirDataUrl,
      imgMarcaDaguaDataUrl: local.imgMarcaDaguaDataUrl ?? data.campanha.imgMarcaDaguaDataUrl ?? null,
      imgMarcaDaguaName: local.imgMarcaDaguaName ?? data.campanha.imgMarcaDaguaName ?? null,
      marcaDaguaOpacidade: local.marcaDaguaOpacidade ?? data.campanha.marcaDaguaOpacidade ?? 0.12,
    });
    await txDone(tx);
  }

  // Mescla lotes e folhas
  const lotesExistentes = new Set((await listarLotes(cid)).map((l) => l.numero));
  const folhasExistentes = new Set((await listarFolhasCampanha(cid)).map((f) => f.numero));
  let folhasNovas = 0;
  let lotesNovos = 0;

  const txLF = db.transaction(['lotes', 'folhas'], 'readwrite');
  for (const l of data.lotes ?? []) {
    if (!lotesExistentes.has(l.numero)) {
      txLF.objectStore('lotes').put({ ...l, id: `${cid}_${l.numero}`, campanhaId: cid });
      lotesNovos += 1;
    }
  }
  for (const f of data.folhas ?? []) {
    if (!folhasExistentes.has(f.numero)) {
      txLF.objectStore('folhas').put({ ...f, id: `${cid}_${f.numero}`, campanhaId: cid });
      folhasNovas += 1;
    }
  }
  await txDone(txLF);

  // Mescla maços
  const macosLocais = await listarMacos(cid);
  const macosByNome = new Map(macosLocais.map((m) => [m.nome, m]));
  const mapaMacos = new Map<number, number>();
  for (const m of data.macos ?? []) {
    const exist = macosByNome.get(m.nome);
    if (exist) {
      mapaMacos.set(m.id, exist.id);
    } else {
      const txM = db.transaction('macos', 'readwrite');
      const novoM: Omit<Maco, 'id'> = {
        campanhaId: cid,
        nome: m.nome,
        criadoEm: m.criadoEm,
        fechadoEm: m.fechadoEm,
      };
      const newId = (await reqPromise(txM.objectStore('macos').add(novoM))) as number;
      await txDone(txM);
      mapaMacos.set(m.id, newId);
    }
  }

  // Mescla cadastros
  const cadLocais = new Set((await listarCadastrosCampanha(cid)).map((c) => c.numero));
  const macosAfetados = new Set<number>();
  const txC = db.transaction('cadastros', 'readwrite');
  for (const c of data.cadastros ?? []) {
    if (!cadLocais.has(c.numero)) {
      const novoMacoId = c.macoId !== null ? mapaMacos.get(c.macoId) ?? null : null;
      txC.objectStore('cadastros').put({
        ...c,
        id: `${cid}_${c.numero}`,
        campanhaId: cid,
        macoId: novoMacoId,
      });
      if (novoMacoId !== null) macosAfetados.add(novoMacoId);
    }
  }
  await txDone(txC);
  for (const mid of macosAfetados) {
    await reordenarMaco(cid, mid);
  }

  // Mescla cartelas manuais
  const manuaisExistentes = new Set((await listarCartelasManuais(cid)).map((c) => c.codigo));
  const txCM = db.transaction('cartelasManuais', 'readwrite');
  for (const cm of data.cartelasManuais ?? []) {
    if (!manuaisExistentes.has(cm.codigo)) {
      txCM.objectStore('cartelasManuais').put({
        ...cm,
        id: `${cid}_${cm.codigo}`,
        campanhaId: cid,
      });
    }
  }
  await txDone(txCM);

  // Mescla bingos
  const bingosLocais = await listarBingos(cid);
  const criadosSet = new Set(bingosLocais.map((b) => b.criadoEm));
  const txB = db.transaction('bingos', 'readwrite');
  for (const b of data.bingos ?? []) {
    if (!criadosSet.has(b.criadoEm)) {
      const novoB: Omit<BingoSorteio, 'id'> = {
        campanhaId: cid,
        criadoEm: b.criadoEm,
        encerradoEm: b.encerradoEm,
        sorteioAtual: b.sorteioAtual,
        ultimaBola: b.ultimaBola,
        premios: b.premios,
        cadastros: b.cadastros,
        bolas: b.bolas,
        resultados: b.resultados,
      };
      txB.objectStore('bingos').add(novoB);
    }
  }
  await txDone(txB);

  return `Campanha '${data.campanha.nome}' ${acao}: ${folhasNovas} folha(s) nova(s) e ${lotesNovos} lote(s) novo(s).`;
}
