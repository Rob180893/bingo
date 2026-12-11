import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Dices,
  Play,
  RotateCcw,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BingoSorteio,
  CadastroCampanha,
  Campanha,
  CartelaManual,
  Folha,
  Maco,
  VencedoraInfo,
} from '../types/bingo';
import {
  MAX_BOLAS,
  MIN_BOLAS,
  calcularFaixas,
  calcularSituacaoCartelasManuais,
  calcularSituacaoSorteio,
  letraDaBola,
} from '../lib/bingoLogic';
import { feedbackBingo, feedbackSucesso } from '../lib/audioFeedback';

interface SorteadorViewProps {
  camp: Campanha;
  bingo: BingoSorteio | null;
  cadastros: CadastroCampanha[];
  cartelasManuais?: CartelaManual[];
  folhasMap: Map<string, Folha>;
  cadastrosMap: Map<string, CadastroCampanha>;
  macosMap: Map<number, Maco>;
  somAtivo: boolean;
  onToggleSom: () => void;
  onRegistrarBola: (numero: number) => Promise<void>;
  onRemoverBola: (numero: number) => Promise<void>;
  onSolicitarZerarProximoPremio: () => void;
  onIrParaSorteio: () => void;
}

interface AlertaVencedora {
  bola: number;
  vencedorasInfo: VencedoraInfo[];
}

function falarNumeroEmVozAlta(numero: number, totalBolas: number) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const letra = letraDaBola(numero, totalBolas);
    const frase = letra ? `Letra ${letra}, ${numero}` : `Número ${numero}`;
    const utter = new SpeechSynthesisUtterance(frase);
    utter.lang = 'pt-BR';
    utter.rate = 0.98;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignora se síntese de voz não estiver disponível
  }
}

export function SorteadorView({
  camp,
  bingo,
  cadastros,
  cartelasManuais = [],
  folhasMap,
  cadastrosMap,
  macosMap,
  somAtivo,
  onToggleSom,
  onRegistrarBola,
  onRemoverBola,
  onSolicitarZerarProximoPremio,
  onIrParaSorteio,
}: SorteadorViewProps) {
  const isManual = camp.tipo === 'manual';
  const [vozAtiva, setVozAtiva] = useState(false);
  const [sorteando, setSorteando] = useState(false);
  const [numeroAnimado, setNumeroAnimado] = useState<number | null>(null);
  const [forcarSeparado, setForcarSeparado] = useState(false);
  const [alertaVencedora, setAlertaVencedora] = useState<AlertaVencedora | null>(null);

  // Estado local (quando não vinculado a um sorteio oficial salvo)
  const [totalBolasSeparado, setTotalBolasSeparado] = useState<number>(camp.totalBolas ?? 75);
  const [bolasLocais, setBolasLocais] = useState<number[]>([]);
  const timerRef = useRef<number | null>(null);

  const cadastrosValidosNumeros = useMemo(
    () =>
      isManual
        ? cartelasManuais.map((c) => c.codigo)
        : cadastros.filter((c) => folhasMap.has(c.numero)).map((c) => c.numero),
    [isManual, cartelasManuais, cadastros, folhasMap]
  );

  useEffect(() => {
    setTotalBolasSeparado(camp.totalBolas ?? 75);
    setForcarSeparado(false);
    setAlertaVencedora(null);
  }, [camp.id, camp.totalBolas]);

  useEffect(() => {
    if (cadastrosValidosNumeros.length === 0) {
      setForcarSeparado(false);
    }
  }, [cadastrosValidosNumeros.length]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, []);

  const modoOficial = Boolean(bingo && !camp.encerrada);
  const temFolhasCadastradas = !modoOficial && !camp.encerrada && cadastrosValidosNumeros.length > 0;
  const modoConjunto = temFolhasCadastradas && !forcarSeparado;
  const conferindoCartelas = modoOficial || modoConjunto;

  const totalBolas = modoOficial
    ? bingo!.totalBolas ?? camp.totalBolas ?? 75
    : modoConjunto
      ? camp.totalBolas ?? 75
      : totalBolasSeparado;

  const sorteadas = modoOficial ? bingo!.bolas : bolasLocais;
  const sorteadasSet = useMemo(() => new Set(sorteadas), [sorteadas]);
  const terminouPremios = modoOficial && bingo!.sorteioAtual >= bingo!.premios.length;

  const disponiveis = useMemo(() => {
    const arr: number[] = [];
    for (let i = 1; i <= totalBolas; i++) {
      if (!sorteadasSet.has(i)) arr.push(i);
    }
    return arr;
  }, [totalBolas, sorteadasSet]);

  const ultimo = useMemo(() => {
    if (modoOficial && bingo) {
      if (bingo.ultimaBola !== null && sorteadasSet.has(bingo.ultimaBola)) {
        return bingo.ultimaBola;
      }
      return sorteadas.length > 0 ? sorteadas[sorteadas.length - 1] : null;
    }
    return sorteadas.length > 0 ? sorteadas[sorteadas.length - 1] : null;
  }, [modoOficial, bingo, sorteadas, sorteadasSet]);

  const bolaExibida = sorteando ? numeroAnimado : ultimo;
  const letraExibida = bolaExibida !== null ? letraDaBola(bolaExibida, totalBolas) : '';

  const cadastrosAlvo = useMemo(() => {
    if (modoOficial && bingo) return bingo.cadastros;
    if (modoConjunto) return cadastrosValidosNumeros;
    return [];
  }, [modoOficial, bingo, modoConjunto, cadastrosValidosNumeros]);

  const cartelasManuaisAlvo = useMemo(() => {
    if (!isManual) return [];
    const set = new Set(cadastrosAlvo);
    return cartelasManuais.filter((c) => set.has(c.codigo));
  }, [isManual, cadastrosAlvo, cartelasManuais]);

  const situacao = useMemo(() => {
    if (!conferindoCartelas) return null;
    if (isManual) {
      return calcularSituacaoCartelasManuais(cartelasManuaisAlvo, sorteadas);
    }
    return calcularSituacaoSorteio(
      cadastrosAlvo,
      folhasMap,
      cadastrosMap,
      macosMap,
      sorteadas
    );
  }, [
    conferindoCartelas,
    isManual,
    cartelasManuaisAlvo,
    cadastrosAlvo,
    folhasMap,
    cadastrosMap,
    macosMap,
    sorteadas,
  ]);

  const faixas = useMemo(() => calcularFaixas(totalBolas), [totalBolas]);
  const maxLinhas = useMemo(
    () => Math.max(...faixas.map(([ini, fim]) => fim - ini + 1)),
    [faixas]
  );

  const finalizarSorteioBola = async (escolhida: number) => {
    const bolasDepois = [...sorteadas, escolhida];

    let gerouNovaVencedora = false;
    let vencedorasInfoDepois: VencedoraInfo[] = [];

    if (conferindoCartelas) {
      const sitAntes = isManual
        ? calcularSituacaoCartelasManuais(cartelasManuaisAlvo, sorteadas)
        : calcularSituacaoSorteio(
            cadastrosAlvo,
            folhasMap,
            cadastrosMap,
            macosMap,
            sorteadas
          );
      const sitDepois = isManual
        ? calcularSituacaoCartelasManuais(cartelasManuaisAlvo, bolasDepois)
        : calcularSituacaoSorteio(
            cadastrosAlvo,
            folhasMap,
            cadastrosMap,
            macosMap,
            bolasDepois
          );
      vencedorasInfoDepois = sitDepois.vencedorasInfo;
      const antesSet = new Set(sitAntes.vencedoras);
      gerouNovaVencedora = sitDepois.vencedoras.some((n) => !antesSet.has(n));
    }

    if (modoOficial) {
      await onRegistrarBola(escolhida);
    } else {
      setBolasLocais(bolasDepois);
    }

    if (gerouNovaVencedora && vencedorasInfoDepois.length > 0) {
      feedbackBingo(somAtivo);
      setAlertaVencedora({
        bola: escolhida,
        vencedorasInfo: vencedorasInfoDepois,
      });
    } else {
      feedbackSucesso(somAtivo);
    }

    if (vozAtiva) {
      falarNumeroEmVozAlta(escolhida, totalBolas);
    }
  };

  const handleSortearProxima = () => {
    if (sorteando || disponiveis.length === 0 || terminouPremios) return;

    let idx = Math.floor(Math.random() * disponiveis.length);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      idx = buf[0] % disponiveis.length;
    }
    const escolhida = disponiveis[idx];

    const reduzido =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduzido) {
      void finalizarSorteioBola(escolhida);
      return;
    }

    setSorteando(true);
    let passos = 0;
    timerRef.current = window.setInterval(() => {
      const preview = disponiveis[Math.floor(Math.random() * disponiveis.length)];
      setNumeroAnimado(preview);
      passos += 1;
      if (passos >= 8) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setSorteando(false);
        void finalizarSorteioBola(escolhida);
      }
    }, 65);
  };

  const handleDesfazerUltima = async () => {
    if (sorteadas.length === 0 || sorteando) return;
    const ult = sorteadas[sorteadas.length - 1];
    setAlertaVencedora(null);
    if (modoOficial) {
      await onRemoverBola(ult);
    } else {
      setBolasLocais((prev) => prev.slice(0, -1));
    }
  };

  const handleReiniciarLocal = () => {
    setBolasLocais([]);
    setNumeroAnimado(null);
    setAlertaVencedora(null);
  };

  const alterarBolasSeparado = (novoTotal: number) => {
    const clamped = Math.max(MIN_BOLAS, Math.min(MAX_BOLAS, Math.round(novoTotal)));
    setTotalBolasSeparado(clamped);
    setBolasLocais((prev) => prev.filter((b) => b <= clamped));
  };

  const alternarModoConjunto = (separado: boolean) => {
    setForcarSeparado(separado);
    setAlertaVencedora(null);
    if (!separado) {
      const maxCamp = camp.totalBolas ?? 75;
      setBolasLocais((prev) => prev.filter((b) => b <= maxCamp));
    }
  };

  return (
    <>
      <div className="space-y-5">
        {/* Banner imediato de vencedora no topo */}
        {situacao && situacao.vencedoras.length > 0 && (
          <section
            role="status"
            className="rounded-2xl bg-emerald-600 text-white p-4 sm:p-5 shadow-md space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Trophy className="h-6 w-6 shrink-0" />
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold leading-tight">
                    BINGO! {situacao.vencedoras.length}{' '}
                    {isManual
                      ? situacao.vencedoras.length === 1
                        ? 'cartela ganhadora encontrada!'
                        : 'cartelas ganhadoras encontradas!'
                      : situacao.vencedoras.length === 1
                        ? 'folha ganhadora encontrada!'
                        : 'folhas ganhadoras encontradas!'}
                  </h2>
                  <p className="text-xs text-emerald-100 mt-0.5 tabular-nums">
                    {situacao.vencedorasInfo
                      .map((v) => (v.nomePessoa ? `${v.nomePessoa} (${v.numero})` : `Folha ${v.numero}`))
                      .join(', ')}
                  </p>
                </div>
              </div>
              {modoOficial && !terminouPremios && (
                <button
                  type="button"
                  onClick={onSolicitarZerarProximoPremio}
                  className="min-h-[40px] rounded-xl bg-white text-emerald-900 hover:bg-emerald-50 px-3.5 py-2 text-xs font-bold transition-colors"
                >
                  Zerar e próximo prêmio
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {situacao.vencedorasInfo.map((v) => (
                <div
                  key={v.numero}
                  className="rounded-xl bg-white text-slate-900 p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold tabular-nums">
                      {v.nomePessoa ? (
                        <>
                          {v.nomePessoa}{' '}
                          <span className="font-mono text-xs text-slate-500">({v.numero})</span>
                        </>
                      ) : (
                        <span className="font-mono">Folha {v.numero}</span>
                      )}
                    </span>
                    {!v.numeros && (
                      <span className="text-xs font-medium text-slate-600 tabular-nums">
                        {v.macoNome
                          ? `Maço ${v.macoNome} (${v.macoOrdem ?? '-'}º canhoto)`
                          : 'Sem maço'}
                        {v.lote !== null ? ` · Lote #${String(v.lote).padStart(2, '0')}` : ''}
                      </span>
                    )}
                  </div>
                  {v.numeros ? (
                    <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[11px]">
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
                    <div className="mt-1.5 font-mono text-[11px] text-slate-600 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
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
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Coluna principal do Sorteador */}
          <div className="lg:col-span-7 space-y-5">
            <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <span className="text-xs font-semibold text-blue-700">
                    {modoOficial
                      ? terminouPremios
                        ? 'Sorteio oficial concluído'
                        : `Sorteio oficial · ${bingo!.sorteioAtual + 1} de ${bingo!.premios.length}`
                      : modoConjunto
                        ? `Modo conjunto · Conferindo ${cadastrosValidosNumeros.length} folha(s)`
                        : 'Sorteador separado (avulso)'}
                  </span>
                  <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                    {modoOficial
                      ? terminouPremios
                        ? 'Todos os prêmios foram sorteados'
                        : bingo!.premios[bingo!.sorteioAtual]
                      : `Globo de ${totalBolas} bolas`}
                  </h2>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleSom}
                    aria-label={somAtivo ? 'Silenciar som' : 'Ativar som'}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      somAtivo
                        ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                        : 'border-slate-200 bg-slate-100 text-slate-500'
                    }`}
                  >
                    {somAtivo ? <Volume2 className="h-4 w-4 text-emerald-600" /> : <VolumeX className="h-4 w-4" />}
                    <span>Som</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVozAtiva((v) => !v)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      vozAtiva
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{vozAtiva ? 'Voz ativa' : 'Falar bola'}</span>
                  </button>
                </div>
              </div>

              {/* Alternância Conjunto vs Separado quando há folhas cadastradas (antes do sorteio oficial) */}
              {temFolhasCadastradas && (
                <div className="mt-4 pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <span className="text-xs font-medium text-slate-600">
                    Modo do sorteador:
                  </span>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => alternarModoConjunto(false)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        !forcarSeparado
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Conjunto ({cadastrosValidosNumeros.length}{' '}
                      {isManual ? 'cartelas' : 'folhas'})
                    </button>
                    <button
                      type="button"
                      onClick={() => alternarModoConjunto(true)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        forcarSeparado
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Separado (avulso)
                    </button>
                  </div>
                </div>
              )}

              {/* Seletor de bolas (30 a 75) somente no modo separado */}
              {!modoOficial && !modoConjunto && (
                <div className="mt-4 pb-4 border-b border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="bolas-avulso" className="text-xs font-semibold text-slate-600">
                      Quantidade de bolas no globo (30 a 75)
                    </label>
                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      1 a {totalBolas}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[30, 50, 60, 75].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => alterarBolasSeparado(preset)}
                        className={`min-h-[40px] px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold tabular-nums transition-colors ${
                          totalBolas === preset
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <input
                      id="bolas-avulso"
                      type="number"
                      min={MIN_BOLAS}
                      max={MAX_BOLAS}
                      value={totalBolas}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) alterarBolasSeparado(v);
                      }}
                      className="w-20 min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5 font-mono text-sm font-bold tabular-nums text-slate-900"
                    />
                  </div>
                </div>
              )}

              {/* Visor gigante da bola sorteada */}
              <div className="py-6 flex flex-col items-center justify-center">
                <div
                  className={`h-36 w-36 sm:h-40 sm:w-40 rounded-full border-4 flex flex-col items-center justify-center transition-transform duration-150 ${
                    sorteando
                      ? 'border-blue-600 bg-blue-50 scale-105'
                      : bolaExibida !== null
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  {bolaExibida !== null ? (
                    <>
                      <span
                        className={`font-display text-sm font-bold tracking-widest ${
                          sorteando ? 'text-blue-700' : 'text-blue-300'
                        }`}
                      >
                        {letraExibida}
                      </span>
                      <span
                        className={`font-mono text-5xl sm:text-6xl font-bold tabular-nums leading-none mt-1 ${
                          sorteando ? 'text-slate-900' : 'text-white'
                        }`}
                      >
                        {String(bolaExibida).padStart(2, '0')}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-center px-4">
                      Pronto para sortear
                    </span>
                  )}
                </div>

                <p className="mt-3 text-xs font-medium text-slate-500 tabular-nums">
                  Sorteadas: <strong className="text-slate-900">{sorteadas.length}</strong> de{' '}
                  {totalBolas} · Restam <strong className="text-slate-900">{disponiveis.length}</strong>
                </p>
              </div>

              {/* Botões principais */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={sorteando || disponiveis.length === 0 || terminouPremios}
                  onClick={handleSortearProxima}
                  className="min-h-[52px] w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-3 text-base font-bold text-white transition-colors"
                >
                  <Dices className="h-5 w-5" />
                  <span>
                    {sorteando
                      ? 'Sorteando...'
                      : disponiveis.length === 0
                        ? 'Todas as bolas sorteadas'
                        : 'Sortear próxima bola'}
                  </span>
                </button>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sorteadas.length === 0 || sorteando}
                    onClick={() => {
                      void handleDesfazerUltima();
                    }}
                    className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition-colors"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Desfazer última</span>
                  </button>

                  {modoOficial ? (
                    !terminouPremios && (
                      <button
                        type="button"
                        onClick={onSolicitarZerarProximoPremio}
                        className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                      >
                        <span>Zerar e próximo prêmio</span>
                      </button>
                    )
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={sorteadas.length === 0 || sorteando}
                        onClick={handleReiniciarLocal}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-red-700 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                        <span>Reiniciar</span>
                      </button>
                      {!camp.encerrada && cadastrosValidosNumeros.length > 0 && (
                        <button
                          type="button"
                          onClick={onIrParaSorteio}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors"
                        >
                          <Play className="h-4 w-4" />
                          <span>Abrir sorteio oficial</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Conferência automática em tempo real (modo oficial ou modo conjunto com folhas cadastradas) */}
            {conferindoCartelas && situacao && (
              <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-bold text-slate-900">Conferência automática</h3>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {situacao.totalAtivas} {situacao.totalAtivas === 1 ? 'folha ativa' : 'folhas ativas'}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2 text-center">
                  {[5, 4, 3, 2, 1].map((n) => (
                    <div key={n} className="rounded-xl bg-slate-50 border border-slate-200 py-2 px-1">
                      <span className="text-[11px] text-slate-500 block">Falta {n}</span>
                      <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {situacao.faltam[n]}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Histórico na ordem em que saíram */}
            {sorteadas.length > 0 && (
              <section className="rounded-2xl bg-white border border-slate-200 p-5">
                <h3 className="text-sm font-bold text-slate-900 mb-3">
                  Ordem das bolas sorteadas (mais recente primeiro)
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {[...sorteadas].reverse().map((num, idx) => (
                    <span
                      key={num}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                        idx === 0
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 text-slate-800 border border-slate-200'
                      }`}
                    >
                      <span>{letraDaBola(num, totalBolas)}</span>
                      <span>{String(num).padStart(2, '0')}</span>
                    </span>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Painel completo 1..N (30 a 75 bolas) */}
          <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 tabular-nums">
                Painel 1–{totalBolas}
              </h3>
              <span className="text-xs text-slate-500">
                {modoOficial
                  ? 'Sincronizado com o sorteio'
                  : modoConjunto
                    ? 'Conferindo folhas cadastradas'
                    : 'Modo separado'}
              </span>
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
                    return <div key={`vazio_${colIdx}_${rowIdx}`} className="min-h-[38px]" />;
                  }
                  const marcada = sorteadasSet.has(num);
                  const eUltima = num === ultimo;
                  return (
                    <div
                      key={num}
                      className={`min-h-[38px] flex items-center justify-center rounded-lg font-mono text-sm font-bold tabular-nums ${
                        eUltima
                          ? 'bg-blue-700 text-white ring-2 ring-blue-300'
                          : marcada
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-50 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {num}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Aviso imediato na tela quando uma folha ganha */}
      {alertaVencedora && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="titulo-vencedora"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-emerald-300 shadow-2xl overflow-hidden">
            <div className="bg-emerald-600 text-white px-5 py-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-7 w-7 shrink-0" />
                <div>
                  <h3 id="titulo-vencedora" className="text-lg font-extrabold leading-tight">
                    BINGO! Temos folha ganhadora!
                  </h3>
                  <p className="text-xs text-emerald-100 mt-0.5 tabular-nums">
                    Bola sorteada: {letraDaBola(alertaVencedora.bola, totalBolas)}{' '}
                    {String(alertaVencedora.bola).padStart(2, '0')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAlertaVencedora(null)}
                aria-label="Fechar aviso de ganhadora"
                className="min-h-[36px] min-w-[36px] rounded-lg hover:bg-white/15 flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 max-h-[60vh] overflow-y-auto">
              {alertaVencedora.vencedorasInfo.map((v) => (
                <div
                  key={v.numero}
                  className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-bold text-slate-900 tabular-nums">
                      {v.nomePessoa ? (
                        <>
                          {v.nomePessoa}{' '}
                          <span className="font-mono text-xs text-slate-600">({v.numero})</span>
                        </>
                      ) : (
                        <span className="font-mono">Folha {v.numero}</span>
                      )}
                    </span>
                    {!v.numeros && (
                      <span className="text-xs font-semibold text-emerald-900 tabular-nums">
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
                          <strong className="text-slate-900">{letra}:</strong>{' '}
                          {v.colunas[idx].join(' ')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="px-5 py-4 bg-slate-50 border-t border-slate-100 flex flex-wrap justify-end gap-2.5">
              {modoOficial && !terminouPremios && (
                <button
                  type="button"
                  onClick={() => {
                    setAlertaVencedora(null);
                    onSolicitarZerarProximoPremio();
                  }}
                  className="min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-sm font-semibold text-white transition-colors"
                >
                  Zerar e próximo prêmio
                </button>
              )}
              <button
                type="button"
                onClick={() => setAlertaVencedora(null)}
                className="min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-sm font-semibold text-white transition-colors"
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
