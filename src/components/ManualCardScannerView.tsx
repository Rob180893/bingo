import { useMemo, useRef, useState } from 'react';
import { Check, Edit3, Lock, Search, Trash2, User, X } from 'lucide-react';
import type { Campanha, CartelaManual } from '../types/bingo';

interface ManualCardScannerViewProps {
  camp: Campanha;
  cadastroAberto: boolean;
  cartelas: CartelaManual[];
  onSalvarCartela: (
    nomePessoa: string,
    numeros: number[],
    fotoDataUrl?: string | null
  ) => Promise<void>;
  onAtualizarCartela: (cartela: CartelaManual) => Promise<void>;
  onRemoverCartela: (id: string) => Promise<void>;
}

export function ManualCardScannerView({
  camp,
  cadastroAberto,
  cartelas,
  onSalvarCartela,
  onAtualizarCartela,
  onRemoverCartela,
}: ManualCardScannerViewProps) {
  const totalBolas = camp.totalBolas ?? 75;

  // Cadastro por toque nos números
  const [nome, setNome] = useState('');
  const [selecionados, setSelecionados] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const nomeRef = useRef<HTMLInputElement | null>(null);

  const todosNumeros = useMemo(
    () => Array.from({ length: totalBolas }, (_, i) => i + 1),
    [totalBolas]
  );

  const alternarNumero = (n: number) => {
    setAviso(null);
    setSelecionados((prev) =>
      prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n].sort((x, y) => x - y)
    );
  };

  const handleSalvarCartela = async () => {
    if (selecionados.length === 0 || salvando) return;
    setSalvando(true);
    try {
      await onSalvarCartela(nome.trim(), selecionados, null);
      setAviso(`Cartela${nome.trim() ? ` de ${nome.trim()}` : ''} salva com ${selecionados.length} números.`);
      setNome('');
      setSelecionados([]);
      nomeRef.current?.focus();
    } finally {
      setSalvando(false);
    }
  };

  // Busca, edição e visualização de foto
  const [busca, setBusca] = useState('');
  const [fotoModal, setFotoModal] = useState<CartelaManual | null>(null);
  const [editando, setEditando] = useState<CartelaManual | null>(null);
  const [editNumeroInput, setEditNumeroInput] = useState('');

  const cartelasFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return cartelas;
    return cartelas.filter(
      (c) =>
        c.nomePessoa.toLowerCase().includes(q) ||
        c.codigo.toLowerCase().includes(q) ||
        c.numeros.some((n) => String(n) === q || String(n).padStart(2, '0') === q)
    );
  }, [cartelas, busca]);

  return (
    <div className="space-y-6">
      {!cadastroAberto ? (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center gap-3 text-sm text-slate-700">
          <Lock className="h-5 w-5 text-slate-500 shrink-0" />
          <span>
            {camp.encerrada
              ? 'Campanha encerrada: o cadastro de cartelas está desativado.'
              : 'Sorteio já iniciado: o cadastro de cartelas à mão está fechado.'}
          </span>
        </section>
      ) : (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Registrar cartela à mão</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Digite o nome, toque nos números escolhidos (toque de novo para desmarcar) e clique em Salvar cartela.
            </p>
          </div>

          {aviso && (
            <div
              role="status"
              className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-900 flex items-center gap-2"
            >
              <Check className="h-4 w-4 text-green-600 shrink-0" />
              <span>{aviso}</span>
            </div>
          )}

          <div className="relative">
            <User className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={nomeRef}
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome da pessoa"
              className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-8 sm:grid-cols-10 md:grid-cols-15 gap-1.5 justify-items-center">
            {todosNumeros.map((n) => {
              const ativo = selecionados.includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => alternarNumero(n)}
                  aria-pressed={ativo}
                  aria-label={`Número ${n}`}
                  className={`h-9 w-9 rounded-full border text-xs font-bold transition-colors ${
                    ativo
                      ? 'bg-blue-700 border-blue-700 text-white'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>

          <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-0 z-30 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 py-3 bg-white/95 backdrop-blur-md border-t border-slate-200 rounded-b-2xl space-y-2.5">
            <div className="flex items-center justify-between gap-3 text-sm text-slate-700">
              <span>
                <strong>{selecionados.length}</strong> número{selecionados.length === 1 ? '' : 's'} selecionado
                {selecionados.length === 1 ? '' : 's'}
              </span>
              {selecionados.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelecionados([])}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700"
                >
                  <X className="h-4 w-4" />
                  <span>Limpar</span>
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={selecionados.length === 0 || salvando}
              onClick={() => {
                void handleSalvarCartela();
              }}
              className="min-h-[50px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-3 text-sm font-bold text-white transition-colors"
            >
              <Check className="h-5 w-5" />
              <span>{salvando ? 'Salvando...' : 'Salvar cartela'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Lista de cartelas à mão cadastradas */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Cartelas registradas ({cartelas.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Todas entram automaticamente na conferência do Sorteio e do Sorteador.
            </p>
          </div>

          {cartelas.length > 0 && (
            <div className="relative sm:w-64">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar nome ou número..."
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}
        </div>

        {cartelas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma cartela à mão registrada ainda. Preencha o nome e toque nos números acima para salvar a primeira.
          </div>
        ) : cartelasFiltradas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma cartela encontrada para &ldquo;{busca}&rdquo;.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {cartelasFiltradas.map((c) => (
              <div
                key={c.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-blue-700 tabular-nums">
                      {c.codigo}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {c.nomePessoa}
                    </h3>
                    <span className="text-xs text-slate-500 tabular-nums">
                      · {c.numeros.length} {c.numeros.length === 1 ? 'número' : 'números'}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {c.numeros.map((n) => (
                      <span
                        key={n}
                        className="inline-flex items-center justify-center rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-xs font-bold text-slate-800 tabular-nums"
                      >
                        {String(n).padStart(2, '0')}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {c.fotoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setFotoModal(c)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      Ver foto
                    </button>
                  )}
                  {cadastroAberto && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditando(c);
                          setEditNumeroInput('');
                        }}
                        aria-label={`Editar cartela ${c.codigo}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-2.5"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void onRemoverCartela(c.id);
                        }}
                        aria-label={`Remover cartela ${c.codigo}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-2.5"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal: Ver foto da cartela */}
      {fotoModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white overflow-hidden shadow-xl border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <span className="font-mono text-xs font-bold text-blue-700">{fotoModal.codigo}</span>
                <h3 className="text-base font-bold text-slate-900">{fotoModal.nomePessoa}</h3>
              </div>
              <button
                type="button"
                onClick={() => setFotoModal(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex justify-center">
              {fotoModal.fotoDataUrl && (
                <img
                  src={fotoModal.fotoDataUrl}
                  alt={`Cartela de ${fotoModal.nomePessoa}`}
                  className="max-h-[70vh] object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Editar cartela existente */}
      {editando && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-4 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Editar cartela {editando.codigo}
              </h3>
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-slate-100 flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Nome da pessoa
              </label>
              <input
                type="text"
                value={editando.nomePessoa}
                onChange={(e) => setEditando({ ...editando, nomePessoa: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Números ({editando.numeros.length}) — toque para remover
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                {editando.numeros.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() =>
                      setEditando({
                        ...editando,
                        numeros: editando.numeros.filter((x) => x !== n),
                      })
                    }
                    className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-red-700 text-white px-2.5 py-1 font-mono text-xs font-bold tabular-nums"
                  >
                    <span>{String(n).padStart(2, '0')}</span>
                    <X className="h-3 w-3 opacity-80" />
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const nums = editNumeroInput
                    .split(/[\s,;.-]+/)
                    .map((s) => Number(s.trim()))
                    .filter((n) => Number.isInteger(n) && n >= 1 && n <= totalBolas);
                  if (nums.length === 0) return;
                  setEditando({
                    ...editando,
                    numeros: Array.from(new Set([...editando.numeros, ...nums])).sort(
                      (a, b) => a - b
                    ),
                  });
                  setEditNumeroInput('');
                }}
                className="mt-2.5 flex gap-2"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={editNumeroInput}
                  onChange={(e) => setEditNumeroInput(e.target.value)}
                  placeholder="Adicionar ex: 15 32"
                  className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-semibold text-slate-800"
                >
                  Adicionar
                </button>
              </form>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={editando.numeros.length === 0}
                onClick={async () => {
                  await onAtualizarCartela(editando);
                  setEditando(null);
                }}
                className="min-h-[44px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-sm font-semibold text-white"
              >
                Salvar alterações
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}