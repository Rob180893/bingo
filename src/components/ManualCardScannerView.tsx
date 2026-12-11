import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Edit3,
  Flashlight,
  ImagePlus,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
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

interface ResultadoLeituraIA {
  nomePessoa: string;
  numeros: number[];
  duvidosos: string[];
  observacao: string;
  fotoPreviewDataUrl: string | null;
}

function redimensionarParaEnvio(
  source: HTMLVideoElement | HTMLImageElement,
  srcWidth: number,
  srcHeight: number,
  maxDim: number,
  quality: number
): string {
  const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Falha ao preparar imagem');
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

function carregarImagemElemento(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada'));
    img.src = dataUrl;
  });
}

const CHAVE_GEMINI_KEY = 'bingo_gemini_key';
const MODELO_GEMINI_KEY = 'bingo_gemini_model';
const MODELO_GEMINI_PADRAO = 'gemini-4-hydrogen';

function obterChaveGemini(): string {
  try {
    return (localStorage.getItem(CHAVE_GEMINI_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

function obterModeloGemini(): string {
  try {
    return (localStorage.getItem(MODELO_GEMINI_KEY) ?? '').trim() || MODELO_GEMINI_PADRAO;
  } catch {
    return MODELO_GEMINI_PADRAO;
  }
}

async function lerCartelaComGemini(
  imageDataUrl: string,
  totalBolas: number,
  chave: string
): Promise<{ nomePessoa: string; numeros: number[]; duvidosos: string[]; observacao: string }> {
  const modelo = obterModeloGemini();
  const base64 = imageDataUrl.includes(',') ? imageDataUrl.split(',')[1] : imageDataUrl;
  const prompt = [
    'Analise a foto desta cartela de bingo feita à mão.',
    '1) Identifique o nome da pessoa escrito em qualquer lugar da folha. Se não houver nome visível, retorne "".',
    `2) Identifique TODOS os números manuscritos (entre 1 e ${totalBolas}), em qualquer posição ou ordem. Ignore letras de cabeçalho (B, I, N, G, O), datas, valores em R$ e marcas de espaço livre.`,
    '3) Se algum número estiver borrado ou ambíguo (ex.: 6 vs 9, 1 vs 7), inclua uma nota curta em português em "duvidosos".',
  ].join('\n');

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chave },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'Você é um leitor óptico especializado em cartelas de bingo manuscritas em português. Extraia com máxima precisão o nome do participante e todos os números da cartela, sem inventar números que não estejam claramente visíveis.',
            },
          ],
        },
        contents: [
          { parts: [{ inlineData: { mimeType: 'image/jpeg', data: base64 } }, { text: prompt }] },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              nomePessoa: { type: 'STRING' },
              numeros: { type: 'ARRAY', items: { type: 'INTEGER' } },
              duvidosos: { type: 'ARRAY', items: { type: 'STRING' } },
              observacao: { type: 'STRING' },
            },
            required: ['nomePessoa', 'numeros', 'duvidosos', 'observacao'],
          },
        },
      }),
    }
  );

  const json = await resp.json().catch(() => null);
  if (!resp.ok) {
    if (resp.status === 429) {
      throw new Error('Limite gratuito de leituras atingido. Aguarde um minuto e tente de novo.');
    }
    if (resp.status === 400 || resp.status === 403) {
      throw new Error('Chave do Gemini inválida ou sem permissão. Confira a chave nas configurações de leitura por IA.');
    }
    if (resp.status === 404) {
      throw new Error(`Modelo "${modelo}" não encontrado. Altere o nome do modelo nas configurações de leitura por IA.`);
    }
    throw new Error(json?.error?.message || 'Erro ao ler a cartela.');
  }

  let parsed: { nomePessoa?: unknown; numeros?: unknown; duvidosos?: unknown; observacao?: unknown };
  try {
    parsed = JSON.parse(json.candidates[0].content.parts[0].text);
  } catch {
    throw new Error('Não foi possível interpretar a leitura. Tente fotografar de novo com boa iluminação.');
  }

  const set = new Set<number>();
  if (Array.isArray(parsed.numeros)) {
    for (const item of parsed.numeros) {
      const n = Number(item);
      if (Number.isInteger(n) && n >= 1 && n <= totalBolas) set.add(n);
    }
  }
  return {
    nomePessoa: typeof parsed.nomePessoa === 'string' ? parsed.nomePessoa.trim() : '',
    numeros: Array.from(set).sort((a, b) => a - b),
    duvidosos: Array.isArray(parsed.duvidosos)
      ? parsed.duvidosos.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
      : [],
    observacao: typeof parsed.observacao === 'string' ? parsed.observacao.trim() : '',
  };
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

  // Câmera
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraErro, setCameraErro] = useState<string | null>(null);
  const [cameraPronta, setCameraPronta] = useState(false);
  const [torchDisponivel, setTorchDisponivel] = useState(false);
  const [torchAtivo, setTorchAtivo] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraIdx, setCameraIdx] = useState(0);

  // Leitura e revisão
  const [lendoIA, setLendoIA] = useState(false);
  const [erroLeitura, setErroLeitura] = useState<string | null>(null);
  const [revisao, setRevisao] = useState<ResultadoLeituraIA | null>(null);
  const [novoNumeroInput, setNovoNumeroInput] = useState('');
  const [chaveInput, setChaveInput] = useState<string>(() => obterChaveGemini());
  const [modeloInput, setModeloInput] = useState<string>(() => obterModeloGemini());
  const [configSalva, setConfigSalva] = useState(false);

  const salvarConfigIA = () => {
    try {
      localStorage.setItem(CHAVE_GEMINI_KEY, chaveInput.trim());
      localStorage.setItem(MODELO_GEMINI_KEY, modeloInput.trim() || MODELO_GEMINI_PADRAO);
      setConfigSalva(true);
      setErroLeitura(null);
      window.setTimeout(() => setConfigSalva(false), 2500);
    } catch {
      setErroLeitura('Não foi possível salvar a chave neste aparelho.');
    }
  };
  const [salvando, setSalvando] = useState(false);

  // Busca, edição e visualização de foto
  const [busca, setBusca] = useState('');
  const [fotoModal, setFotoModal] = useState<CartelaManual | null>(null);
  const [editando, setEditando] = useState<CartelaManual | null>(null);
  const [editNumeroInput, setEditNumeroInput] = useState('');

  const pararCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraPronta(false);
    setTorchAtivo(false);
    setTorchDisponivel(false);
  }, []);

  const iniciarCamera = useCallback(
    async (deviceId?: string) => {
      if (!cadastroAberto) return;
      pararCamera();
      setCameraErro(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraErro('Câmera não disponível neste navegador. Use a opção de escolher foto abaixo.');
        return;
      }

      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        if (track && track.getCapabilities) {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchDisponivel(Boolean(caps.torch));
        }

        if (navigator.mediaDevices.enumerateDevices) {
          const devs = await navigator.mediaDevices.enumerateDevices();
          const videoDevs = devs.filter((d) => d.kind === 'videoinput');
          setCameras(videoDevs);
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraPronta(true);
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraErro('Permissão da câmera negada. Libere a câmera ou envie uma foto da galeria.');
        } else {
          setCameraErro('Não foi possível iniciar a câmera. Você pode enviar uma foto abaixo.');
        }
      }
    },
    [cadastroAberto, pararCamera]
  );

  useEffect(() => {
    if (cadastroAberto && !revisao) {
      const selectedDevice = cameras[cameraIdx]?.deviceId;
      void iniciarCamera(selectedDevice);
    } else {
      pararCamera();
    }
    return () => {
      pararCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadastroAberto, revisao, cameraIdx]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchAtivo;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchAtivo(next);
    } catch {
      // Ignora se lanterna não suportada
    }
  };

  const resolverUrlApi = (caminho: string): string => {
    const base = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
    if (Capacitor.isNativePlatform()) {
      return base ? `${base}${caminho}` : caminho;
    }
    return caminho;
  };

  const enviarParaLeituraIA = async (imageDataUrl: string, thumbDataUrl: string) => {
    setLendoIA(true);
    setErroLeitura(null);
    try {
      const chave = obterChaveGemini();
      if (chave) {
        const data = await lerCartelaComGemini(imageDataUrl, totalBolas, chave);
        setRevisao({ ...data, fotoPreviewDataUrl: thumbDataUrl });
        setNovoNumeroInput('');
        return;
      }

      const url = resolverUrlApi('/api/ler-cartela-mao');
      if (Capacitor.isNativePlatform() && url.startsWith('/')) {
        throw new Error(
          'Para ler cartelas à mão, cole sua chave gratuita do Gemini em "Configurar leitura por IA" (abaixo do botão de captura).'
        );
      }

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: imageDataUrl,
          mimeType: 'image/jpeg',
          totalBolas,
        }),
      });

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          Capacitor.isNativePlatform()
            ? 'O servidor de leitura por IA não respondeu em JSON. Verifique se o app está publicado no AI Studio (botão Publish) e acessível sem login.'
            : 'Resposta inválida do servidor de leitura.'
        );
      }

      const data = (await resp.json()) as {
        error?: string;
        nomePessoa?: string;
        numeros?: number[];
        duvidosos?: string[];
        observacao?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Erro ao interpretar a cartela');
      }
      setRevisao({
        nomePessoa: data.nomePessoa ?? '',
        numeros: data.numeros ?? [],
        duvidosos: data.duvidosos ?? [],
        observacao: data.observacao ?? '',
        fotoPreviewDataUrl: thumbDataUrl,
      });
      setNovoNumeroInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao interpretar a cartela pela câmera.';
      if (msg === 'Failed to fetch' || msg.includes('NetworkError')) {
        setErroLeitura(
          'Sem conexão com a leitura por IA. Verifique sua internet e a chave do Gemini.'
        );
      } else {
        setErroLeitura(msg);
      }
    } finally {
      setLendoIA(false);
    }
  };

  const handleCapturarCamera = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || lendoIA) return;
    const imageParaIA = redimensionarParaEnvio(
      video,
      video.videoWidth,
      video.videoHeight,
      1400,
      0.85
    );
    const thumb = redimensionarParaEnvio(
      video,
      video.videoWidth,
      video.videoHeight,
      640,
      0.65
    );
    await enviarParaLeituraIA(imageParaIA, thumb);
  };

  const handleUploadFoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo'));
        reader.readAsDataURL(file);
      });
      const img = await carregarImagemElemento(rawUrl);
      const imageParaIA = redimensionarParaEnvio(
        img,
        img.naturalWidth,
        img.naturalHeight,
        1400,
        0.85
      );
      const thumb = redimensionarParaEnvio(
        img,
        img.naturalWidth,
        img.naturalHeight,
        640,
        0.65
      );
      await enviarParaLeituraIA(imageParaIA, thumb);
    } catch (err) {
      setErroLeitura(err instanceof Error ? err.message : 'Erro ao processar foto');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAdicionarNumeroRevisao = (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisao) return;
    const nums = novoNumeroInput
      .split(/[\s,;.-]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= totalBolas);
    if (nums.length === 0) return;
    const unidos = Array.from(new Set([...revisao.numeros, ...nums])).sort((a, b) => a - b);
    setRevisao({ ...revisao, numeros: unidos });
    setNovoNumeroInput('');
  };

  const handleSalvarRevisao = async () => {
    if (!revisao || revisao.numeros.length === 0 || salvando) return;
    setSalvando(true);
    try {
      await onSalvarCartela(revisao.nomePessoa, revisao.numeros, revisao.fotoPreviewDataUrl);
      setRevisao(null);
      setErroLeitura(null);
    } finally {
      setSalvando(false);
    }
  };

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
      ) : revisao ? (
        /* Painel de revisão rápida após a leitura da câmera */
        <section className="rounded-2xl bg-white border border-blue-200 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Leitura concluída · Confira antes de salvar</span>
              </span>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                Revisar cartela feita à mão
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setRevisao(null)}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <X className="h-4 w-4" />
              <span>Descartar</span>
            </button>
          </div>

          {revisao.duvidosos.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Atenção — confira estes números na foto:</span>
              </p>
              <ul className="list-disc list-inside space-y-0.5 pl-1">
                {revisao.duvidosos.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {revisao.fotoPreviewDataUrl && (
              <div className="lg:col-span-5">
                <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Foto capturada
                </span>
                <img
                  src={revisao.fotoPreviewDataUrl}
                  alt="Cartela fotografada"
                  className="w-full max-h-72 object-contain rounded-xl border border-slate-200 bg-slate-950"
                />
              </div>
            )}

            <div className={`${revisao.fotoPreviewDataUrl ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
              <div>
                <label htmlFor="nome-pessoa-revisao" className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Nome da pessoa (lido de qualquer lugar da cartela)
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="nome-pessoa-revisao"
                    type="text"
                    value={revisao.nomePessoa}
                    onChange={(e) => setRevisao({ ...revisao, nomePessoa: e.target.value })}
                    placeholder="Ex: Maria Silva (ou deixe em branco para usar código)"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2 text-base text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-600">
                    Números identificados ({revisao.numeros.length}) — toque para remover
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    Faixa 1 a {totalBolas}
                  </span>
                </div>

                {revisao.numeros.length === 0 ? (
                  <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
                    Nenhum número válido foi identificado. Adicione os números abaixo ou fotografe novamente.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {revisao.numeros.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          setRevisao({
                            ...revisao,
                            numeros: revisao.numeros.filter((x) => x !== n),
                          })
                        }
                        title={`Remover número ${n}`}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-red-700 text-white px-2.5 py-1 font-mono text-sm font-bold tabular-nums transition-colors"
                      >
                        <span>{String(n).padStart(2, '0')}</span>
                        <X className="h-3.5 w-3.5 opacity-75" />
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAdicionarNumeroRevisao} className="mt-3 flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={novoNumeroInput}
                    onChange={(e) => setNovoNumeroInput(e.target.value)}
                    placeholder={`Adicionar número(s) ex: 12 45`}
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    type="submit"
                    disabled={!novoNumeroInput.trim()}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-slate-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Adicionar</span>
                  </button>
                </form>
              </div>

              <div className="pt-2 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={salvando || revisao.numeros.length === 0}
                  onClick={() => {
                    void handleSalvarRevisao();
                  }}
                  className="min-h-[48px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-5 py-2.5 text-sm font-bold text-white transition-colors"
                >
                  <Check className="h-4 w-4" />
                  <span>{salvando ? 'Salvando...' : 'Salvar cartela no bingo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRevisao(null)}
                  className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700"
                >
                  <span>Tirar outra foto</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* Câmera embutida + captura */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-2xl bg-slate-950 text-white overflow-hidden border border-slate-800">
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
                  <Camera className="h-4 w-4 text-blue-400" />
                  <span>
                    {lendoIA
                      ? 'Interpretando nome e números...'
                      : cameraPronta
                        ? 'Enquadre toda a cartela feita à mão'
                        : 'Preparando câmera...'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {torchDisponivel && (
                    <button
                      type="button"
                      onClick={() => {
                        void toggleTorch();
                      }}
                      aria-label={torchAtivo ? 'Desligar lanterna' : 'Ligar lanterna'}
                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border text-xs transition-colors ${
                        torchAtivo
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      <Flashlight className="h-4 w-4" />
                    </button>
                  )}
                  {cameras.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setCameraIdx((prev) => (prev + 1) % cameras.length)}
                      aria-label="Trocar câmera"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700"
                    >
                      <RefreshCw className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="relative aspect-[4/3] sm:aspect-video bg-black flex items-center justify-center overflow-hidden">
                {cameraErro ? (
                  <div className="p-6 text-center max-w-sm">
                    <p className="text-sm text-slate-200 leading-relaxed">{cameraErro}</p>
                    <button
                      type="button"
                      onClick={() => {
                        void iniciarCamera(cameras[cameraIdx]?.deviceId);
                      }}
                      className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-600 text-sm font-semibold text-white"
                    >
                      Tentar câmera novamente
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-4 sm:inset-6 rounded-xl border-2 border-dashed border-white/50" />
                    {lendoIA && (
                      <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 p-4 text-center">
                        <Sparkles className="h-7 w-7 text-blue-400 animate-pulse" />
                        <p className="text-sm font-semibold text-white">
                          Lendo nome e números manuscritos...
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            {erroLeitura && (
              <div
                role="alert"
                className="rounded-2xl bg-red-50 border border-red-200 p-4 flex items-start gap-3 text-sm text-red-900"
              >
                <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                <span>{erroLeitura}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Registrar cartela à mão</h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  A pessoa pode escrever o nome em qualquer lugar do papel e escolher os números na ordem que quiser. O sistema identifica tudo pela câmera.
                </p>
              </div>

              <button
                type="button"
                disabled={!cameraPronta || lendoIA}
                onClick={() => {
                  void handleCapturarCamera();
                }}
                className="min-h-[50px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 px-5 py-3 text-sm font-bold text-white transition-colors"
              >
                <Camera className="h-5 w-5" />
                <span>{lendoIA ? 'Lendo cartela...' : 'Capturar e ler pela câmera'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadFoto}
                className="hidden"
                id="foto-cartela-mao"
              />
              <label
                htmlFor="foto-cartela-mao"
                className={`min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer transition-colors ${
                  lendoIA ? 'opacity-50 pointer-events-none' : ''
                }`}
              >
                <ImagePlus className="h-4 w-4 text-slate-600" />
                <span>Enviar foto da galeria</span>
              </label>

              <button
                type="button"
                disabled={lendoIA}
                onClick={() => {
                  setErroLeitura(null);
                  setRevisao({
                    nomePessoa: '',
                    numeros: [],
                    duvidosos: [],
                    observacao: '',
                    fotoPreviewDataUrl: null,
                  });
                }}
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors"
              >
                <Edit3 className="h-4 w-4" />
                <span>Digitar cartela sem foto</span>
              </button>

              <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700">
                <summary className="cursor-pointer font-semibold">
                  Configurar leitura por IA {obterChaveGemini() ? '(chave salva)' : '(chave necessária)'}
                </summary>
                <div className="mt-3 space-y-2.5">
                  <p className="leading-relaxed text-slate-500">
                    Crie uma chave gratuita em aistudio.google.com (Get API key) e cole abaixo. Fica salva só neste aparelho.
                  </p>
                  <input
                    type="password"
                    value={chaveInput}
                    onChange={(e) => setChaveInput(e.target.value)}
                    placeholder="Chave do Gemini (AIza...)"
                    autoComplete="off"
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={modeloInput}
                    onChange={(e) => setModeloInput(e.target.value)}
                    placeholder="Modelo"
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={salvarConfigIA}
                    className="min-h-[40px] w-full rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-white"
                  >
                    {configSalva ? 'Salvo!' : 'Salvar'}
                  </button>
                </div>
              </details>
            </section>
          </div>
        </div>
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
            Nenhuma cartela à mão registrada ainda. Aponte a câmera acima para ler a primeira cartela.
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
