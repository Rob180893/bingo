import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { Campanha, Folha } from '../types/bingo';
import { slug } from './bingoLogic';

const PAGINA_LARGURA = 150;
const PAGINA_ALTURA = 206;
const ALTURA_CANHOTO = 55;
const FAIXA_TOPO = 14;
const IMAGEM_LARGURA = 26;
const IMAGEM_ALTURA_MAX = 30;
const QR_TAMANHO = 26; // 26x26mm QR code no canhoto para leitura rápida no celular

export async function gerarQrDataUrl(texto: string, sizePx = 220): Promise<string> {
  return QRCode.toDataURL(texto, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: sizePx,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}

async function carregarDimensoesImagem(
  dataUrl: string | null
): Promise<{ dataUrl: string; width: number; height: number; format: 'PNG' | 'JPEG' } | null> {
  if (!dataUrl) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(IMAGEM_LARGURA / img.naturalWidth, IMAGEM_ALTURA_MAX / img.naturalHeight);
      const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      resolve({
        dataUrl,
        width: img.naturalWidth * escala,
        height: img.naturalHeight * escala,
        format,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function prepararMarcaDagua(
  dataUrl: string | null | undefined,
  opacidade: number,
  maxLarguraMm: number,
  maxAlturaMm: number
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!dataUrl) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const escalaMm = Math.min(maxLarguraMm / img.naturalWidth, maxAlturaMm / img.naturalHeight);
      const widthMm = img.naturalWidth * escalaMm;
      const heightMm = img.naturalHeight * escalaMm;

      // Renderiza pré-misturada sobre branco no canvas para garantir transparência suave em qualquer impressora/leitor
      const maxPx = 900;
      const scalePx = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const cw = Math.max(1, Math.round(img.naturalWidth * scalePx));
      const ch = Math.max(1, Math.round(img.naturalHeight * scalePx));

      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cw, ch);
      ctx.globalAlpha = Math.max(0.03, Math.min(0.45, opacidade));
      ctx.drawImage(img, 0, 0, cw, ch);

      resolve({
        dataUrl: canvas.toDataURL('image/jpeg', 0.85),
        width: widthMm,
        height: heightMm,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function ptToMm(pt: number): number {
  return pt * 0.352778;
}

function drawCenteredTextWithLot(
  doc: jsPDF,
  numero: string,
  lote: number,
  yMm: number,
  fontSizePt: number,
  centerX: number
) {
  const sufixo = ` #${String(lote).padStart(2, '0')}`;
  const sizeLote = fontSizePt * 0.75;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontSizePt);
  const wNum = doc.getTextWidth(numero);

  doc.setFontSize(sizeLote);
  const wLote = doc.getTextWidth(sufixo);

  const startX = centerX - (wNum + wLote) / 2;

  doc.setFontSize(fontSizePt);
  doc.text(numero, startX, yMm);
  doc.setFontSize(sizeLote);
  doc.text(sufixo, startX + wNum, yMm);
}

function drawBingoCard(
  doc: jsPDF,
  x: number,
  yTop: number,
  w: number,
  h: number,
  numeros: number[],
  premioTitulo: string
) {
  const letras = ['B', 'I', 'N', 'G', 'O'];
  let tituloAltura = 0;
  let espacoTitulo = 0;

  if (premioTitulo) {
    doc.setFont('helvetica', 'bold');
    let fontSize = 9;
    let lines: string[] = [];
    const maxW = w - 4;
    while (fontSize >= 4.5) {
      doc.setFontSize(fontSize);
      lines = doc.splitTextToSize(premioTitulo, maxW) as string[];
      if (lines.length <= 2) break;
      fontSize -= 0.5;
    }
    lines = lines.slice(0, 2);
    tituloAltura = lines.length > 1 ? 7.5 : 6;
    espacoTitulo = 1;

    doc.setLineWidth(0.28);
    doc.setFillColor(24, 24, 27);
    doc.setDrawColor(24, 24, 27);
    doc.rect(x, yTop, w, tituloAltura, 'FD');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(fontSize);
    const lineHeightMm = ptToMm(fontSize) * 1.25;
    const totalTextH = lines.length * lineHeightMm;
    const startTextY = yTop + (tituloAltura - totalTextH) / 2 + ptToMm(fontSize) * 0.85;
    lines.forEach((line, idx) => {
      doc.text(line, x + w / 2, startTextY + idx * lineHeightMm, { align: 'center' });
    });
    doc.setTextColor(0, 0, 0);
    doc.setDrawColor(0, 0, 0);
  }

  const gradeTop = yTop + tituloAltura + espacoTitulo;
  const hGrade = h - tituloAltura - espacoTitulo;
  const headerH = hGrade * 0.24;
  const rowH = (hGrade - headerH) / 4;
  const cellW = w / 5;

  // Cabeçalho B I N G O
  doc.setFont('helvetica', 'bold');
  const headerFontPt = Math.min(18, (headerH * 0.68) / 0.352778);
  doc.setFontSize(headerFontPt);
  doc.setLineWidth(0.28);

  for (let j = 0; j < 5; j++) {
    const cx = x + j * cellW;
    doc.rect(cx, gradeTop, cellW, headerH);
    const textY = gradeTop + headerH / 2 + ptToMm(headerFontPt) * 0.34;
    doc.text(letras[j], cx + cellW / 2, textY, { align: 'center' });
  }

  // Células 4x5
  const numFontPt = Math.min(
    (cellW * 0.52) / 0.352778,
    (rowH * 0.65) / 0.352778
  );
  doc.setFontSize(numFontPt);

  for (let r = 0; r < 4; r++) {
    for (let j = 0; j < 5; j++) {
      const cx = x + j * cellW;
      const cy = gradeTop + headerH + r * rowH;
      doc.rect(cx, cy, cellW, rowH);
      const val = String(numeros[j * 4 + r]).padStart(2, '0');
      const textY = cy + rowH / 2 + ptToMm(numFontPt) * 0.34;
      doc.text(val, cx + cellW / 2, textY, { align: 'center' });
    }
  }
}

export async function gerarPdfFolhas(
  folhas: Folha[],
  camp: Campanha,
  alvoLabel: string,
  onProgress?: (feito: number, total: number) => void
): Promise<{ blob: Blob; filename: string }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [PAGINA_LARGURA, PAGINA_ALTURA],
    compress: true,
  });

  const margem = 6;
  const gapH = 4;
  const gapV = 4;
  const yDivisao = PAGINA_ALTURA - ALTURA_CANHOTO; // 151mm
  const topoArea = FAIXA_TOPO; // 14mm
  const baseArea = yDivisao - 4; // 147mm
  const larguraCard = (PAGINA_LARGURA - 2 * margem - gapH) / 2;
  const centroCanhotoY = yDivisao + 6 + QR_TAMANHO / 2; // ~170mm

  const areaMarcaLargura = PAGINA_LARGURA - 2 * margem;
  const areaMarcaAltura = baseArea - topoArea;

  const [imgEsq, imgDir, imgMarcaDagua] = await Promise.all([
    carregarDimensoesImagem(camp.imgEsqDataUrl),
    carregarDimensoesImagem(camp.imgDirDataUrl),
    prepararMarcaDagua(
      camp.imgMarcaDaguaDataUrl,
      camp.marcaDaguaOpacidade ?? 0.12,
      areaMarcaLargura,
      areaMarcaAltura
    ),
  ]);

  const total = folhas.length;

  for (let idx = 0; idx < total; idx++) {
    if (idx > 0) doc.addPage([PAGINA_LARGURA, PAGINA_ALTURA], 'portrait');

    const f = folhas[idx];
    const qtd = f.qtdCartelas;
    const numero = f.numero;
    const lote = f.loteNumero;

    // Marca d'água bem transparente restrita à área superior das cartelas (acima da linha pontilhada)
    if (imgMarcaDagua) {
      const marcaX = (PAGINA_LARGURA - imgMarcaDagua.width) / 2;
      const marcaY = topoArea + (areaMarcaAltura - imgMarcaDagua.height) / 2;
      doc.addImage(
        imgMarcaDagua.dataUrl,
        'JPEG',
        marcaX,
        marcaY,
        imgMarcaDagua.width,
        imgMarcaDagua.height
      );
    }

    // Número da folha no topo
    drawCenteredTextWithLot(doc, numero, lote, 8.5, 16, PAGINA_LARGURA / 2);

    // Cartelas BINGO
    const linhas = Math.max(1, Math.ceil(qtd / 2));
    const alturaCard = Math.min(
      95,
      (baseArea - topoArea - (linhas - 1) * gapV) / linhas
    );

    for (let i = 0; i < qtd; i++) {
      const coluna = i % 2;
      const linha = Math.floor(i / 2);
      const cartelasNaLinha = qtd - linha * 2;
      const x =
        coluna === 0 && cartelasNaLinha === 1
          ? (PAGINA_LARGURA - larguraCard) / 2
          : margem + coluna * (larguraCard + gapH);
      const yTop = topoArea + linha * (alturaCard + gapV);
      const premio = i < camp.premiosImpressao.length ? camp.premiosImpressao[i] : '';
      drawBingoCard(doc, x, yTop, larguraCard, alturaCard, f.numeros, premio);
    }

    // Linha tracejada de corte do canhoto
    doc.setLineWidth(0.3);
    doc.setLineDashPattern([2, 1.5], 0);
    doc.line(margem, yDivisao, PAGINA_LARGURA - margem, yDivisao);
    doc.setLineDashPattern([], 0);

    // Imagens do canhoto
    if (imgEsq) {
      doc.addImage(
        imgEsq.dataUrl,
        imgEsq.format,
        margem,
        centroCanhotoY - imgEsq.height / 2,
        imgEsq.width,
        imgEsq.height
      );
    }
    if (imgDir) {
      doc.addImage(
        imgDir.dataUrl,
        imgDir.format,
        PAGINA_LARGURA - margem - imgDir.width,
        centroCanhotoY - imgDir.height / 2,
        imgDir.width,
        imgDir.height
      );
    }

    // QR Code centralizado no canhoto
    const qrDataUrl = await gerarQrDataUrl(numero, 240);
    const qrX = (PAGINA_LARGURA - QR_TAMANHO) / 2;
    const qrY = yDivisao + 6;
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, QR_TAMANHO, QR_TAMANHO);

    // Número e lote abaixo do QR Code
    drawCenteredTextWithLot(doc, numero, lote, yDivisao + 6 + QR_TAMANHO + 6.5, 14, PAGINA_LARGURA / 2);

    if (onProgress) {
      onProgress(idx + 1, total);
    }

    // Libera a thread da UI periodicamente para manter a barra de progresso fluida
    if ((idx + 1) % 15 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const blob = doc.output('blob');
  const filename = `campanha_${slug(camp.nome)}_${alvoLabel}.pdf`;
  return { blob, filename };
}
