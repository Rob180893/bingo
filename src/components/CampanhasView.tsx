import { useRef, useState } from 'react';
import { FolderOpen, Plus, QrCode, Trash2, Upload } from 'lucide-react';
import { HandPenIcon } from './HandPenIcon';
import type { Campanha, TipoCampanha } from '../types/bingo';
import { MAX_BOLAS, MIN_BOLAS } from '../lib/bingoLogic';

export interface CampanhaResumo extends Campanha {
  totalLotes: number;
  totalManuais?: number;
  situacao: string;
}

interface CampanhasViewProps {
  campanhas: CampanhaResumo[];
  onCriar: (nome: string, tipo: TipoCampanha, totalBolas: number) => Promise<void>;
  onAbrir: (id: number) => void;
  onSolicitarApagar: (camp: CampanhaResumo) => void;
  onImportarZip: (file: File) => Promise<void>;
}

export function CampanhasView({
  campanhas,
  onCriar,
  onAbrir,
  onSolicitarApagar,
  onImportarZip,
}: CampanhasViewProps) {
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<TipoCampanha>('qr');
  const [totalBolas, setTotalBolas] = useState<number>(75);
  const [criando, setCriando] = useState(false);
  const [importando, setImportando] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim() || criando) return;
    setCriando(true);
    try {
      await onCriar(nome, tipo, totalBolas);
      setNome('');
      setTipo('qr');
      setTotalBolas(75);
    } finally {
      setCriando(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportando(true);
    try {
      await onImportarZip(file);
    } finally {
      setImportando(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Criar nova campanha */}
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Nova campanha</h2>
          <p className="text-sm text-slate-500 mt-1">
            Escolha entre cartelas impressas com QR Code ou digitar cartelas feitas à mão.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {/* Seletor de tipo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTipo('qr')}
                className={`text-left rounded-xl border p-3.5 flex items-start gap-3 transition-colors ${
                  tipo === 'qr'
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <QrCode
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    tipo === 'qr' ? 'text-blue-700' : 'text-slate-500'
                  }`}
                />
                <div>
                  <div className="text-sm font-bold text-slate-900">Bingo QR</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Gera lotes em PDF com QR Code e bipagem em maços.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTipo('manual')}
                className={`text-left rounded-xl border p-3.5 flex items-start gap-3 transition-colors ${
                  tipo === 'manual'
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <HandPenIcon
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    tipo === 'manual' ? 'text-blue-700' : 'text-slate-500'
                  }`}
                />
                <div>
                  <div className="text-sm font-bold text-slate-900">Bingo à mão</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Digite o nome e toque nos números das cartelas feitas à mão.
                  </div>
                </div>
              </button>
            </div>

            <div>
              <label htmlFor="nome-campanha" className="block text-sm font-medium text-slate-700 mb-1.5">
                Nome da campanha
              </label>
              <input
                id="nome-campanha"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder={
                  tipo === 'manual'
                    ? 'Ex: Bingo à Mão da Família'
                    : 'Ex: Bingo Beneficente Outubro'
                }
                required
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {tipo === 'manual' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Quantidade de bolas do bingo (30 a 75)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[30, 50, 60, 75].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTotalBolas(preset)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl font-mono text-xs font-bold tabular-nums transition-colors ${
                        totalBolas === preset
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={MIN_BOLAS}
                    max={MAX_BOLAS}
                    value={totalBolas}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        setTotalBolas(Math.max(MIN_BOLAS, Math.min(MAX_BOLAS, Math.round(v))));
                      }
                    }}
                    className="w-20 min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums text-slate-900"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={criando || !nome.trim()}
              className="min-h-[46px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>
                {criando
                  ? 'Criando...'
                  : tipo === 'manual'
                    ? 'Criar bingo à mão'
                    : 'Criar campanha'}
              </span>
            </button>
          </form>
        </section>

        {/* Importar backup */}
        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Importar backup (.zip)</h2>
          <p className="text-sm text-slate-500 mt-1 leading-relaxed">
            Restaure uma campanha exportada por este aplicativo. Se ela já existir aqui, apenas os dados novos serão mesclados.
          </p>

          <div className="mt-4">
            <input
              ref={fileRef}
              type="file"
              accept=".zip"
              onChange={handleFileChange}
              className="hidden"
              id="import-zip-input"
            />
            <label
              htmlFor="import-zip-input"
              className={`min-h-[46px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-800 cursor-pointer transition-colors ${
                importando ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              <Upload className="h-4 w-4 text-slate-600" />
              <span>{importando ? 'Importando...' : 'Selecionar arquivo .zip'}</span>
            </label>
          </div>
        </section>
      </div>

      {/* Lista de campanhas */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Campanhas</h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {campanhas.length} {campanhas.length === 1 ? 'campanha' : 'campanhas'}
          </span>
        </div>

        {campanhas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma campanha criada ainda. Crie sua primeira campanha acima para começar.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {campanhas.map((c) => {
              const isManual = c.tipo === 'manual';
              return (
                <div
                  key={c.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 truncate">{c.nome}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">
                        {isManual ? 'Bingo à mão' : 'Bingo QR'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{c.situacao}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {isManual
                          ? `${c.totalManuais ?? 0} cartelas`
                          : `${c.totalLotes} lotes`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{c.criadoEm}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAbrir(c.id)}
                      className="min-h-[44px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition-colors"
                    >
                      <FolderOpen className="h-4 w-4" />
                      <span>Abrir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSolicitarApagar(c)}
                      aria-label={`Apagar campanha ${c.nome}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3 py-2 text-sm font-semibold transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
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
