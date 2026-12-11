import type {
  BingoSorteio,
  CadastroCampanha,
  CartelaManual,
  Folha,
  Maco,
} from '../types/bingo';

interface HistoricoViewProps {
  bingos: BingoSorteio[];
  folhasMap: Map<string, Folha>;
  cadastrosMap: Map<string, CadastroCampanha>;
  macosMap: Map<number, Maco>;
  cartelasManuaisMap?: Map<string, CartelaManual>;
}

export function HistoricoView({
  bingos,
  folhasMap,
  cadastrosMap,
  macosMap,
  cartelasManuaisMap,
}: HistoricoViewProps) {
  if (bingos.length === 0) {
    return (
      <section className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-500">
        Nenhum sorteio realizado nesta campanha ainda.
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {bingos.map((b) => (
        <section key={b.id} className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Bingo #{b.id} · {b.encerradoEm ? 'Encerrado' : 'Em andamento'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Criado em {b.criadoEm}
                {b.encerradoEm ? ` · Encerrado em ${b.encerradoEm}` : ''}
              </p>
            </div>
          </div>

          {b.resultados.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">Nenhum prêmio finalizado ainda.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {b.resultados.map((r) => (
                <div
                  key={r.ordem}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">{r.nome}</div>
                    <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {r.bolas.length} {r.bolas.length === 1 ? 'bola sorteada' : 'bolas sorteadas'}
                    </div>
                  </div>
                  <div className="text-xs sm:text-sm text-slate-800">
                    {r.vencedoras.length === 0 ? (
                      <span className="text-slate-400">Nenhuma vencedora</span>
                    ) : (
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {r.vencedoras.map((num) => {
                          const manual = cartelasManuaisMap?.get(num);
                          if (manual) {
                            return (
                              <span key={num} className="font-semibold text-slate-900">
                                {manual.nomePessoa}{' '}
                                <span className="font-mono text-xs text-slate-500">
                                  ({manual.codigo})
                                </span>
                              </span>
                            );
                          }
                          const cc = cadastrosMap.get(num);
                          const maco = cc?.macoId ? macosMap.get(cc.macoId) : undefined;
                          const folha = folhasMap.get(num);
                          return (
                            <span key={num} className="font-mono font-semibold tabular-nums">
                              Folha {num}
                              {maco ? ` [Maço ${maco.nome}, ${cc?.ordem ?? '-'}º]` : ''}
                              {folha ? ` (${folha.qtdCartelas} cart.)` : ''}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
