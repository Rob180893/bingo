import { Archive, QrCode, Settings, Sparkles, Trophy } from 'lucide-react';
import { HandPenIcon } from './HandPenIcon';
import type { AbaCampanha, BingoSorteio, Campanha } from '../types/bingo';

interface HubViewProps {
  camp: Campanha;
  totalLotes: number;
  totalMacos: number;
  totalCadastradas: number;
  bingoAtivo: BingoSorteio | null;
  bingoExiste: boolean;
  onIrPara: (aba: AbaCampanha) => void;
  onExportarBackup: () => Promise<void>;
}

export function HubView({
  camp,
  totalLotes,
  totalMacos,
  totalCadastradas,
  bingoAtivo,
  bingoExiste,
  onIrPara,
  onExportarBackup,
}: HubViewProps) {
  const isManual = camp.tipo === 'manual';
  const configOk = isManual ? camp.premiosImpressao.length > 0 : camp.qtdCartelas !== null;
  const situacaoTexto = camp.encerrada
    ? 'Campanha encerrada (somente consulta)'
    : bingoAtivo
      ? 'Sorteio em andamento (cadastro fechado)'
      : bingoExiste
        ? 'Sorteio concluído'
        : 'Cadastro de cartelas aberto';

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{camp.nome}</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {isManual ? 'Bingo à mão' : 'Bingo QR'} · {situacaoTexto}
            </p>
          </div>
          {!camp.encerrada && (
            <button
              type="button"
              onClick={() => onIrPara('registrar')}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap"
            >
              {isManual ? <HandPenIcon className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}
              <span>
                {isManual ? 'Digitar cartelas à mão' : 'Abrir bipagem pela câmera'}
              </span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5">
          <div>
            <span className="text-xs text-slate-500 block">Configuração</span>
            <span className="mt-1 text-base font-bold text-slate-900 block">
              {configOk ? 'Salva' : 'Pendente'}
            </span>
          </div>
          {isManual ? (
            <>
              <div>
                <span className="text-xs text-slate-500 block">Bolas do bingo</span>
                <span className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums block">
                  1–{camp.totalBolas ?? 75}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Prêmios</span>
                <span className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums block">
                  {camp.premiosImpressao.length}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Cartelas à mão</span>
                <span className="mt-1 font-mono text-2xl font-bold text-blue-700 tabular-nums block">
                  {totalCadastradas}
                </span>
              </div>
            </>
          ) : (
            <>
              <div>
                <span className="text-xs text-slate-500 block">Lotes gerados</span>
                <span className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums block">
                  {totalLotes}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Maços criados</span>
                <span className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums block">
                  {totalMacos}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Cartelas bipadas</span>
                <span className="mt-1 font-mono text-2xl font-bold text-blue-700 tabular-nums block">
                  {totalCadastradas}
                </span>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Atalhos rápidos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onIrPara('config')}
          className="min-h-[68px] text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 flex items-center gap-3.5 transition-colors"
        >
          <div className="h-10 w-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Settings className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">Configuração</div>
            <div className="text-xs text-slate-500">
              {isManual ? 'Prêmios e quantidade de bolas' : 'Cartelas por folha e prêmios'}
            </div>
          </div>
        </button>

        {isManual ? (
          <button
            type="button"
            onClick={() => onIrPara('registrar')}
            className="min-h-[68px] text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 flex items-center gap-3.5 transition-colors"
          >
            <div className="h-10 w-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <HandPenIcon className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">Digitar cartelas à mão</div>
              <div className="text-xs text-slate-500">Marcar nome e números escolhidos</div>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onIrPara('lotes')}
            className="min-h-[68px] text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 flex items-center gap-3.5 transition-colors"
          >
            <div className="h-10 w-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">Lotes e PDF QR</div>
              <div className="text-xs text-slate-500">Gerar lotes e imprimir QR Codes</div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() => onIrPara('sorteio')}
          className="min-h-[68px] text-left rounded-2xl bg-white border border-slate-200 hover:border-slate-300 p-4 flex items-center gap-3.5 transition-colors"
        >
          <div className="h-10 w-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">Sorteio ao vivo</div>
            <div className="text-xs text-slate-500">
              Painel 1–{camp.totalBolas ?? 75} e vencedoras
            </div>
          </div>
        </button>
      </div>

      {/* Backup da campanha */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">Backup desta campanha (.zip)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Salve todos os dados, cartelas registradas e resultados em um arquivo compactado.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void onExportarBackup();
          }}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-800 transition-colors whitespace-nowrap"
        >
          <Archive className="h-4 w-4 text-slate-600" />
          <span>Baixar backup (.zip)</span>
        </button>
      </section>
    </div>
  );
}
