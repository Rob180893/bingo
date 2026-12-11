import { useEffect, useState } from 'react';
import { Check, ImagePlus, Lock, Trash2 } from 'lucide-react';
import type { Campanha } from '../types/bingo';
import { MAX_BOLAS, MIN_BOLAS, calcularFaixas } from '../lib/bingoLogic';

interface ConfigViewProps {
  camp: Campanha;
  locked: boolean;
  onSalvar: (
    qtdCartelas: number,
    premios: string[],
    imgEsq?: { dataUrl: string; name: string } | null,
    imgDir?: { dataUrl: string; name: string } | null,
    imgMarcaDagua?: { dataUrl: string; name: string } | null | 'remover',
    marcaDaguaOpacidade?: number,
    totalBolas?: number
  ) => Promise<void>;
  onSalvarManual?: (premios: string[], totalBolas: number) => Promise<void>;
}

function lerImagemDataUrl(file: File): Promise<{ dataUrl: string; name: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ dataUrl: String(reader.result), name: file.name });
    reader.onerror = () => reject(new Error('Falha ao ler imagem'));
    reader.readAsDataURL(file);
  });
}

export function ConfigView({ camp, locked, onSalvar, onSalvarManual }: ConfigViewProps) {
  const isManual = camp.tipo === 'manual';
  const [qtd, setQtd] = useState<string>(camp.qtdCartelas ? String(camp.qtdCartelas) : '2');
  const [totalBolas, setTotalBolas] = useState<string>(String(camp.totalBolas ?? 75));
  const [premios, setPremios] = useState<string>(camp.premiosImpressao.join('\n'));
  const [imgEsq, setImgEsq] = useState<{ dataUrl: string; name: string } | null>(null);
  const [imgDir, setImgDir] = useState<{ dataUrl: string; name: string } | null>(null);
  const [imgMarcaDagua, setImgMarcaDagua] = useState<
    { dataUrl: string; name: string } | null | 'remover'
  >(null);
  const [opacidade, setOpacidade] = useState<number>(
    Math.round((camp.marcaDaguaOpacidade ?? 0.12) * 100)
  );
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setQtd(camp.qtdCartelas ? String(camp.qtdCartelas) : '2');
    setTotalBolas(String(camp.totalBolas ?? 75));
    setPremios(camp.premiosImpressao.join('\n'));
    setImgEsq(null);
    setImgDir(null);
    setImgMarcaDagua(null);
    setOpacidade(Math.round((camp.marcaDaguaOpacidade ?? 0.12) * 100));
  }, [camp.id, camp.qtdCartelas, camp.totalBolas, camp.premiosImpressao, camp.marcaDaguaOpacidade]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked || salvando) return;
    setSalvando(true);
    try {
      const lista = premios
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (isManual && onSalvarManual) {
        await onSalvarManual(lista, Number(totalBolas));
      } else {
        await onSalvar(
          Number(qtd),
          lista,
          imgEsq,
          imgDir,
          imgMarcaDagua,
          opacidade / 100,
          Number(totalBolas)
        );
      }
    } finally {
      setSalvando(false);
    }
  };

  const bolasPreviewNum = Math.max(MIN_BOLAS, Math.min(MAX_BOLAS, Number(totalBolas) || 75));
  const faixasPreview = calcularFaixas(bolasPreviewNum);

  const previewEsq = imgEsq?.dataUrl ?? camp.imgEsqDataUrl;
  const previewDir = imgDir?.dataUrl ?? camp.imgDirDataUrl;
  const previewMarca =
    imgMarcaDagua === 'remover'
      ? null
      : imgMarcaDagua?.dataUrl ?? camp.imgMarcaDaguaDataUrl ?? null;

  return (
    <section className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 max-w-2xl">
      <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Configuração da campanha</h2>
          <p className="text-sm text-slate-500 mt-1">
            {isManual
              ? 'Defina a quantidade de bolas (30 a 75) e os prêmios deste bingo à mão.'
              : "Defina a quantidade de cartelas por folha, a ordem dos prêmios, a marca d'água e as imagens do canhoto."}
          </p>
        </div>
        {locked && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 shrink-0">
            <Lock className="h-3.5 w-3.5" />
            <span>Travada</span>
          </span>
        )}
      </div>

      {locked ? (
        <div className="mt-5 space-y-4 text-sm">
          <p className="text-slate-600">
            {camp.encerrada
              ? 'Campanha encerrada: disponível apenas para consulta.'
              : isManual
                ? 'O sorteio já foi iniciado, portanto a configuração deste bingo à mão está travada.'
                : 'Já existem lotes gerados nesta campanha, portanto o modelo das folhas está travado.'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            {!isManual && (
              <div>
                <span className="text-xs text-slate-500 block">Cartelas por folha</span>
                <span className="font-mono font-bold text-slate-900 text-base tabular-nums">
                  {camp.qtdCartelas ?? '—'}
                </span>
              </div>
            )}
            <div>
              <span className="text-xs text-slate-500 block">Quantidade de bolas</span>
              <span className="font-mono font-bold text-slate-900 text-base tabular-nums">
                1 a {camp.totalBolas ?? 75}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Prêmios configurados</span>
              <span className="font-medium text-slate-900">
                {camp.premiosImpressao.join(' · ') || '—'}
              </span>
            </div>
            {!isManual && (
              <div>
                <span className="text-xs text-slate-500 block">Marca d&apos;água das cartelas</span>
                <span className="font-medium text-slate-900">
                  {camp.imgMarcaDaguaDataUrl
                    ? `${camp.imgMarcaDaguaName ?? 'Ativa'} (${Math.round(
                        (camp.marcaDaguaOpacidade ?? 0.12) * 100
                      )}% opacidade)`
                    : 'Não configurada'}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div className={`grid grid-cols-1 ${isManual ? '' : 'sm:grid-cols-2'} gap-4`}>
            {!isManual && (
              <div>
                <label htmlFor="qtd-cartelas" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Cartelas por folha (1 a 50)
                </label>
                <input
                  id="qtd-cartelas"
                  type="number"
                  min={1}
                  max={50}
                  value={qtd}
                  onChange={(e) => setQtd(e.target.value)}
                  required
                  className="w-36 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            )}

            <div>
              <label htmlFor="total-bolas" className="block text-sm font-medium text-slate-700 mb-1.5">
                Quantidade de bolas (30 a 75)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="total-bolas"
                  type="number"
                  min={MIN_BOLAS}
                  max={MAX_BOLAS}
                  value={totalBolas}
                  onChange={(e) => setTotalBolas(e.target.value)}
                  required
                  className="w-24 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                {[30, 50, 60, 75].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTotalBolas(String(preset))}
                    className={`min-h-[44px] px-3 py-2 rounded-xl font-mono text-xs font-bold tabular-nums transition-colors ${
                      Number(totalBolas) === preset
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] font-mono text-slate-500 tabular-nums">
                {['B', 'I', 'N', 'G', 'O']
                  .map((l, idx) => `${l}:${faixasPreview[idx][0]}–${faixasPreview[idx][1]}`)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="premios-txt" className="block text-sm font-medium text-slate-700 mb-1.5">
              Prêmios (um por linha, na ordem dos sorteios)
            </label>
            <textarea
              id="premios-txt"
              rows={5}
              value={premios}
              onChange={(e) => setPremios(e.target.value)}
              placeholder={'1º Prêmio: R$ 500,00\n2º Prêmio: Bicicleta\n3º Prêmio: Moto 0km'}
              required
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {!isManual && (
            <>
              {/* Marca d'água exclusiva para a área das cartelas (acima da linha pontilhada) */}
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-3">
                <div>
                  <span className="block text-sm font-bold text-slate-800">
                    Marca d&apos;água na área das cartelas (opcional)
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Fica bem transparente atrás dos números e restrita somente à parte superior (acima da linha tracejada de corte, sem invadir o canhoto).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <ImagePlus className="h-4 w-4 text-slate-500" />
                    <span>{previewMarca ? 'Trocar marca d’água' : 'Escolher PNG/JPG'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setImgMarcaDagua(await lerImagemDataUrl(f));
                      }}
                    />
                  </label>

                  {previewMarca && (
                    <button
                      type="button"
                      onClick={() => setImgMarcaDagua('remover')}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  )}
                </div>

                {previewMarca && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 items-center">
                    <div className="sm:col-span-7 space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                        <label htmlFor="opacidade-marca">Intensidade da marca d&apos;água</label>
                        <span className="font-mono tabular-nums text-blue-700">{opacidade}%</span>
                      </div>
                      <input
                        id="opacidade-marca"
                        type="range"
                        min={5}
                        max={35}
                        step={1}
                        value={opacidade}
                        onChange={(e) => setOpacidade(Number(e.target.value))}
                        className="w-full accent-blue-700 cursor-pointer"
                      />
                      <p className="text-[11px] text-slate-500">
                        Recomendado entre 8% e 15% para manter total leitura dos números na impressão.
                      </p>
                    </div>

                    <div className="sm:col-span-5">
                      <div className="mx-auto w-36 rounded-lg border border-slate-300 bg-white p-2 shadow-xs">
                        <div className="relative h-28 flex flex-col items-center justify-center overflow-hidden rounded border border-slate-100">
                          <img
                            src={previewMarca}
                            alt="Prévia da marca d'água"
                            style={{ opacity: opacidade / 100 }}
                            className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                          />
                          <div className="relative z-10 text-center font-mono text-[9px] font-bold text-slate-900 leading-tight">
                            <div>000113 #01</div>
                            <div className="mt-1 bg-slate-900 text-white px-1 py-0.5 text-[7px] rounded-t-[2px]">
                              1º prêmio
                            </div>
                            <div className="grid grid-cols-5 gap-0.5 border border-slate-800 bg-transparent px-1 py-0.5">
                              <span>B</span><span>I</span><span>N</span><span>G</span><span>O</span>
                              <span>02</span><span>16</span><span>32</span><span>47</span><span>62</span>
                              <span>07</span><span>20</span><span>36</span><span>48</span><span>66</span>
                            </div>
                          </div>
                        </div>
                        <div className="my-1.5 border-t border-dashed border-slate-700" />
                        <div className="h-7 flex items-center justify-center text-[8px] font-mono text-slate-400">
                          Canhoto QR (sem marca)
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                  <span className="block text-xs font-semibold text-slate-700 mb-2">
                    Imagem esquerda do canhoto
                  </span>
                  <label className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <ImagePlus className="h-4 w-4 text-slate-500" />
                    <span>{previewEsq ? 'Trocar imagem' : 'Escolher PNG/JPG'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setImgEsq(await lerImagemDataUrl(f));
                      }}
                    />
                  </label>
                  {previewEsq && (
                    <img
                      src={previewEsq}
                      alt="Imagem esquerda do canhoto"
                      className="mt-2.5 h-14 w-auto rounded object-contain border border-slate-200 bg-white p-1"
                    />
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50">
                  <span className="block text-xs font-semibold text-slate-700 mb-2">
                    Imagem direita do canhoto
                  </span>
                  <label className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <ImagePlus className="h-4 w-4 text-slate-500" />
                    <span>{previewDir ? 'Trocar imagem' : 'Escolher PNG/JPG'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setImgDir(await lerImagemDataUrl(f));
                      }}
                    />
                  </label>
                  {previewDir && (
                    <img
                      src={previewDir}
                      alt="Imagem direita do canhoto"
                      className="mt-2.5 h-14 w-auto rounded object-contain border border-slate-200 bg-white p-1"
                    />
                  )}
                </div>
              </div>
            </>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={salvando}
              className="min-h-[46px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              <Check className="h-4 w-4" />
              <span>{salvando ? 'Salvando...' : 'Salvar configuração'}</span>
            </button>
            <p className="mt-2 text-xs text-slate-500">
              {isManual
                ? 'Você pode ajustar os prêmios e as bolas até iniciar o sorteio oficial.'
                : 'Depois que o primeiro lote for gerado, a configuração fica travada para manter a consistência da impressão.'}
            </p>
          </div>
        </form>
      )}
    </section>
  );
}
