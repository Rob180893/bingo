import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  ArrowLeft,
  Dices,
  History,
  Home,
  Layers,
  QrCode,
  Trophy,
  X,
} from 'lucide-react';
import { HandPenIcon } from './components/HandPenIcon';
import type {
  AbaCampanha,
  BingoSorteio,
  CadastroCampanha,
  Campanha,
  CartelaManual,
  Folha,
  LoteImpressao,
  Maco,
  ResultadoImportacaoTxt,
  ResumoMaco,
  TipoCampanha,
} from './types/bingo';
import {
  abrirMaco,
  apagarCampanha,
  apagarLote,
  apagarMacoVazio,
  atualizarCartelaManual,
  avancarProximoPremio,
  biparFolha,
  cancelarBingo,
  criarCampanha,
  encerrarCampanhaComSorteio,
  exportarBackupZip,
  exportarBipagemTxt,
  fecharMaco,
  gerarLotes,
  getCampanhaAbertaId,
  importarBackupZip,
  importarBipagemTxt,
  iniciarBingo,
  limparCadastrosInexistentes,
  listarBingos,
  listarCadastrosCampanha,
  listarCampanhas,
  listarCartelasManuais,
  listarFolhasCampanha,
  listarLotes,
  listarMacos,
  obterCampanha,
  reabrirMaco,
  reabrirRodadaAnterior,
  registrarBola,
  removerBola,
  removerCartelaManual,
  removerFolhaDoMaco,
  salvarCartelaManual,
  salvarConfiguracaoCampanha,
  salvarConfiguracaoManual,
  setCampanhaAbertaId,
  type ResultadoBipagem,
} from './lib/db';
import { gerarPdfFolhas } from './lib/pdfGenerator';
import { feedbackDuplicada, feedbackErro, feedbackSucesso } from './lib/audioFeedback';
import { CampanhasView, type CampanhaResumo } from './components/CampanhasView';
import { HubView } from './components/HubView';
import { ConfigView } from './components/ConfigView';
import { LotesView } from './components/LotesView';
import { RegistrarView } from './components/RegistrarView';
import { ManualCardScannerView } from './components/ManualCardScannerView';
import { SorteioView } from './components/SorteioView';
import { SorteadorView } from './components/SorteadorView';
import { HistoricoView } from './components/HistoricoView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { QrPreviewModal } from './components/QrPreviewModal';

interface ConfirmState {
  aberto: boolean;
  titulo: string;
  mensagem: string;
  confirmLabel: string;
  perigo: boolean;
  onConfirm: () => Promise<void> | void;
}

function blobParaBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao converter arquivo para salvamento'));
    reader.readAsDataURL(blob);
  });
}

async function baixarArquivoBlob(blob: Blob, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const base64Data = await blobParaBase64(blob);
    const saved = await Filesystem.writeFile({
      path: safeName,
      data: base64Data,
      directory: Directory.Cache,
    });
    await Share.share({
      title: safeName,
      url: saved.uri,
      dialogTitle: 'Salvar ou compartilhar arquivo',
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function App() {
  const [carregando, setCarregando] = useState(true);
  const [campanhasLista, setCampanhasLista] = useState<CampanhaResumo[]>([]);
  const [campAberta, setCampAberta] = useState<Campanha | null>(null);
  const [aba, setAba] = useState<AbaCampanha>('hub');

  // Dados da campanha aberta
  const [lotes, setLotes] = useState<LoteImpressao[]>([]);
  const [folhas, setFolhas] = useState<Folha[]>([]);
  const [macos, setMacos] = useState<Maco[]>([]);
  const [cadastros, setCadastros] = useState<CadastroCampanha[]>([]);
  const [cartelasManuais, setCartelasManuais] = useState<CartelaManual[]>([]);
  const [bingos, setBingos] = useState<BingoSorteio[]>([]);

  // Feedback & modais
  const [aviso, setAviso] = useState<{ texto: string; tipo: 'info' | 'erro' } | null>(null);
  const [somAtivo, setSomAtivo] = useState(true);
  const [ultimoScan, setUltimoScan] = useState<ResultadoBipagem | null>(null);
  const [resultadoImportTxt, setResultadoImportTxt] = useState<ResultadoImportacaoTxt | null>(null);
  const [previewFolha, setPreviewFolha] = useState<Folha | null>(null);
  const [pdfProgresso, setPdfProgresso] = useState<{
    ativo: boolean;
    rotulo: string;
    feito: number;
    total: number;
  }>({ ativo: false, rotulo: '', feito: 0, total: 0 });
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>({
    aberto: false,
    titulo: '',
    mensagem: '',
    confirmLabel: 'Confirmar',
    perigo: false,
    onConfirm: () => {},
  });

  const mostrarAviso = useCallback((texto: string, tipo: 'info' | 'erro' = 'info') => {
    setAviso({ texto, tipo });
  }, []);

  const carregarListaCampanhas = useCallback(async () => {
    const todas = await listarCampanhas();
    const resumos: CampanhaResumo[] = await Promise.all(
      todas.map(async (c) => {
        const [ls, bs, cms] = await Promise.all([
          listarLotes(c.id),
          listarBingos(c.id),
          listarCartelasManuais(c.id),
        ]);
        const aberto = bs.find((b) => b.encerradoEm === null);
        let situacao = 'Cadastro de cartelas';
        if (c.encerrada) situacao = 'Encerrada';
        else if (aberto) situacao = 'Sorteio em andamento';
        else if (bs.length > 0) situacao = 'Sorteio concluído';
        return { ...c, totalLotes: ls.length, totalManuais: cms.length, situacao };
      })
    );
    setCampanhasLista(resumos);
  }, []);

  const carregarCampanhaCompleta = useCallback(async (cid: number) => {
    const camp = await obterCampanha(cid);
    if (!camp) {
      setCampanhaAbertaId(null);
      setCampAberta(null);
      return;
    }
    const [ls, fs, ms, cs, cms, bs] = await Promise.all([
      listarLotes(cid),
      listarFolhasCampanha(cid),
      listarMacos(cid),
      listarCadastrosCampanha(cid),
      listarCartelasManuais(cid),
      listarBingos(cid),
    ]);
    setCampAberta(camp);
    setLotes(ls);
    setFolhas(fs);
    setMacos(ms);
    setCadastros(cs);
    setCartelasManuais(cms);
    setBingos(bs);
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        await carregarListaCampanhas();
        const abertaId = getCampanhaAbertaId();
        if (abertaId !== null) {
          await carregarCampanhaCompleta(abertaId);
        }
      } finally {
        setCarregando(false);
      }
    };
    void init();
  }, [carregarListaCampanhas, carregarCampanhaCompleta]);

  // Estruturas derivadas
  const folhasMap = useMemo(() => new Map(folhas.map((f) => [f.numero, f])), [folhas]);
  const cadastrosMap = useMemo(() => new Map(cadastros.map((c) => [c.numero, c])), [cadastros]);
  const macosMap = useMemo(() => new Map(macos.map((m) => [m.id, m])), [macos]);
  const cartelasManuaisMap = useMemo(
    () => new Map(cartelasManuais.map((c) => [c.codigo, c])),
    [cartelasManuais]
  );
  const cadastrosValidos = useMemo(
    () => cadastros.filter((c) => folhasMap.has(c.numero)),
    [cadastros, folhasMap]
  );

  const bingoAtivo = useMemo(
    () => bingos.find((b) => b.encerradoEm === null) ?? null,
    [bingos]
  );

  const resumoMacos: ResumoMaco[] = useMemo(() => {
    const contagem = new Map<number, number>();
    for (const c of cadastros) {
      if (c.macoId !== null) {
        contagem.set(c.macoId, (contagem.get(c.macoId) ?? 0) + 1);
      }
    }
    return [...macos]
      .map((m) => ({ ...m, total: contagem.get(m.id) ?? 0 }))
      .sort((a, b) => {
        const aAberto = a.fechadoEm === null ? 1 : 0;
        const bAberto = b.fechadoEm === null ? 1 : 0;
        if (aAberto !== bAberto) return bAberto - aAberto;
        return b.id - a.id;
      });
  }, [macos, cadastros]);

  const macoAtual = useMemo(
    () => macos.find((m) => m.fechadoEm === null) ?? null,
    [macos]
  );

  const qtdMacoAtual = useMemo(() => {
    if (!macoAtual) return 0;
    return cadastros.filter((c) => c.macoId === macoAtual.id).length;
  }, [cadastros, macoAtual]);

  const semMaco = useMemo(
    () => cadastros.filter((c) => c.macoId === null).length,
    [cadastros]
  );

  const cadastradasPorLote = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of cadastros) {
      const f = folhasMap.get(c.numero);
      if (f) {
        map.set(f.loteNumero, (map.get(f.loteNumero) ?? 0) + 1);
      }
    }
    return map;
  }, [cadastros, folhasMap]);

  // Ações de Campanhas
  const handleCriarCampanha = async (
    nome: string,
    tipo: TipoCampanha,
    totalBolas: number
  ) => {
    try {
      const nova = await criarCampanha(nome, false, tipo, totalBolas);
      await carregarListaCampanhas();
      setCampanhaAbertaId(nova.id);
      await carregarCampanhaCompleta(nova.id);
      setUltimoScan(null);
      setResultadoImportTxt(null);
      setAba(tipo === 'manual' ? 'registrar' : 'hub');
      mostrarAviso(`Campanha '${nova.nome}' criada e aberta.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao criar campanha', 'erro');
    }
  };

  const handleAbrirCampanha = async (id: number) => {
    setCampanhaAbertaId(id);
    setUltimoScan(null);
    setResultadoImportTxt(null);
    await carregarCampanhaCompleta(id);
    setAba('hub');
  };

  const handleVoltarCampanhas = async () => {
    setCampanhaAbertaId(null);
    setCampAberta(null);
    setUltimoScan(null);
    setResultadoImportTxt(null);
    await carregarListaCampanhas();
  };

  const handleSolicitarApagarCampanha = (camp: CampanhaResumo) => {
    setConfirmDialog({
      aberto: true,
      titulo: `Apagar "${camp.nome}"?`,
      mensagem:
        'Serão apagados permanentemente todos os lotes, maços, cartelas cadastradas, sorteios e resultados desta campanha.',
      confirmLabel: 'Apagar campanha',
      perigo: true,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        await apagarCampanha(camp.id);
        await carregarListaCampanhas();
        mostrarAviso(`Campanha '${camp.nome}' apagada.`);
      },
    });
  };

  const handleImportarZip = async (file: File) => {
    try {
      const msg = await importarBackupZip(file);
      await carregarListaCampanhas();
      mostrarAviso(msg);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao importar backup', 'erro');
    }
  };

  // Ações dentro da Campanha
  const handleSalvarConfig = async (
    qtdCartelas: number,
    premios: string[],
    imgEsq?: { dataUrl: string; name: string } | null,
    imgDir?: { dataUrl: string; name: string } | null,
    imgMarcaDagua?: { dataUrl: string; name: string } | null | 'remover',
    marcaDaguaOpacidade?: number,
    totalBolas?: number
  ) => {
    if (!campAberta) return;
    try {
      await salvarConfiguracaoCampanha(
        campAberta.id,
        qtdCartelas,
        premios,
        imgEsq,
        imgDir,
        imgMarcaDagua,
        marcaDaguaOpacidade,
        totalBolas
      );
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso('Configuração salva com sucesso.');
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao salvar configuração', 'erro');
    }
  };

  const handleSalvarConfigManual = async (premios: string[], totalBolas: number) => {
    if (!campAberta) return;
    try {
      await salvarConfiguracaoManual(campAberta.id, premios, totalBolas);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso('Configuração salva com sucesso.');
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao salvar configuração', 'erro');
    }
  };

  const handleSalvarCartelaManual = async (
    nomePessoa: string,
    numeros: number[],
    fotoDataUrl?: string | null
  ) => {
    if (!campAberta) return;
    try {
      const criada = await salvarCartelaManual(campAberta.id, nomePessoa, numeros, fotoDataUrl);
      feedbackSucesso(somAtivo);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso(
        `Cartela ${criada.codigo} (${criada.nomePessoa}) salva com ${criada.numeros.length} números.`
      );
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao salvar cartela', 'erro');
    }
  };

  const handleAtualizarCartelaManual = async (cartela: CartelaManual) => {
    if (!campAberta) return;
    try {
      await atualizarCartelaManual(cartela);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso(`Cartela ${cartela.codigo} atualizada.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao atualizar cartela', 'erro');
    }
  };

  const handleRemoverCartelaManual = async (id: string) => {
    if (!campAberta) return;
    await removerCartelaManual(id);
    await carregarCampanhaCompleta(campAberta.id);
    mostrarAviso('Cartela removida.');
  };

  const handleGerarLotes = async (quantidade: number) => {
    if (!campAberta) return;
    try {
      const res = await gerarLotes(campAberta.id, quantidade);
      await carregarCampanhaCompleta(campAberta.id);
      if (res.gerados === 0) {
        mostrarAviso('A numeração de folhas desta campanha está esgotada.', 'erro');
      } else {
        mostrarAviso(
          `${res.gerados} lote(s) gerado(s): do ${res.primeiro} ao ${res.ultimo}. Gere o PDF com QR Code abaixo.${
            res.esgotado ? ' A numeração acabou antes do total pedido.' : ''
          }`
        );
      }
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao gerar lotes', 'erro');
    }
  };

  const handleBaixarPdf = async (alvo: number | 'todos') => {
    if (!campAberta) return;
    const folhasAlvo =
      alvo === 'todos'
        ? [...folhas].sort((a, b) => a.loteNumero - b.loteNumero || a.numero.localeCompare(b.numero))
        : folhas
            .filter((f) => f.loteNumero === alvo)
            .sort((a, b) => a.numero.localeCompare(b.numero));

    if (folhasAlvo.length === 0) {
      mostrarAviso('Nenhuma folha encontrada para gerar PDF.', 'erro');
      return;
    }

    const rotulo = alvo === 'todos' ? 'Todos os lotes' : `Lote ${alvo}`;
    const alvoFile =
      alvo === 'todos' ? 'todos_os_lotes' : `lote_${String(alvo).padStart(2, '0')}`;

    setPdfProgresso({ ativo: true, rotulo, feito: 0, total: folhasAlvo.length });
    try {
      const { blob, filename } = await gerarPdfFolhas(
        folhasAlvo,
        campAberta,
        alvoFile,
        (feito, total) => {
          setPdfProgresso({ ativo: true, rotulo, feito, total });
        }
      );
      await baixarArquivoBlob(blob, filename);
      mostrarAviso(`PDF '${filename}' gerado com QR Code nos canhotos.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao gerar PDF', 'erro');
    } finally {
      setPdfProgresso((p) => ({ ...p, ativo: false }));
    }
  };

  const handleSolicitarApagarLote = (lote: LoteImpressao, cadastradas: number) => {
    if (!campAberta) return;
    setConfirmDialog({
      aberto: true,
      titulo: `Apagar Lote ${lote.numero}?`,
      mensagem: `${
        cadastradas > 0
          ? `As ${cadastradas} folha(s) já bipadas deste lote também serão removidas. `
          : ''
      }A numeração das folhas não volta atrás para nunca repetir um código já impresso.`,
      confirmLabel: 'Apagar lote',
      perigo: true,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        await apagarLote(campAberta.id, lote.numero);
        await carregarCampanhaCompleta(campAberta.id);
        mostrarAviso(`Lote ${lote.numero} apagado.`);
      },
    });
  };

  // Maços & Bipagem
  const handleAbrirMaco = async (nome: string) => {
    if (!campAberta) return;
    try {
      const novo = await abrirMaco(campAberta.id, nome);
      await carregarCampanhaCompleta(campAberta.id);
      setUltimoScan(null);
      mostrarAviso(`Maço '${novo.nome}' aberto! Aponte a câmera para os QR Codes.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao abrir maço', 'erro');
    }
  };

  const handleBiparCodigo = async (codigo: string) => {
    if (!campAberta || !macoAtual) return;
    const res = await biparFolha(campAberta.id, codigo, macoAtual.id);
    setUltimoScan(res);

    if (res.status === 'ok') {
      feedbackSucesso(somAtivo);
      await carregarCampanhaCompleta(campAberta.id);
    } else if (res.status === 'ja') {
      feedbackDuplicada(somAtivo);
    } else {
      feedbackErro(somAtivo);
    }
  };

  const handleSolicitarFecharMaco = (maco: Maco, qtd: number) => {
    if (!campAberta) return;
    setConfirmDialog({
      aberto: true,
      titulo: `Fechar maço "${maco.nome}"?`,
      mensagem: `Ele possui ${qtd} folha(s) bipada(s). Anote "${maco.nome}" no envelope físico e guarde na ordem da pilha.`,
      confirmLabel: 'Fechar maço',
      perigo: false,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        const total = await fecharMaco(campAberta.id, maco.id);
        await carregarCampanhaCompleta(campAberta.id);
        setUltimoScan(null);
        mostrarAviso(`Maço '${maco.nome}' fechado com ${total} folha(s).`);
      },
    });
  };

  const handleSolicitarReabrirMaco = (maco: Maco) => {
    if (!campAberta) return;
    setConfirmDialog({
      aberto: true,
      titulo: `Reabrir maço "${maco.nome}"?`,
      mensagem: 'Você poderá bipar mais cartelas dentro deste maço na sequência da pilha.',
      confirmLabel: 'Reabrir maço',
      perigo: false,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        try {
          await reabrirMaco(campAberta.id, maco.id);
          await carregarCampanhaCompleta(campAberta.id);
          mostrarAviso(`Maço '${maco.nome}' reaberto.`);
        } catch (e) {
          mostrarAviso(e instanceof Error ? e.message : 'Erro ao reabrir maço', 'erro');
        }
      },
    });
  };

  const handleSolicitarApagarMaco = (maco: Maco) => {
    if (!campAberta) return;
    setConfirmDialog({
      aberto: true,
      titulo: `Apagar maço vazio "${maco.nome}"?`,
      mensagem: 'Esta ação remove o maço vazio desta campanha.',
      confirmLabel: 'Apagar',
      perigo: true,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        try {
          await apagarMacoVazio(campAberta.id, maco.id);
          await carregarCampanhaCompleta(campAberta.id);
          mostrarAviso(`Maço '${maco.nome}' apagado.`);
        } catch (e) {
          mostrarAviso(e instanceof Error ? e.message : 'Erro ao apagar maço', 'erro');
        }
      },
    });
  };

  const handleRemoverFolhaMaco = async (macoId: number, numero: string) => {
    if (!campAberta) return;
    try {
      const numNorm = await removerFolhaDoMaco(campAberta.id, macoId, numero);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso(`Folha ${numNorm} retirada do maço e pilha reordenada.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao retirar folha', 'erro');
    }
  };

  const handleLimparInexistentes = async () => {
    if (!campAberta) return;
    const removidas = await limparCadastrosInexistentes(campAberta.id);
    await carregarCampanhaCompleta(campAberta.id);
    if (removidas > 0) {
      mostrarAviso(`${removidas} folha(s) inexistente(s) removida(s) dos maços.`);
    }
  };

  const handleExportarTxt = async () => {
    if (!campAberta) return;
    try {
      const { filename, content } = await exportarBipagemTxt(campAberta.id);
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      await baixarArquivoBlob(blob, filename);
      mostrarAviso(`Lista exportada em ${filename}.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao exportar lista', 'erro');
    }
  };

  const handleImportarTxt = async (file: File) => {
    if (!campAberta) return;
    try {
      const text = await file.text();
      const res = await importarBipagemTxt(campAberta.id, text);
      setResultadoImportTxt(res);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso(`Importação concluída: ${res.novas} folha(s) nova(s) adicionada(s).`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao importar lista .txt', 'erro');
    }
  };

  // Sorteio
  const handleIniciarSorteio = async () => {
    if (!campAberta) return;
    try {
      await iniciarBingo(campAberta.id);
      await carregarCampanhaCompleta(campAberta.id);
      mostrarAviso('Sorteio iniciado e cadastro de cartelas fechado.');
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao iniciar sorteio', 'erro');
    }
  };

  const handleSolicitarCancelarSorteio = () => {
    if (!campAberta || !bingoAtivo) return;
    setConfirmDialog({
      aberto: true,
      titulo: 'Voltar ao cadastro de cartelas?',
      mensagem: 'O sorteio atual será cancelado para você poder bipar mais cartelas.',
      confirmLabel: 'Cancelar sorteio',
      perigo: true,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        await cancelarBingo(campAberta.id, bingoAtivo.id);
        await carregarCampanhaCompleta(campAberta.id);
        setAba('registrar');
        mostrarAviso('Sorteio cancelado. Cadastro de cartelas reaberto.');
      },
    });
  };

  const handleSolicitarZerarProximoPremio = () => {
    if (!campAberta || !bingoAtivo) return;
    setConfirmDialog({
      aberto: true,
      titulo: 'Zerar bolas e ir para o próximo prêmio?',
      mensagem: 'As bolas sorteadas nesta rodada serão salvas no histórico e o painel será zerado.',
      confirmLabel: 'Avançar prêmio',
      perigo: false,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        await avancarProximoPremio(campAberta.id, bingoAtivo.id);
        await carregarCampanhaCompleta(campAberta.id);
        mostrarAviso('Rodada salva. Próximo prêmio iniciado.');
      },
    });
  };

  const handleSolicitarReabrirRodada = (premioAnterior: string) => {
    if (!campAberta || !bingoAtivo) return;
    setConfirmDialog({
      aberto: true,
      titulo: `Reabrir rodada "${premioAnterior}"?`,
      mensagem: 'As bolas da rodada anterior serão restauradas no painel.',
      confirmLabel: 'Reabrir rodada',
      perigo: false,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        const nome = await reabrirRodadaAnterior(campAberta.id, bingoAtivo.id);
        await carregarCampanhaCompleta(campAberta.id);
        mostrarAviso(`Rodada '${nome}' reaberta.`);
      },
    });
  };

  const handleSolicitarEncerrarCampanha = () => {
    if (!campAberta || !bingoAtivo) return;
    setConfirmDialog({
      aberto: true,
      titulo: 'Encerrar campanha?',
      mensagem: 'A campanha ficará disponível apenas para consulta no histórico e download de backup.',
      confirmLabel: 'Encerrar campanha',
      perigo: false,
      onConfirm: async () => {
        setConfirmDialog((d) => ({ ...d, aberto: false }));
        await encerrarCampanhaComSorteio(campAberta.id, bingoAtivo.id);
        await carregarCampanhaCompleta(campAberta.id);
        setAba('hub');
        mostrarAviso('Campanha encerrada com sucesso.');
      },
    });
  };

  const handleExportarBackup = async () => {
    if (!campAberta) return;
    try {
      const { filename, blob } = await exportarBackupZip(campAberta.id);
      await baixarArquivoBlob(blob, filename);
      mostrarAviso(`Backup '${filename}' gerado.`);
    } catch (e) {
      mostrarAviso(e instanceof Error ? e.message : 'Erro ao gerar backup', 'erro');
    }
  };

  if (carregando) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        Carregando campanhas...
      </div>
    );
  }

  const isManual = campAberta?.tipo === 'manual';
  const totalParticipantes = isManual ? cartelasManuais.length : cadastrosValidos.length;

  const desktopNavLinks: Array<{ id: AbaCampanha; label: string }> = isManual
    ? [
        { id: 'hub', label: 'Início' },
        { id: 'config', label: 'Configuração' },
        { id: 'sorteio', label: 'Sorteio' },
        { id: 'sorteador', label: 'Sorteador' },
        { id: 'historico', label: 'Histórico' },
      ]
    : [
        { id: 'hub', label: 'Início' },
        { id: 'config', label: 'Configuração' },
        { id: 'lotes', label: 'Lotes QR' },
        { id: 'sorteio', label: 'Sorteio' },
        { id: 'sorteador', label: 'Sorteador' },
        { id: 'historico', label: 'Histórico' },
      ];

  const mobileTabs: Array<{
    id: AbaCampanha;
    label: string;
    icon: ComponentType<{ className?: string; strokeWidth?: number | string }>;
  }> = isManual
    ? [
        { id: 'hub', label: 'Início', icon: Home },
        { id: 'registrar', label: 'Cartelas', icon: HandPenIcon },
        { id: 'sorteio', label: 'Sorteio', icon: Trophy },
        { id: 'sorteador', label: 'Sortear', icon: Dices },
        { id: 'historico', label: 'Histórico', icon: History },
      ]
    : [
        { id: 'hub', label: 'Início', icon: Home },
        { id: 'registrar', label: 'Bipar', icon: QrCode },
        { id: 'lotes', label: 'Lotes', icon: Layers },
        { id: 'sorteio', label: 'Sorteio', icon: Trophy },
        { id: 'sorteador', label: 'Sortear', icon: Dices },
        { id: 'historico', label: 'Histórico', icon: History },
      ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar (3-zone contract: Brand/Back — Nav Links — Primary Action) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand / Back */}
          <div className="flex items-center gap-2 min-w-0 shrink-0 max-w-[65%] md:max-w-[220px]">
            {campAberta ? (
              <button
                type="button"
                onClick={() => {
                  void handleVoltarCampanhas();
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 hover:text-blue-700 transition-colors whitespace-nowrap truncate"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" />
                <span className="truncate">{campAberta.nome}</span>
              </button>
            ) : (
              <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                Bingo QR
              </span>
            )}
          </div>

          {/* Zone 2: Desktop Nav Links */}
          {campAberta && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              {desktopNavLinks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAba(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    aba === item.id
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            {campAberta ? (
              <button
                type="button"
                onClick={() => setAba('registrar')}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  aba === 'registrar'
                    ? 'bg-slate-900 text-white'
                    : 'bg-blue-700 hover:bg-blue-800 text-white'
                }`}
              >
                {isManual ? <HandPenIcon className="h-4 w-4" /> : <QrCode className="h-4 w-4" />}
                <span>{isManual ? 'Digitar Cartelas' : 'Bipar QR'}</span>
              </button>
            ) : (
              <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
                QR Code &amp; à Mão
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className={`flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 ${campAberta ? 'pb-24 md:pb-10' : 'pb-10'}`}>
        {/* Aviso / Toast */}
        {aviso && (
          <div
            role="alert"
            className={`mb-5 rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 text-sm ${
              aviso.tipo === 'erro'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-950'
            }`}
          >
            <span className="font-medium leading-snug">{aviso.texto}</span>
            <button
              type="button"
              onClick={() => setAviso(null)}
              aria-label="Fechar aviso"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-black/5 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {!campAberta ? (
          <CampanhasView
            campanhas={campanhasLista}
            onCriar={handleCriarCampanha}
            onAbrir={(id) => {
              void handleAbrirCampanha(id);
            }}
            onSolicitarApagar={handleSolicitarApagarCampanha}
            onImportarZip={handleImportarZip}
          />
        ) : (
          <>
            {campAberta.encerrada && (
              <div className="mb-4 text-xs font-medium text-slate-600 flex items-center gap-2">
                <span>Campanha encerrada · Modo somente consulta</span>
              </div>
            )}

            {aba === 'hub' && (
              <HubView
                camp={campAberta}
                totalLotes={lotes.length}
                totalMacos={macos.length}
                totalCadastradas={totalParticipantes}
                bingoAtivo={bingoAtivo}
                bingoExiste={bingos.length > 0}
                onIrPara={setAba}
                onExportarBackup={handleExportarBackup}
              />
            )}

            {aba === 'config' && (
              <ConfigView
                camp={campAberta}
                locked={
                  campAberta.encerrada ||
                  (isManual ? bingos.length > 0 : lotes.length > 0)
                }
                onSalvar={handleSalvarConfig}
                onSalvarManual={handleSalvarConfigManual}
              />
            )}

            {aba === 'lotes' && !isManual && (
              <LotesView
                camp={campAberta}
                lotes={lotes}
                folhas={folhas}
                cadastradasPorLote={cadastradasPorLote}
                podeApagar={!campAberta.encerrada && bingos.length === 0}
                onGerarLotes={handleGerarLotes}
                onSolicitarApagarLote={handleSolicitarApagarLote}
                onBaixarPdf={handleBaixarPdf}
                onPreviewFolha={setPreviewFolha}
                onIrParaConfig={() => setAba('config')}
              />
            )}

            {aba === 'registrar' && isManual && (
              <ManualCardScannerView
                camp={campAberta}
                cadastroAberto={!campAberta.encerrada && bingoAtivo === null}
                cartelas={cartelasManuais}
                onSalvarCartela={handleSalvarCartelaManual}
                onAtualizarCartela={handleAtualizarCartelaManual}
                onRemoverCartela={handleRemoverCartelaManual}
              />
            )}

            {aba === 'registrar' && !isManual && (
              <RegistrarView
                camp={campAberta}
                cadastroAberto={!campAberta.encerrada && bingoAtivo === null}
                temLotes={lotes.length > 0}
                macos={resumoMacos}
                macoAtual={macoAtual}
                qtdMacoAtual={qtdMacoAtual}
                semMaco={semMaco}
                totalCadastradas={cadastrosValidos.length}
                cadastros={cadastros}
                folhasMap={folhasMap}
                somAtivo={somAtivo}
                ultimoScan={ultimoScan}
                resultadoImportTxt={resultadoImportTxt}
                onToggleSom={() => setSomAtivo((s) => !s)}
                onLimparInexistentes={handleLimparInexistentes}
                onAbrirMaco={handleAbrirMaco}
                onSolicitarFecharMaco={handleSolicitarFecharMaco}
                onSolicitarReabrirMaco={handleSolicitarReabrirMaco}
                onSolicitarApagarMaco={handleSolicitarApagarMaco}
                onBiparCodigo={handleBiparCodigo}
                onRemoverFolhaMaco={handleRemoverFolhaMaco}
                onExportarTxt={handleExportarTxt}
                onImportarTxt={handleImportarTxt}
                onPreviewFolha={setPreviewFolha}
                onIrParaLotes={() => setAba('lotes')}
              />
            )}

            {aba === 'sorteio' && (
              <SorteioView
                camp={campAberta}
                bingo={bingoAtivo}
                bingoExiste={bingos.length > 0}
                totalCadastradas={totalParticipantes}
                cartelasManuais={cartelasManuais}
                folhasMap={folhasMap}
                cadastrosMap={cadastrosMap}
                macosMap={macosMap}
                onIniciarSorteio={handleIniciarSorteio}
                onSolicitarCancelarSorteio={handleSolicitarCancelarSorteio}
                onRegistrarBola={async (num) => {
                  if (!bingoAtivo) return;
                  await registrarBola(campAberta.id, bingoAtivo.id, num);
                  await carregarCampanhaCompleta(campAberta.id);
                }}
                onRemoverBola={async (num) => {
                  if (!bingoAtivo) return;
                  await removerBola(campAberta.id, bingoAtivo.id, num);
                  await carregarCampanhaCompleta(campAberta.id);
                }}
                onSolicitarZerarProximoPremio={handleSolicitarZerarProximoPremio}
                onSolicitarReabrirRodada={handleSolicitarReabrirRodada}
                onSolicitarEncerrarCampanha={handleSolicitarEncerrarCampanha}
                onIrParaConfig={() => setAba('config')}
                onIrParaRegistrar={() => setAba('registrar')}
                onIrParaSorteador={() => setAba('sorteador')}
              />
            )}

            {aba === 'sorteador' && (
              <SorteadorView
                camp={campAberta}
                bingo={bingoAtivo}
                cadastros={cadastros}
                cartelasManuais={cartelasManuais}
                folhasMap={folhasMap}
                cadastrosMap={cadastrosMap}
                macosMap={macosMap}
                somAtivo={somAtivo}
                onToggleSom={() => setSomAtivo((s) => !s)}
                onRegistrarBola={async (num) => {
                  if (!bingoAtivo) return;
                  await registrarBola(campAberta.id, bingoAtivo.id, num);
                  await carregarCampanhaCompleta(campAberta.id);
                }}
                onRemoverBola={async (num) => {
                  if (!bingoAtivo) return;
                  await removerBola(campAberta.id, bingoAtivo.id, num);
                  await carregarCampanhaCompleta(campAberta.id);
                }}
                onSolicitarZerarProximoPremio={handleSolicitarZerarProximoPremio}
                onIrParaSorteio={() => setAba('sorteio')}
              />
            )}

            {aba === 'historico' && (
              <HistoricoView
                bingos={bingos}
                folhasMap={folhasMap}
                cadastrosMap={cadastrosMap}
                macosMap={macosMap}
                cartelasManuaisMap={cartelasManuaisMap}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (Thumb Zone) */}
      {campAberta && (
        <nav
          aria-label="Navegação da campanha"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
        >
          <div className={`grid ${isManual ? 'grid-cols-5' : 'grid-cols-6'} items-center h-16`}>
            {mobileTabs.map((tab) => {
              const Icon = tab.icon;
              const ativo = aba === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAba(tab.id)}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    ativo ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={ativo ? 2.4 : 1.8} />
                  <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Modal de progresso do PDF */}
      {pdfProgresso.ativo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
            <h3 className="text-base font-bold text-slate-900">
              Gerando PDF · {pdfProgresso.rotulo}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Desenhando cartelas e QR Codes para impressão...
            </p>
            <div className="mt-4 h-3 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-blue-700 transition-all duration-150"
                style={{
                  width: `${
                    pdfProgresso.total > 0
                      ? Math.round((pdfProgresso.feito / pdfProgresso.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
            <p className="mt-2 text-xs font-mono text-slate-600 tabular-nums">
              Folha {pdfProgresso.feito} de {pdfProgresso.total}
            </p>
          </div>
        </div>
      )}

      {/* Modal de visualização de QR Code do canhoto */}
      <QrPreviewModal
        folha={previewFolha}
        marcaDaguaUrl={campAberta?.imgMarcaDaguaDataUrl}
        marcaDaguaOpacidade={campAberta?.marcaDaguaOpacidade}
        onClose={() => setPreviewFolha(null)}
      />

      {/* Modal de confirmação */}
      <ConfirmDialog
        aberto={confirmDialog.aberto}
        titulo={confirmDialog.titulo}
        mensagem={confirmDialog.mensagem}
        confirmLabel={confirmDialog.confirmLabel}
        perigo={confirmDialog.perigo}
        onConfirm={() => {
          void confirmDialog.onConfirm();
        }}
        onCancel={() => setConfirmDialog((d) => ({ ...d, aberto: false }))}
      />
    </div>
  );
}
