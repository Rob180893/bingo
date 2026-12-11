export type TipoCampanha = 'qr' | 'manual';

export interface Campanha {
  id: number;
  nome: string;
  tipo?: TipoCampanha;
  criadoEm: string;
  proximoNumero: number;
  qtdCartelas: number | null;
  premiosImpressao: string[];
  imgEsqDataUrl: string | null;
  imgDirDataUrl: string | null;
  imgEsqName: string | null;
  imgDirName: string | null;
  imgMarcaDaguaDataUrl?: string | null;
  imgMarcaDaguaName?: string | null;
  marcaDaguaOpacidade?: number;
  totalBolas?: number;
  encerrada: boolean;
  modoScannerLivre: boolean;
}

export interface LoteImpressao {
  id: string;
  campanhaId: number;
  numero: number;
  inicio: number;
  fim: number;
  geradoEm: string;
}

export interface Folha {
  id: string;
  campanhaId: number;
  numero: string; // "000112"
  loteNumero: number;
  qtdCartelas: number;
  numeros: number[]; // 20 sorted numbers (4 per BINGO column)
  numerosKey: string;
}

export interface Maco {
  id: number;
  campanhaId: number;
  nome: string;
  criadoEm: string;
  fechadoEm: string | null;
}

export interface CadastroCampanha {
  id: string;
  campanhaId: number;
  numero: string;
  macoId: number | null;
  ordem: number | null;
  cadastradoEm: string;
}

export interface CartelaManual {
  id: string; // `${campanhaId}_${codigo}`
  campanhaId: number;
  codigo: string; // Ex: "M001"
  nomePessoa: string;
  numeros: number[];
  fotoDataUrl?: string | null;
  cadastradaEm: string;
}

export interface ResultadoSorteio {
  ordem: number;
  nome: string;
  bolas: number[];
  vencedoras: string[];
}

export interface BingoSorteio {
  id: number;
  campanhaId: number;
  criadoEm: string;
  encerradoEm: string | null;
  sorteioAtual: number;
  ultimaBola: number | null;
  totalBolas?: number;
  premios: string[];
  cadastros: string[];
  bolas: number[];
  resultados: ResultadoSorteio[];
}

export interface VencedoraInfo {
  numero: string;
  nomePessoa?: string | null;
  lote: number | null;
  qtd: number;
  macoNome: string | null;
  macoOrdem: number | null;
  colunas: string[][];
  numeros?: number[];
}

export interface ResumoMaco extends Maco {
  total: number;
}

export interface ResultadoImportacaoTxt {
  novas: number;
  ja: number;
  naoEncontradas: string[];
  invalidas: Array<{ linha: number; texto: string }>;
  macosImportados: string[];
}

export type AbaCampanha = 'hub' | 'registrar' | 'lotes' | 'sorteio' | 'sorteador' | 'config' | 'historico';
