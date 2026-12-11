import { useState } from 'react';
import { CheckCircle2, Dices, Play, RotateCcw, Trophy, X } from 'lucide-react';
import type {
  BingoSorteio,
  CadastroCampanha,
  Campanha,
  CartelaManual,
  Folha,
  Maco,
} from '../types/bingo';
import {
  calcularFaixas,
  calcularSituacaoCartelasManuais,
  calcularSituacaoSorteio,
} from '../lib/bingoLogic';

interface SorteioViewProps {
  camp: Campanha;
  bingo: BingoSorteio | null;
  bingoExiste: boolean;
  totalCadastradas: number;
  cartelasManuais?: CartelaManual[];
  folhasMap: Map<string, Folha>;
  cadastrosMap: Map<string, CadastroCampanha>;
  macosMap: Map<number, Maco>;
  onIniciarSorteio: () => Promise<void>;
  onSolicitarCancelarSorteio: () => void;
  onRegistrarBola: (numero: number) => Promise<void>;
  onRemoverBola: (numero: number) => Promise<void>;
  onSolicitarZerarProximoPremio: () => void;
  onSolicitarReabrirRodada: (premioAnterior: string) => void;
  onSolicitarEncerrarCampanha: () => void;
  onIrParaConfig: () => void;
  onIrParaRegistrar: () => void;
  onIrParaSorteador: () => void;
}

export function SorteioView({
  camp,
  bingo,
  bingoExiste,
  totalCadastradas,
  cartelasManuais = [],
  folhasMap,
  cadastrosMap,
  macosMap,
  onIniciarSorteio,
  onSolicitarCancelarSorteio,
  onRegistrarBola,
  onRemoverBola,
  onSolicitarZerarProximoPremio,
  onSolicitarReabrirRodada,
  onSolicitarEncerrarCampanha,
  onIrParaConfig,
  onIrParaRegistrar,
  onIrParaSorteador,
}: SorteioViewProps) {
  const [inputBola, setInputBola] = useState('');
  const [iniciando, setIniciando] = useState(false);

  if (camp.encerrada) {
    return (
      <section className="rounded-2xl bg-white border border-slate-200 p-6">
        <h2 className="text-lg font-bold text-slate-900">Campanha encerrada</h2>
        <p className="mt-1 text-sm text-slate-600">
          O sorteio desta campanha já foi concluído e os resultados estão salvos na aba Histórico.
        </p>
      </section>
    );
  }

  if (!bingo) {
    return (
      <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-w-2xl">
        <h2 className="text-lg font-bold text-slate-900">Iniciar sorteio</h2>

        {bingoExiste ? (
          <p className="mt-2 text-sm text-slate-600">Esta campanha já teve um sorteio.</p>
        ) : camp.premiosImpressao.length === 0 ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-slate-600">
              Nenhum prêmio cadastrado nesta campanha. Cadastre os prêmios na aba Configuração antes de iniciar.
            </p>
            <button
              type="button"
              onClick={onIrParaConfig}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-semibold text-white"
            >
              Ir para Configuração
            </button>
          </div>
        ) : totalCadastradas === 0 ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-slate-600">
              {camp.tipo === 'manual'
                ? 'Nenhuma cartela à mão registrada ainda. Fotografe e salve as cartelas antes de iniciar o sorteio.'
                : 'Nenhuma cartela cadastrada ainda. Abra um maço e bipe as cartelas na aba Registrar antes de iniciar o sorteio.'}
            </p>
            <button
              type="button"
              onClick={onIrParaRegistrar}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-sm font-semibold text-white"
            >
              {camp.tipo === 'manual' ? 'Ir para Ler Cartelas' : 'Ir para Bipagem'}
            </button>
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            <p className="text-sm text-slate-600">
              Cartelas bipadas participantes:{' '}
              <strong className="font-mono tabular-nums text-slate-900">{totalCadastradas}</strong>
            </p>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">Ordem dos prêmios:</p>
              <ol className="list-decimal list-inside space-y-1 text-sm text-slate-800">
                {camp.premiosImpressao.map((p, idx) => (
                  <li key={`${idx}_${p}`}>{p}</li>
                ))}
              </ol>
            </div>
            <p className="text-xs text-slate-500">
              Ao iniciar, qualquer maço aberto é fechado automaticamente e o cadastro de cartelas é bloqueado.
            </p>
            <button
              type="button"
              disabled={iniciando}
              onClick={async () => {
                setIniciando(true);
                try {
                  await onIniciarSorteio();
                } finally {
                  setIniciando(false);
                }
              }}
              className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              <Play className="h-4 w-4" />
              <span>{iniciando ? 'Iniciando...' : 'Iniciar sorteio'}</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  const premios = bingo.premios;
  const sorteioAtual = bingo.sorteioAtual;
  const terminou = sorteioAtual >= premios.length;
  const premioAtual = terminou ? '' : premios[sorteioAtual];
  const sorteadas = bingo.bolas;
  const sorteadasSet = new Set(sorteadas);
  const ultimo =
    bingo.ultimaBola !== null && sorteadasSet.has(bingo.ultimaBola)
      ? bingo.ultimaBola
      : sorteadas.length > 0
        ? sorteadas[sorteadas.length - 1]
        : null;

  const podeReabrir =
    sorteioAtual > 0 && bingo.resultados.some((r) => r.ordem === sorteioAtual - 1);
  const premioAnterior = podeReabrir ? premios[sorteioAtual - 1] : '';

  const isManual = camp.tipo === 'manual';
  const totalBolas = bingo.totalBolas ?? camp.totalBolas ?? 75;
  const faixas = calcularFaixas(totalBolas);
  const maxLinhas = Math.max(...faixas.map(([ini, fim]) => fim - ini + 1));

  const { vencedoras, vencedorasInfo, faltam, totalAtivas } = isManual
    ? calcularSituacaoCartelasManuais(
        cartelasManuais.filter((c) => bingo.cadastros.includes(c.codigo)),
        sorteadas
      )
    : calcularSituacaoSorteio(
        bingo.cadastros,
        folhasMap,
        cadastrosMap,
        macosMap,
        sorteadas
      );

  const handleSubmitBola = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(inputBola);
    if (!Number.isInteger(n) || n < 1 || n > totalBolas) return;
    await onRegistrarBola(n);
    setInputBola('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Coluna principal: prêmio atual, entrada de bola e alertas */}
      <div className="lg:col-span-7 space-y-5">
        <section className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-xs font-semibold text-blue-700">
                {terminou
                  ? 'Sorteios concluídos'
                  : `Sorteio ${sorteioAtual + 1} de ${premios.length}`}
              </span>
              <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                {terminou ? 'Todos os prêmios foram sorteados' : premioAtual}
              </h2>
            </div>
            {ultimo !== null && (
              <div className="rounded-xl bg-slate-900 text-white px-4 py-2 text-center">
                <span className="text-[11px] text-slate-300 block">Último número</span>
                <span className="font-mono text-2xl font-bold tabular-nums">{ultimo}</span>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {!terminou && (
              <button
                type="button"
                onClick={onIrParaSorteador}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-xs sm:text-sm font-semibold text-white transition-colors"
              >
                <Dices className="h-4 w-4" />
                <span>Abrir Sorteador Aleatório</span>
              </button>
            )}

            {!terminou && (
              <button
                type="button"
                onClick={onSolicitarZerarProximoPremio}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs sm:text-sm font-semibold text-white transition-colors"
              >
                Zerar bolas e ir para o próximo prêmio
              </button>
            )}

            {sorteioAtual === 0 && sorteadas.length === 0 && (
              <button
                type="button"
                onClick={onSolicitarCancelarSorteio}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 transition-colors"
              >
                Voltar ao cadastro de cartelas
              </button>
            )}

            {podeReabrir && (
              <button
                type="button"
                onClick={() => onSolicitarReabrirRodada(premioAnterior)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 transition-colors"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reabrir rodada anterior</span>
              </button>
            )}

            {terminou && (
              <button
                type="button"
                onClick={onSolicitarEncerrarCampanha}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-xs sm:text-sm font-semibold text-white transition-colors"
              >
                <Trophy className="h-4 w-4" />
                <span>Encerrar campanha</span>
              </button>
            )}
          </div>
        </section>

        {!terminou && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <form onSubmit={handleSubmitBola} className="flex gap-2.5">
              <div className="flex-1">
                <label htmlFor="campo-bola" className="block text-xs font-semibold text-slate-600 mb-1">
                  Digitar bola sorteada (1 a {totalBolas}) ou toque no painel ao lado
                </label>
                <input
                  id="campo-bola"
                  type="number"
                  min={1}
                  max={totalBolas}
                  inputMode="numeric"
                  value={inputBola}
                  onChange={(e) => setInputBola(e.target.value)}
                  placeholder={`1 a ${totalBolas}`}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-base tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={!inputBola}
                className="self-end min-h-[44px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                Lançar
              </button>
            </form>

            {sorteadas.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-500 mb-2 tabular-nums">
                  Bolas sorteadas nesta rodada ({sorteadas.length}) — toque para apagar
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {sorteadas.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        void onRemoverBola(n);
                      }}
                      title={`Remover bola ${n}`}
                      className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-red-700 text-white px-2.5 py-1 font-mono text-sm font-bold tabular-nums transition-colors"
                    >
                      <span>{n}</span>
                      <X className="h-3.5 w-3.5 opacity-75" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Alertas de vencedoras e "por pouco" */}
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Alertas do sorteio</h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {totalAtivas} {totalAtivas === 1 ? 'folha ativa' : 'folhas ativas'}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2 text-center">
            {[5, 4, 3, 2, 1].map((n) => (
              <div key={n} className="rounded-xl bg-slate-50 border border-slate-200 py-2.5 px-1">
                <span className="text-[11px] text-slate-500 block">Falta {n}</span>
                <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {faltam[n]}
                </span>
              </div>
            ))}
          </div>

          {vencedoras.length > 0 && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-300 p-4 space-y-3">
              <div className="flex items-center gap-2 text-emerald-900 font-bold text-base">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                <span>
                  BINGO! {isManual ? 'Cartela(s) vencedora(s)' : 'Folha(s) vencedora(s)'}:{' '}
                  {vencedorasInfo
                    .map((v) => (v.nomePessoa ? `${v.nomePessoa} (${v.numero})` : v.numero))
                    .join(', ')}
                </span>
              </div>

              <div className="space-y-2.5">
                {vencedorasInfo.map((v) => (
                  <div
                    key={v.numero}
                    className="rounded-xl bg-white border border-emerald-200 p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 tabular-nums">
                        {v.nomePessoa ? (
                          <>
                            {v.nomePessoa}{' '}
                            <span className="font-mono text-xs text-slate-500">
                              ({v.numero})
                            </span>
                          </>
                        ) : (
                          <span className="font-mono">Folha {v.numero}</span>
                        )}
                      </span>
                      {!v.numeros && (
                        <span className="text-xs text-slate-600 tabular-nums">
                          {v.macoNome
                            ? `Maço ${v.macoNome} (${v.macoOrdem ?? '-'}º canhoto)`
                            : 'Sem maço'}
                          {v.lote !== null ? ` · Lote #${String(v.lote).padStart(2, '0')}` : ''}
                        </span>
                      )}
                    </div>
                    {v.numeros ? (
                      <div className="mt-2 flex flex-wrap gap-1 font-mono text-xs">
                        {v.numeros.map((n) => (
                          <span
                            key={n}
                            className="rounded bg-emerald-100 text-emerald-900 px-1.5 py-0.5 font-bold tabular-nums"
                          >
                            {String(n).padStart(2, '0')}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-2 font-mono text-xs text-slate-700 tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                        {['B', 'I', 'N', 'G', 'O'].map((letra, idx) => (
                          <span key={letra}>
                            <strong className="text-slate-900">{letra}:</strong> {v.colunas[idx].join(' ')}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Painel interativo B I N G O 1–N */}
      <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-slate-900 tabular-nums">Painel 1–{totalBolas}</h3>
          <span className="text-xs text-slate-500">Toque no número para marcar/desmarcar</span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {['B', 'I', 'N', 'G', 'O'].map((letra) => (
            <div
              key={letra}
              className="py-1.5 text-center font-display text-base font-extrabold text-slate-900 bg-slate-100 rounded-lg"
            >
              {letra}
            </div>
          ))}

          {Array.from({ length: maxLinhas }, (_, rowIdx) =>
            faixas.map(([ini, fim], colIdx) => {
              const num = ini + rowIdx;
              if (num > fim) {
                return <div key={`vazio_${colIdx}_${rowIdx}`} className="min-h-[40px]" />;
              }
              const marcada = sorteadasSet.has(num);
              return (
                <button
                  key={num}
                  type="button"
                  disabled={terminou}
                  onClick={() => {
                    if (marcada) {
                      void onRemoverBola(num);
                    } else {
                      void onRegistrarBola(num);
                    }
                  }}
                  className={`min-h-[40px] rounded-lg font-mono text-sm font-bold tabular-nums transition-colors ${
                    marcada
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-slate-50 text-slate-800 border border-slate-200 hover:bg-blue-50 hover:border-blue-300'
                  }`}
                >
                  {num}
                </button>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
