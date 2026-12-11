import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Flashlight,
  RefreshCw,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface QrCameraScannerProps {
  ativo: boolean;
  somAtivo: boolean;
  onToggleSom: () => void;
  onDetect: (codigo: string) => void;
}

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats?: string[] }): BarcodeDetectorLike;
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

export function QrCameraScanner({
  ativo,
  somAtivo,
  onToggleSom,
  onDetect,
}: QrCameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastCodeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const isBusyRef = useRef(false);
  const onDetectRef = useRef(onDetect);
  onDetectRef.current = onDetect;

  const [cameraLigada, setCameraLigada] = useState(true);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [erroCamera, setErroCamera] = useState<string | null>(null);
  const [iniciando, setIniciando] = useState(false);
  const [flashVisual, setFlashVisual] = useState(false);

  const pararCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const dispararLeitura = useCallback((rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean) return;
    const agora = Date.now();
    // Cooldown de 1.8s para o mesmo código evitando leitura repetida no mesmo frame
    if (
      lastCodeRef.current.code === clean &&
      agora - lastCodeRef.current.time < 1800
    ) {
      return;
    }
    lastCodeRef.current = { code: clean, time: agora };
    setFlashVisual(true);
    setTimeout(() => setFlashVisual(false), 260);
    onDetectRef.current(clean);
  }, []);

  useEffect(() => {
    if (!ativo || !cameraLigada) {
      pararCamera();
      return;
    }

    let cancelado = false;
    let detector: BarcodeDetectorLike | null = null;

    const iniciar = async () => {
      setIniciando(true);
      setErroCamera(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErroCamera(
          'Seu navegador não suporta acesso à câmera neste contexto (verifique se está usando HTTPS).'
        );
        setIniciando(false);
        return;
      }

      try {
        if (window.BarcodeDetector) {
          try {
            const supported = window.BarcodeDetector.getSupportedFormats
              ? await window.BarcodeDetector.getSupportedFormats()
              : ['qr_code'];
            const desired = ['qr_code', 'code_128'].filter((f) => supported.includes(f));
            if (desired.length > 0) {
              detector = new window.BarcodeDetector({ formats: desired });
            }
          } catch {
            detector = null;
          }
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        }
        setIniciando(false);

        let lastScanTime = 0;

        const scanLoop = async (now: number) => {
          if (cancelado) return;
          rafRef.current = requestAnimationFrame(scanLoop);

          // Limita a ~12 quadros de leitura por segundo para poupar bateria no celular
          if (now - lastScanTime < 85 || isBusyRef.current) return;
          lastScanTime = now;

          const vid = videoRef.current;
          const canvas = canvasRef.current;
          if (!vid || !canvas || vid.readyState < 2 || vid.videoWidth === 0) return;

          isBusyRef.current = true;
          try {
            const vw = vid.videoWidth;
            const vh = vid.videoHeight;

            // Tenta BarcodeDetector nativo primeiro (suporta QR Code + Código de Barras no Android)
            if (detector) {
              try {
                const results = await detector.detect(vid);
                if (results.length > 0 && results[0].rawValue) {
                  dispararLeitura(results[0].rawValue);
                  return;
                }
              } catch {
                // Fallback para jsQR abaixo
              }
            }

            // jsQR fallback universal (funciona em iOS Safari, Android e Desktop)
            const targetW = Math.min(640, vw);
            const scale = targetW / vw;
            const targetH = Math.round(vh * scale);

            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;

            ctx.drawImage(vid, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const qr = jsQR(imgData.data, targetW, targetH, {
              inversionAttempts: 'dontInvert',
            });
            if (qr && qr.data) {
              dispararLeitura(qr.data);
            }
          } finally {
            isBusyRef.current = false;
          }
        };

        rafRef.current = requestAnimationFrame(scanLoop);
      } catch (err) {
        if (!cancelado) {
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Permissão da câmera negada. Libere o acesso à câmera nas configurações do navegador para bipar pelo celular.'
              : 'Não foi possível iniciar a câmera do dispositivo. Você ainda pode digitar o número ou usar um leitor externo.';
          setErroCamera(msg);
          setIniciando(false);
        }
      }
    };

    void iniciar();

    return () => {
      cancelado = true;
      pararCamera();
    };
  }, [ativo, cameraLigada, facingMode, pararCamera, dispararLeitura]);

  const alternarLanterna = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  return (
    <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-950 text-white">
      <div className="relative aspect-[4/3] sm:aspect-[16/10] w-full bg-slate-900 flex items-center justify-center overflow-hidden">
        {cameraLigada && !erroCamera ? (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Mira central do leitor */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`relative h-48 w-48 sm:h-56 sm:w-56 rounded-2xl transition-colors duration-150 ${
                  flashVisual
                    ? 'ring-4 ring-emerald-400 bg-emerald-400/15'
                    : 'ring-1 ring-white/25'
                }`}
              >
                <span className="absolute -top-0.5 -left-0.5 h-7 w-7 border-t-4 border-l-4 border-blue-400 rounded-tl-xl" />
                <span className="absolute -top-0.5 -right-0.5 h-7 w-7 border-t-4 border-r-4 border-blue-400 rounded-tr-xl" />
                <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 border-b-4 border-l-4 border-blue-400 rounded-bl-xl" />
                <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 border-b-4 border-r-4 border-blue-400 rounded-br-xl" />
                <div className="absolute inset-x-3 top-2 h-0.5 bg-blue-400/80 animate-scanline" />
              </div>
            </div>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-4 py-3 text-center">
              <p className="text-xs font-medium text-white/90">
                {iniciando
                  ? 'Abrindo câmera...'
                  : 'Aponte o QR Code do canhoto dentro do quadrado'}
              </p>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-center max-w-sm">
            <CameraOff className="h-10 w-10 text-slate-400" />
            <p className="text-sm text-slate-200 leading-relaxed">
              {erroCamera ?? 'Câmera pausada para economizar bateria.'}
            </p>
            {erroCamera && (
              <button
                type="button"
                onClick={() => {
                  setErroCamera(null);
                  setCameraLigada(true);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold text-white transition-colors"
              >
                Tentar novamente
              </button>
            )}
          </div>
        )}
      </div>

      {/* Barra de controles táteis da câmera */}
      <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 py-2.5 border-t border-slate-800">
        <button
          type="button"
          onClick={() => setCameraLigada((prev) => !prev)}
          className="min-h-[44px] flex-1 flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
        >
          {cameraLigada ? (
            <>
              <CameraOff className="h-4 w-4 text-slate-300" />
              <span>Pausar câmera</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 text-blue-400" />
              <span>Ligar câmera</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() =>
            setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
          }
          aria-label="Trocar câmera"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
        >
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Trocar lente</span>
        </button>

        {torchSupported && (
          <button
            type="button"
            onClick={alternarLanterna}
            aria-label={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              torchOn
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
            }`}
          >
            <Flashlight className="h-4 w-4" />
            <span className="hidden sm:inline">Lanterna</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSom}
          aria-label={somAtivo ? 'Silenciar bips' : 'Ativar som dos bips'}
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            somAtivo
              ? 'bg-slate-800 hover:bg-slate-700 text-emerald-400'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-400'
          }`}
        >
          {somAtivo ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          <span className="hidden sm:inline">{somAtivo ? 'Som ativo' : 'Mudo'}</span>
        </button>
      </div>
    </div>
  );
}
