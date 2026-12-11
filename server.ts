import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface LeituraCartelaPayload {
  imageBase64?: string;
  mimeType?: string;
  totalBolas?: number;
}

interface LeituraCartelaResponse {
  nomePessoa: string;
  numeros: number[];
  duvidosos: string[];
  observacao: string;
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '12mb' }));

  app.use('/api', (req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ler-cartela-mao', async (req, res) => {
    try {
      const body = (req.body ?? {}) as LeituraCartelaPayload;
      const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';
      const totalBolasRaw = Number(body.totalBolas ?? 75);
      const totalBolas = Number.isInteger(totalBolasRaw)
        ? Math.max(30, Math.min(75, totalBolasRaw))
        : 75;

      if (!rawBase64) {
        res.status(400).json({ error: 'Imagem da cartela não recebida.' });
        return;
      }
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        res.status(400).json({ error: 'Formato de imagem não suportado.' });
        return;
      }

      const base64Clean = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
      const ai = getGeminiClient();

      const prompt = [
        `Analise a foto desta cartela de bingo feita à mão.`,
        `1) Identifique o nome da pessoa escrito em qualquer lugar da folha/cartela (topo, rodapé, lateral, canto). Se houver mais de uma palavra no nome, retorne o nome completo. Se não houver nome visível, retorne string vazia "".`,
        `2) Identifique TODOS os números manuscritos da cartela de bingo (entre 1 e ${totalBolas}), independentemente da posição, formato de grade, lista ou ordem em que foram escritos. Ignore letras de cabeçalho (B, I, N, G, O), datas, valores em R$ ou marcas de espaço livre (FREE / X / estrela).`,
        `3) Se algum número estiver borrado, cortado ou ambíguo (ex.: 6 vs 9, 1 vs 7), inclua uma nota curta em português no array "duvidosos".`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64Clean,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          systemInstruction:
            'Você é um leitor óptico especializado em cartelas de bingo manuscritas em português. Extraia com máxima precisão o nome do participante (em qualquer posição da folha) e todos os números da cartela, sem inventar números que não estejam claramente visíveis.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nomePessoa: {
                type: Type.STRING,
                description: 'Nome da pessoa escrito em qualquer lugar da cartela, ou vazio se ausente.',
              },
              numeros: {
                type: Type.ARRAY,
                items: { type: Type.INTEGER },
                description: `Lista de todos os números manuscritos da cartela entre 1 e ${totalBolas}.`,
              },
              duvidosos: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Avisos curtos sobre números manuscritos ambíguos ou pouco legíveis.',
              },
              observacao: {
                type: Type.STRING,
                description: 'Resumo curto da leitura em português.',
              },
            },
            required: ['nomePessoa', 'numeros', 'duvidosos', 'observacao'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      let parsed: Partial<LeituraCartelaResponse> = {};
      try {
        parsed = JSON.parse(rawText) as Partial<LeituraCartelaResponse>;
      } catch {
        res.status(502).json({
          error: 'Não foi possível interpretar a resposta da leitura. Tente fotografar novamente com boa iluminação.',
        });
        return;
      }

      const numerosSet = new Set<number>();
      if (Array.isArray(parsed.numeros)) {
        for (const item of parsed.numeros) {
          const n = Number(item);
          if (Number.isInteger(n) && n >= 1 && n <= totalBolas) {
            numerosSet.add(n);
          }
        }
      }

      const result: LeituraCartelaResponse = {
        nomePessoa: typeof parsed.nomePessoa === 'string' ? parsed.nomePessoa.trim() : '',
        numeros: Array.from(numerosSet).sort((a, b) => a - b),
        duvidosos: Array.isArray(parsed.duvidosos)
          ? parsed.duvidosos.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
          : [],
        observacao: typeof parsed.observacao === 'string' ? parsed.observacao.trim() : '',
      };

      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'GEMINI_API_KEY_MISSING') {
        res.status(500).json({
          error: 'Chave da API não configurada no servidor (Settings > Secrets).',
        });
        return;
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Limite temporário de leituras atingido. Aguarde alguns segundos e tente novamente.',
        });
        return;
      }
      res.status(500).json({
        error: 'Erro ao ler a cartela pela câmera. Verifique a imagem e tente novamente.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
