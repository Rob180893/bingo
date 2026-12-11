import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Folha } from '../types/bingo';
import { formatarColunasCartela } from '../lib/bingoLogic';
import { gerarQrDataUrl } from '../lib/pdfGenerator';

interface QrPreviewModalProps {
  folha: Folha | null;
  marcaDaguaUrl?: string | null;
  marcaDaguaOpacidade?: number;
  onClose: () => void;
}

export function QrPreviewModal({
  folha,
  marcaDaguaUrl,
  marcaDaguaOpacidade = 0.12,
  onClose,
}: QrPreviewModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    if (!folha) return;
    let ativo = true;
    void gerarQrDataUrl(folha.numero, 280).then((url) => {
      if (ativo) setQrUrl(url);
    });
    return () => {
      ativo = false;
    };
  }, [folha]);

  if (!folha) return null;
  const colunas = formatarColunasCartela(folha.numeros);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              Canhoto · Folha <span className="font-mono tabular-nums">{folha.numero}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Lote #{String(folha.loteNumero).padStart(2, '0')} · {folha.qtdCartelas}{' '}
              {folha.qtdCartelas === 1 ? 'cartela' : 'cartelas'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar visualização"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center">
          <div className="p-4 bg-white border border-slate-200 rounded-2xl">
            {qrUrl ? (
              <img
                src={qrUrl}
                alt={`QR Code da folha ${folha.numero}`}
                className="h-44 w-44 object-contain"
              />
            ) : (
              <div className="h-44 w-44 bg-slate-100 rounded-xl" />
            )}
          </div>
          <p className="mt-3 font-mono text-xl font-bold tracking-wider text-slate-900 tabular-nums">
            {folha.numero}{' '}
            <span className="text-sm font-semibold text-slate-500">
              #{String(folha.loteNumero).padStart(2, '0')}
            </span>
          </p>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-500 mb-2">Números da cartela</p>
          <div className="relative rounded-xl overflow-hidden">
            {marcaDaguaUrl && (
              <img
                src={marcaDaguaUrl}
                alt=""
                aria-hidden="true"
                style={{ opacity: marcaDaguaOpacidade }}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />
            )}
            <div className="relative z-10 grid grid-cols-5 gap-1.5 text-center font-mono text-sm tabular-nums">
              {['B', 'I', 'N', 'G', 'O'].map((letra, colIdx) => (
                <div key={letra} className="rounded-xl border border-slate-200 overflow-hidden bg-transparent">
                  <div className="bg-slate-900 text-white font-bold py-1 text-xs">{letra}</div>
                  <div className="divide-y divide-slate-200/70 bg-white/55">
                    {colunas[colIdx].map((num) => (
                      <div key={num} className="py-1.5 font-semibold text-slate-900">
                        {num}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
