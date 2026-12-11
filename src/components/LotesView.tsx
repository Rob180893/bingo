import { useState } from 'react';
import { FileDown, Layers, QrCode, Trash2 } from 'lucide-react';
import type { Campanha, Folha, LoteImpressao } from '../types/bingo';
import {
  MAX_LOTES_POR_VEZ,
  formatarNumeroFolha,
  intervaloProximoLote,
} from '../lib/bingoLogic';

interface LotesViewProps {
  camp: Campanha;
  lotes: LoteImpressao[];
  folhas: Folha[];
  cadastradasPorLote: Map<number, number>;
  podeApagar: boolean;
  onGerarLotes: (quantidade: number) => Promise<void>;
  onSolicitarApagarLote: (lote: LoteImpressao, cadastradas: number) => void;
  onBaixarPdf: (loteNumero: number | 'todos') => Promise<void>;
  onPreviewFolha: (folha: Folha) => void;
  onIrParaConfig: () => void;
}

export function LotesView({
  camp,
  lotes,
  folhas,
  cadastradasPorLote,
  podeApagar,
  onGerarLotes,
  onSolicitarApagarLote,
  onBaixarPdf,
  onPreviewFolha,
  onIrParaConfig,
}: LotesViewProps) {
  const [quantidade, setQuantidade] = useState('1');
  const [gerando, setGerando] = useState(false);

  const ultimo = lotes.length > 0 ? lotes[lotes.length - 1].numero : 0;
  const intervalo = intervaloProximoLote(camp.proximoNumero);
  const configOk = camp.qtdCartelas !== null;
  const lotesDesc = [...lotes].sort((a, b) => b.numero - a.numero);

  const handleGerar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (gerando) return;
    setGerando(true);
    try {
      await onGerarLotes(Number(quantidade));
    } finally {
      setGerando(false);
    }
  };

  const abrirPrimeiraFolhaDoLote = (loteNumero: number) => {
    const primeira = folhas.find((f) => f.loteNumero === loteNumero);
    if (primeira) onPreviewFolha(primeira);
  };

  return (
    <div className="space-y-6">
      {/* Gerar novos lotes */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
        <h2 className="text-lg font-bold text-slate-900">Gerar lotes de cartelas (QR Code)</h2>

        {camp.encerrada ? (
          <p className="mt-2 text-sm text-slate-500">
            Campanha encerrada: não é possível gerar novos lotes.
          </p>
        ) : !configOk ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-slate-600">
              Configure a quantidade de cartelas por folha e os prêmios antes de gerar lotes.
            </p>
            <button
              type="button"
              onClick={onIrParaConfig}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-semibold text-white transition-colors"
            >
              Ir para Configuração
            </button>
          </div>
        ) : !intervalo ? (
          <p className="mt-2 text-sm font-semibold text-amber-700">
            A numeração de folhas desta campanha está esgotada.
          </p>
        ) : (
          <form onSubmit={handleGerar} className="mt-3 space-y-4">
            <p className="text-sm text-slate-600">
              Próximo lote:{' '}
              <strong className="font-mono font-bold text-slate-900 tabular-nums">
                #{ultimo + 1}
              </strong>{' '}
              · folhas{' '}
              <span className="font-mono tabular-nums">
                {formatarNumeroFolha(intervalo[0])} a {formatarNumeroFolha(intervalo[1])}
              </span>
            </p>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div>
                <label htmlFor="qtd-lotes" className="block text-xs font-semibold text-slate-600 mb-1">
                  Quantos lotes gerar (100 folhas/lote)
                </label>
                <input
                  id="qtd-lotes"
                  type="number"
                  min={1}
                  max={MAX_LOTES_POR_VEZ}
                  value={quantidade}
                  onChange={(e) => setQuantidade(e.target.value)}
                  required
                  className="w-full sm:w-36 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>

              <button
                type="submit"
                disabled={gerando}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Layers className="h-4 w-4" />
                <span>{gerando ? 'Gerando lotes...' : 'Gerar lotes'}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Os PDFs gerados usam QR Code no canhoto para leitura instantânea pela câmera do celular.
            </p>
          </form>
        )}
      </section>

      {/* Lista de lotes gerados */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Lotes gerados ({lotes.length})
            </h2>
            <p className="text-xs text-slate-500 tabular-nums mt-0.5">
              {folhas.length} folhas disponíveis nesta campanha
            </p>
          </div>
          {lotes.length > 0 && (
            <button
              type="button"
              onClick={() => onBaixarPdf('todos')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 transition-colors whitespace-nowrap"
            >
              <FileDown className="h-4 w-4 text-blue-700" />
              <span>Gerar PDF completo ({folhas.length} folhas)</span>
            </button>
          )}
        </div>

        {lotesDesc.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum lote gerado ainda.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {lotesDesc.map((l) => {
              const cadastradas = cadastradasPorLote.get(l.numero) ?? 0;
              return (
                <div
                  key={l.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                      Lote #{String(l.numero).padStart(2, '0')} · {formatarNumeroFolha(l.inicio)} a{' '}
                      {formatarNumeroFolha(l.fim)}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">
                      <span>{l.geradoEm}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cadastradas}/100 bipadas</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => abrirPrimeiraFolhaDoLote(l.numero)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors"
                    >
                      <QrCode className="h-4 w-4 text-slate-600" />
                      <span>Ver QR teste</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onBaixarPdf(l.numero)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <FileDown className="h-4 w-4" />
                      <span>Gerar PDF</span>
                    </button>

                    {podeApagar && (
                      <button
                        type="button"
                        onClick={() => onSolicitarApagarLote(l, cadastradas)}
                        aria-label={`Apagar lote ${l.numero}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3 py-2 text-xs font-semibold transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
