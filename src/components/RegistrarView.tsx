import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FolderPlus,
  Lock,
  QrCode,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CadastroCampanha,
  Campanha,
  Folha,
  Maco,
  ResultadoImportacaoTxt,
  ResumoMaco,
} from '../types/bingo';
import type { ResultadoBipagem } from '../lib/db';
import { formatarColunasCartela } from '../lib/bingoLogic';
import { QrCameraScanner } from './QrCameraScanner';

interface RegistrarViewProps {
  camp: Campanha;
  cadastroAberto: boolean;
  temLotes: boolean;
  macos: ResumoMaco[];
  macoAtual: Maco | null;
  qtdMacoAtual: number;
  semMaco: number;
  totalCadastradas: number;
  cadastros: CadastroCampanha[];
  folhasMap: Map<string, Folha>;
  somAtivo: boolean;
  ultimoScan: ResultadoBipagem | null;
  resultadoImportTxt: ResultadoImportacaoTxt | null;
  onToggleSom: () => void;
  onLimparInexistentes: () => Promise<void>;
  onAbrirMaco: (nome: string) => Promise<void>;
  onSolicitarFecharMaco: (maco: Maco, qtd: number) => void;
  onSolicitarReabrirMaco: (maco: Maco) => void;
  onSolicitarApagarMaco: (maco: Maco) => void;
  onBiparCodigo: (codigo: string) => Promise<void>;
  onRemoverFolhaMaco: (macoId: number, numero: string) => Promise<void>;
  onExportarTxt: () => Promise<void>;
  onImportarTxt: (file: File) => Promise<void>;
  onPreviewFolha: (folha: Folha) => void;
  onIrParaLotes: () => void;
}

export function RegistrarView({
  camp,
  cadastroAberto,
  temLotes,
  macos,
  macoAtual,
  qtdMacoAtual,
  semMaco,
  totalCadastradas,
  cadastros,
  folhasMap,
  somAtivo,
  ultimoScan,
  resultadoImportTxt,
  onToggleSom,
  onLimparInexistentes,
  onAbrirMaco,
  onSolicitarFecharMaco,
  onSolicitarReabrirMaco,
  onSolicitarApagarMaco,
  onBiparCodigo,
  onRemoverFolhaMaco,
  onExportarTxt,
  onImportarTxt,
  onPreviewFolha,
  onIrParaLotes,
}: RegistrarViewProps) {
  const [nomeNovoMaco, setNomeNovoMaco] = useState('');
  const [codigoManual, setCodigoManual] = useState('');
  const [macoInspecionadoId, setMacoInspecionadoId] = useState<number | null>(null);
  const [codigoRemover, setCodigoRemover] = useState('');
  const [abrindoMaco, setAbrindoMaco] = useState(false);
  const [enviandoManual, setEnviandoManual] = useState(false);
  const [limpando, setLimpando] = useState(false);
  const importTxtRef = useRef<HTMLInputElement | null>(null);

  const cadastrosInexistentes = cadastros.filter((c) => !folhasMap.has(c.numero));

  const macoInspecionado =
    macoInspecionadoId !== null ? macos.find((m) => m.id === macoInspecionadoId) ?? null : null;

  // Subtela: Checar folhas de um maço
  if (macoInspecionado) {
    const folhasDoMaco = cadastros
      .filter((c) => c.macoId === macoInspecionado.id)
      .sort((a, b) => (a.ordem ?? 999999999) - (b.ordem ?? 999999999));

    const handleRemover = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!codigoRemover.trim()) return;
      await onRemoverFolhaMaco(macoInspecionado.id, codigoRemover);
      setCodigoRemover('');
    };

    return (
      <div className="space-y-5">
        <section className="rounded-2xl bg-white border border-slate-200 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setMacoInspecionadoId(null)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar à bipagem</span>
            </button>

            <div className="flex items-center gap-2">
              {cadastroAberto && macoInspecionado.fechadoEm && !macoAtual && (
                <button
                  type="button"
                  onClick={() => onSolicitarReabrirMaco(macoInspecionado)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reabrir maço</span>
                </button>
              )}
              {cadastroAberto && folhasDoMaco.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSolicitarApagarMaco(macoInspecionado);
                    setMacoInspecionadoId(null);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3.5 py-2 text-xs font-semibold text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Apagar vazio</span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100">
            <h2 className="text-lg font-bold text-slate-900">
              Maço {macoInspecionado.nome} ·{' '}
              <span className="text-sm font-medium text-slate-500">
                {macoInspecionado.fechadoEm ? 'Fechado' : 'Aberto'}
              </span>
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Total de folhas neste maço:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {folhasDoMaco.length}
              </strong>{' '}
              (listadas na ordem exata da pilha física).
            </p>
          </div>
        </section>

        {cadastroAberto && (
          <section className="rounded-2xl bg-white border border-slate-200 p-5">
            <form onSubmit={handleRemover} className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="retirar-folha"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  Retirar folha bipada por engano
                </label>
                <input
                  id="retirar-folha"
                  type="text"
                  inputMode="numeric"
                  value={codigoRemover}
                  onChange={(e) => setCodigoRemover(e.target.value)}
                  placeholder="Ex: 000112"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 font-mono text-base tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={!codigoRemover.trim()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-sm font-semibold text-white transition-colors"
              >
                Retirar do maço
              </button>
            </form>
          </section>
        )}

        <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          {folhasDoMaco.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Nenhuma folha bipada neste maço ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {folhasDoMaco.map((item) => {
                const folha = folhasMap.get(item.numero);
                const cols = folha ? formatarColunasCartela(folha.numeros) : null;
                return (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3">
                      <span className="font-mono text-sm font-bold text-blue-700 tabular-nums pt-0.5 w-9 shrink-0">
                        {item.ordem}º
                      </span>
                      <div>
                        <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          Folha {item.numero}
                          {folha && (
                            <span className="ml-2 text-xs font-medium text-slate-500">
                              #{String(folha.loteNumero).padStart(2, '0')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {item.cadastradoEm}
                        </div>
                        {cols ? (
                          <div className="mt-2 font-mono text-xs text-slate-600 tabular-nums space-y-0.5">
                            {['B', 'I', 'N', 'G', 'O'].map((letra, idx) => (
                              <span key={letra} className="inline-block mr-3">
                                <strong className="text-slate-900">{letra}:</strong>{' '}
                                {cols[idx].join(' ')}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="mt-1.5 text-xs font-semibold text-red-700">
                            Folha inexistente — não pertence a nenhum lote desta campanha
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {folha && (
                        <button
                          type="button"
                          onClick={() => onPreviewFolha(folha)}
                          className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                        >
                          <QrCode className="h-4 w-4" />
                          <span>QR</span>
                        </button>
                      )}
                      {cadastroAberto && (
                        <button
                          type="button"
                          onClick={() => onRemoverFolhaMaco(macoInspecionado.id, item.numero)}
                          aria-label={`Retirar folha ${item.numero}`}
                          className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center justify-center"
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

  // Tela principal de bipagem
  const handleAbrirMacoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nomeNovoMaco.trim() || abrindoMaco) return;
    setAbrindoMaco(true);
    try {
      await onAbrirMaco(nomeNovoMaco);
      setNomeNovoMaco('');
    } finally {
      setAbrindoMaco(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codigoManual.trim() || enviandoManual) return;
    setEnviandoManual(true);
    try {
      await onBiparCodigo(codigoManual);
      setCodigoManual('');
    } finally {
      setEnviandoManual(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await onImportarTxt(file);
    } finally {
      if (importTxtRef.current) importTxtRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Alerta para remover folhas inexistentes que tenham sido cadastradas antes */}
      {cadastroAberto && cadastrosInexistentes.length > 0 && (
        <section className="rounded-2xl bg-red-50 border border-red-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-red-950">
                {cadastrosInexistentes.length}{' '}
                {cadastrosInexistentes.length === 1
                  ? 'folha cadastrada não existe nos lotes'
                  : 'folhas cadastradas não existem nos lotes'}
              </h3>
              <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                Folhas sem lote não possuem números B I N G O e não participam do sorteio:{' '}
                <span className="font-mono font-semibold">
                  {cadastrosInexistentes
                    .slice(0, 8)
                    .map((c) => c.numero)
                    .join(', ')}
                  {cadastrosInexistentes.length > 8
                    ? ` (+${cadastrosInexistentes.length - 8})`
                    : ''}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={limpando}
            onClick={async () => {
              setLimpando(true);
              try {
                await onLimparInexistentes();
              } finally {
                setLimpando(false);
              }
            }}
            className="min-h-[44px] shrink-0 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
          >
            {limpando ? 'Removendo...' : 'Remover folhas inexistentes'}
          </button>
        </section>
      )}

      {/* Aviso quando ainda não existem lotes gerados */}
      {cadastroAberto && !temLotes && (
        <section className="rounded-2xl bg-amber-50 border border-amber-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-950">
              Gere pelo menos um lote na aba <strong>Lotes QR</strong> antes de bipar cartelas. Apenas folhas existentes nos lotes podem ser cadastradas.
            </p>
          </div>
          <button
            type="button"
            onClick={onIrParaLotes}
            className="min-h-[44px] shrink-0 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
          >
            Ir para Lotes QR
          </button>
        </section>
      )}

      {/* Área de Bipagem ativa */}
      {!cadastroAberto ? (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center gap-3 text-sm text-slate-700">
          <Lock className="h-5 w-5 text-slate-500 shrink-0" />
          <span>
            {camp.encerrada
              ? 'Campanha encerrada: o cadastro de cartelas está desativado.'
              : 'Sorteio já iniciado: o cadastro de cartelas está fechado.'}
          </span>
        </section>
      ) : macoAtual ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Câmera QR embutida */}
          <div className="lg:col-span-7 space-y-3">
            <QrCameraScanner
              ativo={cadastroAberto && Boolean(macoAtual)}
              somAtivo={somAtivo}
              onToggleSom={onToggleSom}
              onDetect={(code) => {
                void onBiparCodigo(code);
              }}
            />

            {/* Feedback da última leitura */}
            {ultimoScan && (
              <div
                role="status"
                className={`rounded-2xl border p-4 flex items-start gap-3 ${
                  ultimoScan.status === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : ultimoScan.status === 'ja'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                {ultimoScan.status === 'ok' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle
                    className={`h-5 w-5 shrink-0 mt-0.5 ${
                      ultimoScan.status === 'ja' ? 'text-amber-600' : 'text-red-600'
                    }`}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold leading-snug">{ultimoScan.detalhe}</p>
                  <p className="text-xs opacity-80 mt-0.5">
                    Maço atual: {macoAtual.nome} · Total na pilha: {qtdMacoAtual}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Controles do maço ativo + entrada manual */}
          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-2xl bg-white border border-blue-200 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs font-semibold text-blue-700">Maço aberto</span>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">{macoAtual.nome}</h2>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500 block">Folhas bipadas</span>
                  <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {qtdMacoAtual}
                  </span>
                </div>
              </div>

              {/* Digitação / leitor externo */}
              <form onSubmit={handleManualSubmit} className="mt-4 pt-4 border-t border-slate-100">
                <label
                  htmlFor="campo-codigo-manual"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Ou digite o código / use leitor USB-Bluetooth
                </label>
                <div className="flex gap-2">
                  <input
                    id="campo-codigo-manual"
                    type="text"
                    inputMode="numeric"
                    value={codigoManual}
                    onChange={(e) => setCodigoManual(e.target.value)}
                    placeholder="Ex: 000112"
                    autoComplete="off"
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-base tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    type="submit"
                    disabled={enviandoManual || !codigoManual.trim()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-sm font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    Bipar
                  </button>
                </div>
              </form>

              <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row lg:flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => onSolicitarFecharMaco(macoAtual, qtdMacoAtual)}
                  className="min-h-[46px] w-full rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
                >
                  Fechar maço e guardar
                </button>
                <button
                  type="button"
                  onClick={() => setMacoInspecionadoId(macoAtual.id)}
                  className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 transition-colors"
                >
                  <Eye className="h-4 w-4" />
                  <span>Checar folhas deste maço</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Abrir novo maço para bipar</h2>
          <p className="text-sm text-slate-500 mt-1">
            Informe o número ou nome do maço físico. A câmera QR abrirá em seguida para você bipar as folhas na pilha.
          </p>
          <form onSubmit={handleAbrirMacoSubmit} className="mt-4 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={nomeNovoMaco}
              onChange={(e) => setNomeNovoMaco(e.target.value)}
              placeholder="Ex: 1000, Envelope 01..."
              required
              autoComplete="off"
              className="flex-1 min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <button
              type="submit"
              disabled={abrindoMaco || !nomeNovoMaco.trim()}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap"
            >
              <FolderPlus className="h-4 w-4" />
              <span>{abrindoMaco ? 'Abrindo...' : 'Abrir maço e ligar câmera'}</span>
            </button>
          </form>
        </section>
      )}

      {/* Exportar / Importar lista .txt compatível com o PC */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Transferência de bipagem (.txt)</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Formato compatível com o programa de computador para importar ou exportar maços bipados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              void onExportarTxt();
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 transition-colors whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-slate-600" />
            <span>Exportar lista (.txt)</span>
          </button>

          {cadastroAberto && (
            <>
              <input
                ref={importTxtRef}
                type="file"
                accept=".txt"
                onChange={handleImportFile}
                className="hidden"
                id="import-txt-input"
              />
              <label
                htmlFor="import-txt-input"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Upload className="h-4 w-4 text-slate-600" />
                <span>Importar lista (.txt)</span>
              </label>
            </>
          )}
        </div>
      </section>

      {/* Resultado da importação TXT */}
      {resultadoImportTxt && (
        <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2">
          <h3 className="text-sm font-bold text-slate-900">Resultado da importação (.txt)</h3>
          <p className="text-xs text-slate-700 tabular-nums">
            Novas: <strong>{resultadoImportTxt.novas}</strong> · Já cadastradas:{' '}
            <strong>{resultadoImportTxt.ja}</strong> · Não encontradas:{' '}
            <strong>{resultadoImportTxt.naoEncontradas.length}</strong> · Inválidas:{' '}
            <strong>{resultadoImportTxt.invalidas.length}</strong>
          </p>
          {resultadoImportTxt.macosImportados.length > 0 && (
            <p className="text-xs text-slate-600">
              Maços processados: <strong>{resultadoImportTxt.macosImportados.join(', ')}</strong>
            </p>
          )}
          {resultadoImportTxt.naoEncontradas.length > 0 && (
            <p className="text-xs text-red-700">
              Folhas não encontradas nos lotes: {resultadoImportTxt.naoEncontradas.slice(0, 30).join(', ')}
              {resultadoImportTxt.naoEncontradas.length > 30
                ? ` (+${resultadoImportTxt.naoEncontradas.length - 30})`
                : ''}
            </p>
          )}
        </section>
      )}

      {/* Lista de maços cadastrados */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Maços cadastrados ({macos.length})</h2>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              Total de folhas bipadas: {totalCadastradas}
              {semMaco > 0 ? ` · ${semMaco} sem maço` : ''}
            </p>
          </div>
        </div>

        {macos.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum maço criado ainda.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {macos.map((m) => (
              <div
                key={m.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-base font-bold text-slate-900">
                    <span>Maço {m.nome}</span>
                    <span className="text-xs font-medium text-slate-500">
                      · {m.fechadoEm ? 'Fechado' : 'Aberto'}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    {m.total} {m.total === 1 ? 'folha bipada' : 'folhas bipadas'} · Criado em{' '}
                    {m.criadoEm}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMacoInspecionadoId(m.id)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Checar folhas</span>
                  </button>

                  {cadastroAberto && m.fechadoEm && !macoAtual && (
                    <button
                      type="button"
                      onClick={() => onSolicitarReabrirMaco(m)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Reabrir</span>
                    </button>
                  )}

                  {cadastroAberto && m.total === 0 && (
                    <button
                      type="button"
                      onClick={() => onSolicitarApagarMaco(m)}
                      aria-label={`Apagar maço ${m.nome}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 px-3 py-2 text-xs font-semibold transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
