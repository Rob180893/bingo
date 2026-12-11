import type { CadastroCampanha, CartelaManual, Folha, Maco, VencedoraInfo } from '../types/bingo';

export const TAMANHO_LOTE = 100;
export const MAX_LOTES_POR_VEZ = 100; // 100 lotes = 10.000 folhas
export const NUMERO_INICIAL = 112;
export const NUMERO_MAXIMO = 999999;
export const MIN_BOLAS = 30;
export const MAX_BOLAS = 75;
export const FAIXAS: Array<[number, number]> = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
];
export const NUMEROS_POR_CARTELA = 20;

export function calcularFaixas(totalBolas = 75): Array<[number, number]> {
  const n = Math.max(MIN_BOLAS, Math.min(MAX_BOLAS, Math.round(totalBolas || 75)));
  const base = Math.floor(n / 5);
  const resto = n % 5;
  const faixas: Array<[number, number]> = [];
  let atual = 1;
  for (let i = 0; i < 5; i++) {
    const tam = base + (i < resto ? 1 : 0);
    faixas.push([atual, atual + tam - 1]);
    atual += tam;
  }
  return faixas;
}

export function letraDaBola(numero: number, totalBolas = 75): string {
  const letras = ['B', 'I', 'N', 'G', 'O'];
  const faixas = calcularFaixas(totalBolas);
  for (let i = 0; i < faixas.length; i++) {
    const [ini, fim] = faixas[i];
    if (numero >= ini && numero <= fim) return letras[i];
  }
  return '';
}

export function agoraFormatado(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatarNumeroFolha(n: number): string {
  return String(n).padStart(6, '0');
}

export function numeroValido(n: number): boolean {
  const s = formatarNumeroFolha(n);
  const nz = [...s].filter((d) => d !== '0');
  return nz.length >= 3 && new Set(nz).size >= 2;
}

export function numerosDoLote(inicio: number): { numeros: number[]; proximo: number } {
  const numeros: number[] = [];
  let n = inicio;
  while (numeros.length < TAMANHO_LOTE && n <= NUMERO_MAXIMO) {
    if (numeroValido(n)) {
      numeros.push(n);
    }
    n += 1;
  }
  return { numeros, proximo: n };
}

export function intervaloProximoLote(proximo: number): [number, number] | null {
  const { numeros } = numerosDoLote(proximo);
  if (numeros.length === 0) return null;
  return [numeros[0], numeros[numeros.length - 1]];
}

function sampleRange(min: number, max: number, count: number): number[] {
  const pool: number[] = [];
  for (let i = min; i <= max; i++) {
    pool.push(i);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count).sort((a, b) => a - b);
}

export function novaCartela(totalBolas = 75): number[] {
  const numeros: number[] = [];
  for (const [inicio, fim] of calcularFaixas(totalBolas)) {
    numeros.push(...sampleRange(inicio, fim, 4));
  }
  return numeros;
}

/**
 * Normaliza códigos vindos de QR Code, código de barras ou digitação manual.
 * Aceita formatos: "000112", "112", "000112 #01", "000112-1",
 * JSON '{"f":"000112"}' ou URLs/prefixos como "BINGO:000112".
 */
export function normalizarCodigo(texto: string): string | null {
  const raw = String(texto ?? '').trim();
  if (!raw) return null;

  // Tenta extrair se for JSON (ex: {"folha":"000112"})
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const val = parsed.folha ?? parsed.numero ?? parsed.f ?? parsed.n ?? parsed.code;
      if (val !== undefined && val !== null) {
        return normalizarCodigo(String(val));
      }
    } catch {
      // ignora JSON inválido
    }
  }

  // Extrai código após prefixo tipo BINGO:000112 ou parâmetro ?folha=000112
  const matchParam = raw.match(/(?:folha=|numero=|BINGO:)(\d{1,6})/i);
  if (matchParam) {
    return matchParam[1].padStart(6, '0');
  }

  const base = raw.split(/[-# ]/)[0].trim();
  if (/^[0-9]{1,6}$/.test(base)) {
    return base.padStart(6, '0');
  }
  return null;
}

export function formatarColunasCartela(cartela: number[]): string[][] {
  const cols: string[][] = [];
  for (let j = 0; j < 5; j++) {
    cols.push(cartela.slice(j * 4, (j + 1) * 4).map((n) => String(n).padStart(2, '0')));
  }
  return cols;
}

export function slug(texto: string): string {
  const norm = texto
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return norm || 'campanha';
}

export function calcularSituacaoSorteio(
  cadastrosNumeros: string[],
  folhasMap: Map<string, Folha>,
  cadastrosMap: Map<string, CadastroCampanha>,
  macosMap: Map<number, Maco>,
  sorteadas: number[]
): {
  vencedoras: string[];
  vencedorasInfo: VencedoraInfo[];
  faltam: Record<number, number>;
  totalAtivas: number;
} {
  const conjunto = new Set(sorteadas);
  const faltam: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const vencedoras: string[] = [];
  const vencedorasInfo: VencedoraInfo[] = [];

  const ordenados = [...cadastrosNumeros].sort();
  let totalAtivas = 0;

  for (const numero of ordenados) {
    const folha = folhasMap.get(numero);
    if (!folha) continue;
    totalAtivas += 1;

    let acertos = 0;
    for (const num of folha.numeros) {
      if (conjunto.has(num)) acertos += 1;
    }
    const falta = NUMEROS_POR_CARTELA - acertos;
    if (falta === 0) {
      const cc = cadastrosMap.get(numero);
      const maco = cc?.macoId ? macosMap.get(cc.macoId) : undefined;
      vencedoras.push(numero);
      vencedorasInfo.push({
        numero,
        lote: folha.loteNumero,
        qtd: folha.qtdCartelas,
        macoNome: maco?.nome ?? null,
        macoOrdem: cc?.ordem ?? null,
        colunas: formatarColunasCartela(folha.numeros),
      });
    } else if (falta >= 1 && falta <= 5) {
      faltam[falta] += 1;
    }
  }

  return { vencedoras, vencedorasInfo, faltam, totalAtivas };
}

export function calcularSituacaoCartelasManuais(
  cartelas: CartelaManual[],
  sorteadas: number[]
): {
  vencedoras: string[];
  vencedorasInfo: VencedoraInfo[];
  faltam: Record<number, number>;
  totalAtivas: number;
} {
  const conjunto = new Set(sorteadas);
  const faltam: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const vencedoras: string[] = [];
  const vencedorasInfo: VencedoraInfo[] = [];

  const ordenadas = [...cartelas].sort((a, b) => a.codigo.localeCompare(b.codigo));
  let totalAtivas = 0;

  for (const c of ordenadas) {
    if (c.numeros.length === 0) continue;
    totalAtivas += 1;
    let acertos = 0;
    for (const num of c.numeros) {
      if (conjunto.has(num)) acertos += 1;
    }
    const falta = c.numeros.length - acertos;
    if (falta === 0) {
      vencedoras.push(c.codigo);
      vencedorasInfo.push({
        numero: c.codigo,
        nomePessoa: c.nomePessoa,
        lote: null,
        qtd: 1,
        macoNome: null,
        macoOrdem: null,
        colunas: [],
        numeros: c.numeros,
      });
    } else if (falta >= 1 && falta <= 5) {
      faltam[falta] += 1;
    }
  }

  return { vencedoras, vencedorasInfo, faltam, totalAtivas };
}
