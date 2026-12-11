import glob
import json
import os
import random
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import unicodedata
import webbrowser
import zipfile
from datetime import datetime
from io import BytesIO

from flask import Flask, flash, g, get_flashed_messages, redirect, render_template_string, request, send_file, url_for
from reportlab.graphics.barcode import code128
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

if getattr(sys, "frozen", False):
    BASE_DIR = os.path.dirname(sys.executable)
    PASTA_RECURSOS = getattr(sys, "_MEIPASS", BASE_DIR)
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    PASTA_RECURSOS = BASE_DIR

DB = os.path.join(BASE_DIR, "bingo_campanhas.db")
PASTA_IMAGENS = os.path.join(BASE_DIR, "imagens")
PASTA_BACKUPS = os.path.join(BASE_DIR, "backups")
EXTENSOES_IMAGEM = (".png", ".jpg", ".jpeg")

TAMANHO_LOTE = 100
MAX_LOTES_POR_VEZ = 100  # 100 lotes = 10.000 folhas por clique
NUMERO_INICIAL = 112
NUMERO_MAXIMO = 999999
FAIXAS = [(1, 15), (16, 30), (31, 45), (46, 60), (61, 75)]  # B I N G O
NUMEROS_POR_CARTELA = 20
REDUCAO_FONTE = 0.85  # 15% menor que o tamanho máximo que cabe na célula
REDUCAO_LOTE = 0.75   # número do lote é 25% menor que o número da folha

PAGINA_LARGURA = 150 * mm
PAGINA_ALTURA = 206 * mm
ALTURA_CANHOTO = 55 * mm
FAIXA_TOPO = 14 * mm
CODIGO_LARGURA = 40 * mm   # 4 cm
CODIGO_ALTURA = 10 * mm    # 1 cm
CODIGO_Y = 20 * mm
IMAGEM_LARGURA = 26 * mm
IMAGEM_ALTURA_MAX = 30 * mm

# Peace Sans: letras B I N G O e nomes dos prêmios
FONTE_TEXTO = "Helvetica-Bold"
try:
    pdfmetrics.registerFont(TTFont("Peace", os.path.join(PASTA_RECURSOS, "Peace Sans Webfont.ttf")))
    FONTE_TEXTO = "Peace"
except Exception:
    print("Aviso: 'Peace Sans Webfont.ttf' não encontrada. Usando Helvetica.")

# RobotoSlab-Bold: números das cartelas, número da folha e número do lote
FONTE_NUMEROS = "Helvetica-Bold"
try:
    pdfmetrics.registerFont(TTFont("RobotoSlab", os.path.join(PASTA_RECURSOS, "RobotoSlab-Bold.ttf")))
    FONTE_NUMEROS = "RobotoSlab"
except Exception:
    print("Aviso: 'RobotoSlab-Bold.ttf' não encontrada. Usando Helvetica.")

SCHEMA = """
CREATE TABLE IF NOT EXISTS campanhas (
    id INTEGER PRIMARY KEY,
    nome TEXT UNIQUE NOT NULL,
    criado_em TEXT,
    proximo_numero INTEGER NOT NULL,
    qtd_cartelas INTEGER,
    premios_impressao TEXT,
    img_esq TEXT,
    img_dir TEXT,
    encerrada INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    campanha_aberta INTEGER
);
CREATE TABLE IF NOT EXISTS lotes_impressao (
    campanha_id INTEGER NOT NULL,
    numero INTEGER NOT NULL,
    inicio INTEGER NOT NULL,
    fim INTEGER NOT NULL,
    gerado_em TEXT,
    PRIMARY KEY (campanha_id, numero)
);
CREATE TABLE IF NOT EXISTS folhas (
    campanha_id INTEGER NOT NULL,
    numero TEXT NOT NULL,
    lote_numero INTEGER NOT NULL,
    qtd_cartelas INTEGER NOT NULL,
    numeros TEXT NOT NULL,
    PRIMARY KEY (campanha_id, numero)
);
CREATE TABLE IF NOT EXISTS macos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campanha_id INTEGER NOT NULL,
    nome TEXT NOT NULL,
    criado_em TEXT,
    fechado_em TEXT,
    UNIQUE (campanha_id, nome)
);
CREATE TABLE IF NOT EXISTS cadastros_campanha (
    campanha_id INTEGER NOT NULL,
    numero TEXT NOT NULL,
    maco_id INTEGER,
    ordem INTEGER,
    cadastrado_em TEXT,
    PRIMARY KEY (campanha_id, numero)
);
CREATE TABLE IF NOT EXISTS bingos (
    id INTEGER PRIMARY KEY,
    campanha_id INTEGER NOT NULL,
    criado_em TEXT,
    encerrado_em TEXT,
    sorteio_atual INTEGER DEFAULT 0,
    ultima_bola INTEGER
);
CREATE TABLE IF NOT EXISTS premios_bingo (
    bingo_id INTEGER NOT NULL,
    ordem INTEGER NOT NULL,
    nome TEXT NOT NULL,
    PRIMARY KEY (bingo_id, ordem)
);
CREATE TABLE IF NOT EXISTS cadastros (
    bingo_id INTEGER NOT NULL,
    numero TEXT NOT NULL,
    PRIMARY KEY (bingo_id, numero)
);
CREATE TABLE IF NOT EXISTS bolas (
    bingo_id INTEGER NOT NULL,
    numero INTEGER NOT NULL,
    PRIMARY KEY (bingo_id, numero)
);
CREATE TABLE IF NOT EXISTS resultados (
    bingo_id INTEGER NOT NULL,
    ordem INTEGER NOT NULL,
    nome TEXT NOT NULL,
    bolas TEXT NOT NULL,
    vencedoras TEXT NOT NULL,
    PRIMARY KEY (bingo_id, ordem)
);
CREATE INDEX IF NOT EXISTS idx_bingos_campanha ON bingos(campanha_id);
CREATE INDEX IF NOT EXISTS idx_folhas_campanha_lote ON folhas(campanha_id, lote_numero);
CREATE INDEX IF NOT EXISTS idx_macos_campanha ON macos(campanha_id);
CREATE INDEX IF NOT EXISTS idx_cadastros_campanha_maco ON cadastros_campanha(campanha_id, maco_id, ordem);
"""

app = Flask(__name__)
app.secret_key = os.environ.get("FLASK_SECRET_KEY", "bingo-campanhas-local-key-2026")


# ---------- Banco de dados ----------

def db():
    if "db" not in g:
        g.db = sqlite3.connect(DB)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def fechar_db(exc):
    conexao = g.pop("db", None)
    if conexao:
        conexao.close()


def criar_schema(conexao):
    conexao.executescript(SCHEMA)
    conexao.execute("INSERT OR IGNORE INTO config (id, campanha_aberta) VALUES (1, NULL)")


def iniciar_banco():
    os.makedirs(PASTA_IMAGENS, exist_ok=True)
    os.makedirs(PASTA_BACKUPS, exist_ok=True)
    c = sqlite3.connect(DB)
    criar_schema(c)
    for sql in (
        "ALTER TABLE campanhas ADD COLUMN encerrada INTEGER DEFAULT 0",
        "ALTER TABLE cadastros_campanha ADD COLUMN cadastrado_em TEXT",
        "ALTER TABLE cadastros_campanha ADD COLUMN maco_id INTEGER",
        "ALTER TABLE cadastros_campanha ADD COLUMN ordem INTEGER",
    ):
        try:
            c.execute(sql)
        except sqlite3.OperationalError:
            pass
    try:
        c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_folhas_cartela ON folhas(campanha_id, numeros)")
    except sqlite3.IntegrityError:
        print("Aviso: há cartelas repetidas dentro de uma campanha neste banco. Verifique antes de gerar lotes.")
    c.commit()
    c.close()


# ---------- Numeração das folhas ----------

def numero_valido(n):
    nz = [d for d in f"{n:06d}" if d != "0"]
    return len(nz) >= 3 and len(set(nz)) >= 2


def numeros_do_lote(inicio):
    numeros = []
    n = inicio
    while len(numeros) < TAMANHO_LOTE and n <= NUMERO_MAXIMO:
        if numero_valido(n):
            numeros.append(n)
        n += 1
    return numeros, n


def intervalo_proximo_lote(proximo):
    numeros, _ = numeros_do_lote(proximo)
    if not numeros:
        return None
    return numeros[0], numeros[-1]


# ---------- Cartelas ----------

def nova_cartela():
    numeros = []
    for inicio, fim in FAIXAS:
        numeros += sorted(random.sample(range(inicio, fim + 1), 4))
    return numeros


def cartelas_usadas(c, cid):
    return {tuple(json.loads(r["numeros"])) for r in
            c.execute("SELECT numeros FROM folhas WHERE campanha_id = ?", (cid,))}


def normalizar_codigo(texto):
    base = re.split(r"[-# ]", str(texto).strip())[0]
    return base.zfill(6) if re.fullmatch(r"[0-9]{1,6}", base) else None


def formatar_colunas_cartela(cartela):
    return [[f"{n:02d}" for n in cartela[j * 4:(j + 1) * 4]] for j in range(5)]


# ---------- Campanhas, lotes, maços e bingos ----------

def campanha_aberta(c):
    r = c.execute(
        "SELECT c.* FROM campanhas c JOIN config g ON g.campanha_aberta = c.id WHERE g.id = 1"
    ).fetchone()
    return dict(r) if r else None


def bingo_aberto(c, cid):
    r = c.execute(
        "SELECT * FROM bingos WHERE campanha_id = ? AND encerrado_em IS NULL ORDER BY id DESC LIMIT 1",
        (cid,),
    ).fetchone()
    return dict(r) if r else None


def bingo_existente(c, cid):
    return c.execute("SELECT 1 FROM bingos WHERE campanha_id = ? LIMIT 1", (cid,)).fetchone() is not None


def lotes_da_campanha(c, cid):
    return c.execute(
        "SELECT * FROM lotes_impressao WHERE campanha_id = ? ORDER BY numero", (cid,)
    ).fetchall()


def premios_configurados(camp):
    return json.loads(camp["premios_impressao"] or "[]")


def maco_aberto(c, cid):
    r = c.execute(
        "SELECT * FROM macos WHERE campanha_id = ? AND fechado_em IS NULL ORDER BY id DESC LIMIT 1",
        (cid,),
    ).fetchone()
    return dict(r) if r else None


def obter_ou_criar_maco(c, cid, nome, criado_em=None, fechado_em=None):
    nome_limpo = str(nome).strip()
    existente = c.execute(
        "SELECT * FROM macos WHERE campanha_id = ? AND nome = ?", (cid, nome_limpo)
    ).fetchone()
    if existente:
        return dict(existente)
    if criado_em:
        mid = c.execute(
            "INSERT INTO macos (campanha_id, nome, criado_em, fechado_em) VALUES (?, ?, ?, ?)",
            (cid, nome_limpo, criado_em, fechado_em),
        ).lastrowid
    else:
        mid = c.execute(
            "INSERT INTO macos (campanha_id, nome, criado_em, fechado_em) "
            "VALUES (?, ?, datetime('now', '-3 hours'), ?)",
            (cid, nome_limpo, fechado_em),
        ).lastrowid
    return dict(c.execute("SELECT * FROM macos WHERE id = ?", (mid,)).fetchone())


def proxima_ordem_maco(c, cid, mid):
    return c.execute(
        "SELECT COALESCE(MAX(ordem), 0) + 1 FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ?",
        (cid, mid),
    ).fetchone()[0]


def reordenar_maco(c, cid, mid):
    linhas = c.execute(
        "SELECT numero FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ? "
        "ORDER BY COALESCE(ordem, 999999999), rowid",
        (cid, mid),
    ).fetchall()
    for idx, r in enumerate(linhas, start=1):
        c.execute(
            "UPDATE cadastros_campanha SET ordem = ? WHERE campanha_id = ? AND numero = ?",
            (idx, cid, r["numero"]),
        )


def gerar_lote(c, cid, qtd_cartelas, proximo_atual, numero_lote, usadas):
    numeros, proximo = numeros_do_lote(proximo_atual)
    if not numeros:
        raise ValueError("Numeração de folhas esgotada")
    c.execute(
        "INSERT INTO lotes_impressao (campanha_id, numero, inicio, fim, gerado_em) "
        "VALUES (?, ?, ?, ?, datetime('now', '-3 hours'))",
        (cid, numero_lote, numeros[0], numeros[-1]),
    )
    registros_folhas = []
    for n in numeros:
        while True:
            cartela = nova_cartela()
            tupla_cartela = tuple(cartela)
            if tupla_cartela not in usadas:
                break
        usadas.add(tupla_cartela)
        registros_folhas.append((cid, f"{n:06d}", numero_lote, qtd_cartelas, json.dumps(cartela)))

    c.executemany(
        "INSERT INTO folhas (campanha_id, numero, lote_numero, qtd_cartelas, numeros) "
        "VALUES (?, ?, ?, ?, ?)",
        registros_folhas,
    )
    return numeros[0], numeros[-1], proximo


def situacao(c, cid, bid, sorteadas):
    conjunto = set(sorteadas)
    faltam = {n: 0 for n in range(1, 6)}
    vencedoras = []
    vencedoras_info = []
    linhas = c.execute(
        "SELECT f.numero, f.lote_numero, f.qtd_cartelas, f.numeros, "
        "m.nome AS maco_nome, cc.ordem AS maco_ordem "
        "FROM cadastros k "
        "JOIN folhas f ON f.campanha_id = ? AND f.numero = k.numero "
        "LEFT JOIN cadastros_campanha cc ON cc.campanha_id = f.campanha_id AND cc.numero = f.numero "
        "LEFT JOIN macos m ON m.id = cc.maco_id "
        "WHERE k.bingo_id = ? ORDER BY f.numero",
        (cid, bid),
    ).fetchall()
    for r in linhas:
        cartela = json.loads(r["numeros"])
        falta = NUMEROS_POR_CARTELA - sum(1 for x in cartela if x in conjunto)
        if falta == 0:
            vencedoras.append(r["numero"])
            vencedoras_info.append({
                "numero": r["numero"],
                "lote": r["lote_numero"],
                "qtd": r["qtd_cartelas"],
                "maco_nome": r["maco_nome"],
                "maco_ordem": r["maco_ordem"],
                "colunas": formatar_colunas_cartela(cartela),
            })
        elif falta <= 5:
            faltam[falta] += 1
    return vencedoras, vencedoras_info, faltam, len(linhas)


def premios_do_bingo(c, bid):
    return [r["nome"] for r in c.execute(
        "SELECT nome FROM premios_bingo WHERE bingo_id = ? ORDER BY ordem", (bid,))]


def bolas_do_bingo(c, bid):
    return [r["numero"] for r in c.execute(
        "SELECT numero FROM bolas WHERE bingo_id = ? ORDER BY rowid ASC", (bid,))]


def registrar_resultado(c, cid, bingo):
    premios = premios_do_bingo(c, bingo["id"])
    ordem = bingo["sorteio_atual"]
    if ordem < len(premios):
        sorteadas = bolas_do_bingo(c, bingo["id"])
        vencedoras, _, _, _ = situacao(c, cid, bingo["id"], sorteadas)
        c.execute(
            "INSERT OR REPLACE INTO resultados (bingo_id, ordem, nome, bolas, vencedoras) "
            "VALUES (?, ?, ?, ?, ?)",
            (bingo["id"], ordem, premios[ordem], json.dumps(sorteadas), json.dumps(vencedoras)),
        )


def vencedoras_detalhe(c, cid, lista_json):
    detalhe = []
    for numero in json.loads(lista_json):
        q = c.execute(
            "SELECT f.qtd_cartelas, m.nome AS maco_nome, cc.ordem AS maco_ordem "
            "FROM folhas f "
            "LEFT JOIN cadastros_campanha cc ON cc.campanha_id = f.campanha_id AND cc.numero = f.numero "
            "LEFT JOIN macos m ON m.id = cc.maco_id "
            "WHERE f.campanha_id = ? AND f.numero = ?",
            (cid, numero),
        ).fetchone()
        detalhe.append({
            "numero": numero,
            "qtd": q["qtd_cartelas"] if q else 0,
            "maco_nome": q["maco_nome"] if q else None,
            "maco_ordem": q["maco_ordem"] if q else None,
        })
    return detalhe


def total_cadastradas_campanha(c, cid):
    return c.execute(
        "SELECT COUNT(*) FROM cadastros_campanha WHERE campanha_id = ?", (cid,)
    ).fetchone()[0]


def resumo_por_lote(c, cid):
    linhas = c.execute(
        "SELECT f.lote_numero AS lote, COUNT(*) AS total, COUNT(k.numero) AS cadastradas "
        "FROM folhas f LEFT JOIN cadastros_campanha k "
        "ON k.campanha_id = f.campanha_id AND k.numero = f.numero "
        "WHERE f.campanha_id = ? GROUP BY f.lote_numero ORDER BY f.lote_numero",
        (cid,),
    ).fetchall()
    return [{"lote": r["lote"], "cadastradas": r["cadastradas"], "total": r["total"]} for r in linhas]


def resumo_macos(c, cid):
    linhas = c.execute(
        "SELECT m.id, m.nome, m.criado_em, m.fechado_em, COUNT(k.numero) AS total "
        "FROM macos m LEFT JOIN cadastros_campanha k "
        "ON k.campanha_id = m.campanha_id AND k.maco_id = m.id "
        "WHERE m.campanha_id = ? "
        "GROUP BY m.id "
        "ORDER BY (m.fechado_em IS NULL) DESC, m.id DESC",
        (cid,),
    ).fetchall()
    return [dict(r) for r in linhas]


def base_ctx(c, tela, msg=None):
    mensagens = get_flashed_messages()
    aviso = msg if msg else (mensagens[0] if mensagens else None)
    camp = campanha_aberta(c)
    return {
        "tela": tela,
        "msg": aviso,
        "camp": camp,
        "encerrada": bool(camp and camp["encerrada"]),
        "pasta_backups": PASTA_BACKUPS,
    }


def contexto_lotes(c, camp, msg=None):
    ctx = base_ctx(c, "lotes", msg)
    lotes = lotes_da_campanha(c, camp["id"])
    ultimo = lotes[-1]["numero"] if lotes else 0
    intervalo = intervalo_proximo_lote(camp["proximo_numero"])
    cadastradas_por_lote = {r["lote"]: r["cadastradas"] for r in resumo_por_lote(c, camp["id"])}
    ctx.update(
        pode_apagar=(not camp["encerrada"]) and not bingo_existente(c, camp["id"]),
        lotes=[{
            "numero": l["numero"],
            "inicio": f"{l['inicio']:06d}",
            "fim": f"{l['fim']:06d}",
            "gerado_em": l["gerado_em"],
            "cadastradas": cadastradas_por_lote.get(l["numero"], 0),
        } for l in reversed(lotes)],
        proximo_lote=ultimo + 1,
        esgotado=intervalo is None,
        proximo_inicio=f"{intervalo[0]:06d}" if intervalo else "",
        proximo_fim=f"{intervalo[1]:06d}" if intervalo else "",
        config_ok=camp["qtd_cartelas"] is not None,
        max_lotes=MAX_LOTES_POR_VEZ,
    )
    return ctx


def guard_ativa(c):
    camp = campanha_aberta(c)
    if camp is None:
        flash("Abra uma campanha primeiro")
        return None, redirect(url_for("home"))
    return camp, None


def guard_nao_encerrada(c):
    camp, resp = guard_ativa(c)
    if resp:
        return None, resp
    if camp["encerrada"]:
        flash("Campanha encerrada: disponível apenas para consulta e backup.")
        return None, redirect(url_for("hub_pagina"))
    return camp, None


# ---------- Backup e importação ----------

def copiar_linhas(origem, destino, tabela, where, params):
    cur = origem.execute(f"SELECT * FROM {tabela} {where}", params)
    colunas = [d[0] for d in cur.description]
    linhas = [tuple(r) for r in cur.fetchall()]
    if not linhas:
        return
    marcas = ",".join("?" * len(colunas))
    destino.executemany(
        f"INSERT OR IGNORE INTO {tabela} ({','.join(colunas)}) VALUES ({marcas})", linhas
    )


def exportar_campanha(c, camp):
    os.makedirs(PASTA_BACKUPS, exist_ok=True)
    cid = camp["id"]
    nome_zip = f"backup_{slug(camp['nome'])}_{datetime.now().strftime('%Y-%m-%d_%H%M%S')}.zip"
    caminho_zip = os.path.join(PASTA_BACKUPS, nome_zip)
    pasta_tmp = tempfile.mkdtemp()
    try:
        caminho_db = os.path.join(pasta_tmp, "campanha.db")
        destino = sqlite3.connect(caminho_db)
        criar_schema(destino)
        copiar_linhas(c, destino, "campanhas", "WHERE id = ?", (cid,))
        copiar_linhas(c, destino, "lotes_impressao", "WHERE campanha_id = ?", (cid,))
        copiar_linhas(c, destino, "folhas", "WHERE campanha_id = ?", (cid,))
        copiar_linhas(c, destino, "macos", "WHERE campanha_id = ?", (cid,))
        copiar_linhas(c, destino, "cadastros_campanha", "WHERE campanha_id = ?", (cid,))
        copiar_linhas(c, destino, "bingos", "WHERE campanha_id = ?", (cid,))
        for tabela in ("premios_bingo", "cadastros", "bolas", "resultados"):
            copiar_linhas(c, destino, tabela,
                          "WHERE bingo_id IN (SELECT id FROM bingos WHERE campanha_id = ?)", (cid,))
        destino.commit()
        destino.close()
        with zipfile.ZipFile(caminho_zip, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.write(caminho_db, "campanha.db")
            for nome_img in (camp["img_esq"], camp["img_dir"]):
                caminho = caminho_imagem(nome_img)
                if caminho:
                    zf.write(caminho, f"imagens/{nome_img}")
    finally:
        shutil.rmtree(pasta_tmp, ignore_errors=True)
    return caminho_zip


def copiar_imagem(nome_origem, cid, lado, pasta_origem):
    if not nome_origem:
        return None
    origem = os.path.join(pasta_origem, nome_origem)
    if not os.path.exists(origem):
        return None
    ext = os.path.splitext(nome_origem)[1].lower()
    nome = f"campanha_{cid}_{lado}{ext}"
    shutil.copy(origem, os.path.join(PASTA_IMAGENS, nome))
    return nome


def extrair_zip_seguro(zf, destino):
    destino_abs = os.path.realpath(destino)
    for membro in zf.namelist():
        alvo = os.path.realpath(os.path.join(destino_abs, membro))
        if not (alvo == destino_abs or alvo.startswith(destino_abs + os.sep)):
            raise ValueError("Arquivo ZIP contém caminhos inválidos.")
    zf.extractall(destino_abs)


def tabela_existe(conexao, nome):
    return conexao.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (nome,)
    ).fetchone() is not None


def conflitos_mesclagem(c, origem, oid, cid):
    conflitos = []
    lotes_local = {}
    folhas_local = {}
    cartelas_local = {}
    if cid is not None:
        for r in c.execute("SELECT numero, inicio, fim FROM lotes_impressao WHERE campanha_id = ?", (cid,)):
            lotes_local[r["numero"]] = (r["inicio"], r["fim"])
        for r in c.execute("SELECT numero, numeros FROM folhas WHERE campanha_id = ?", (cid,)):
            folhas_local[r["numero"]] = r["numeros"]
            cartelas_local[r["numeros"]] = r["numero"]

    for l in origem.execute("SELECT * FROM lotes_impressao WHERE campanha_id = ?", (oid,)).fetchall():
        if l["numero"] in lotes_local and lotes_local[l["numero"]] != (l["inicio"], l["fim"]):
            conflitos.append(f"lote {l['numero']} tem folhas diferentes nos dois computadores")

    cartelas_origem = {}
    for f in origem.execute("SELECT * FROM folhas WHERE campanha_id = ?", (oid,)).fetchall():
        numero, cartela = f["numero"], f["numeros"]
        if numero in folhas_local:
            if folhas_local[numero] != cartela:
                conflitos.append(f"folha {numero} tem cartela diferente nos dois computadores")
        elif cartela in cartelas_local:
            conflitos.append(f"cartela da folha {numero} é igual à da folha {cartelas_local[cartela]}")
        elif cartela in cartelas_origem:
            conflitos.append(f"cartela da folha {numero} é igual à da folha {cartelas_origem[cartela]} no próprio backup")
        cartelas_origem[cartela] = numero
    return conflitos


def mesclar_campanha(c, origem, pasta_imagens_origem):
    camp_o = origem.execute("SELECT * FROM campanhas LIMIT 1").fetchone()
    if camp_o is None:
        return "O arquivo não contém nenhuma campanha."
    oid = camp_o["id"]
    encerrada_origem = bool(camp_o["encerrada"]) if "encerrada" in camp_o.keys() else False

    local = c.execute("SELECT * FROM campanhas WHERE nome = ?", (camp_o["nome"],)).fetchone()

    conflitos = conflitos_mesclagem(c, origem, oid, local["id"] if local else None)
    if conflitos:
        mostrados = "; ".join(conflitos[:10])
        extra = f" (e mais {len(conflitos) - 10})" if len(conflitos) > 10 else ""
        return (f"Importação recusada: {len(conflitos)} conflito(s) de cartelas ou lotes. "
                f"Nada foi gravado. {mostrados}{extra}. "
                f"Isso acontece quando lotes foram gerados em mais de um computador. "
                f"Gere os lotes em um único computador.")

    if local is None:
        cid = c.execute(
            "INSERT INTO campanhas (nome, criado_em, proximo_numero) VALUES (?, ?, ?)",
            (camp_o["nome"], camp_o["criado_em"], camp_o["proximo_numero"]),
        ).lastrowid
        local = c.execute("SELECT * FROM campanhas WHERE id = ?", (cid,)).fetchone()
        acao = "importada"
    else:
        cid = local["id"]
        acao = "mesclada"

    folhas_antes = c.execute("SELECT COUNT(*) FROM folhas WHERE campanha_id = ?", (cid,)).fetchone()[0]
    lotes_antes = c.execute("SELECT COUNT(*) FROM lotes_impressao WHERE campanha_id = ?", (cid,)).fetchone()[0]

    c.execute(
        "UPDATE campanhas SET proximo_numero = MAX(proximo_numero, ?) WHERE id = ?",
        (camp_o["proximo_numero"], cid),
    )
    if encerrada_origem:
        c.execute("UPDATE campanhas SET encerrada = 1 WHERE id = ?", (cid,))

    if local["qtd_cartelas"] is None and camp_o["qtd_cartelas"] is not None:
        img_esq = copiar_imagem(camp_o["img_esq"], cid, "esq", pasta_imagens_origem)
        img_dir = copiar_imagem(camp_o["img_dir"], cid, "dir", pasta_imagens_origem)
        c.execute(
            "UPDATE campanhas SET qtd_cartelas = ?, premios_impressao = ?, img_esq = ?, img_dir = ? WHERE id = ?",
            (camp_o["qtd_cartelas"], camp_o["premios_impressao"], img_esq, img_dir, cid),
        )

    for l in origem.execute("SELECT * FROM lotes_impressao WHERE campanha_id = ?", (oid,)).fetchall():
        c.execute(
            "INSERT OR IGNORE INTO lotes_impressao (campanha_id, numero, inicio, fim, gerado_em) "
            "VALUES (?, ?, ?, ?, ?)",
            (cid, l["numero"], l["inicio"], l["fim"], l["gerado_em"]),
        )

    for f in origem.execute("SELECT * FROM folhas WHERE campanha_id = ?", (oid,)).fetchall():
        c.execute(
            "INSERT OR IGNORE INTO folhas (campanha_id, numero, lote_numero, qtd_cartelas, numeros) "
            "VALUES (?, ?, ?, ?, ?)",
            (cid, f["numero"], f["lote_numero"], f["qtd_cartelas"], f["numeros"]),
        )

    mapa_macos = {}
    if tabela_existe(origem, "macos"):
        for m in origem.execute("SELECT * FROM macos WHERE campanha_id = ? ORDER BY id", (oid,)).fetchall():
            maco_local = obter_ou_criar_maco(
                c, cid, m["nome"], criado_em=m["criado_em"], fechado_em=m["fechado_em"]
            )
            if m["fechado_em"] and maco_local["fechado_em"] is None:
                c.execute(
                    "UPDATE macos SET fechado_em = ? WHERE id = ?", (m["fechado_em"], maco_local["id"])
                )
            mapa_macos[m["id"]] = maco_local["id"]

    if tabela_existe(origem, "cadastros_campanha"):
        cols_k = [r[1] for r in origem.execute("PRAGMA table_info(cadastros_campanha)")]
        campo_data = "cadastrado_em" if "cadastrado_em" in cols_k else "NULL"
        campo_maco = "maco_id" if "maco_id" in cols_k else "NULL"
        campo_ordem = "ordem" if "ordem" in cols_k else "NULL"
        macos_afetados = set()
        for k in origem.execute(
            f"SELECT numero, {campo_data} AS cadastrado_em, {campo_maco} AS maco_id, {campo_ordem} AS ordem "
            f"FROM cadastros_campanha WHERE campanha_id = ? ORDER BY COALESCE({campo_ordem}, rowid)",
            (oid,),
        ).fetchall():
            novo_maco_id = mapa_macos.get(k["maco_id"]) if k["maco_id"] is not None else None
            ordem_val = k["ordem"]
            if novo_maco_id is not None and ordem_val is None:
                ordem_val = proxima_ordem_maco(c, cid, novo_maco_id)
            cur = c.execute(
                "INSERT OR IGNORE INTO cadastros_campanha "
                "(campanha_id, numero, maco_id, ordem, cadastrado_em) VALUES (?, ?, ?, ?, ?)",
                (cid, k["numero"], novo_maco_id, ordem_val, k["cadastrado_em"]),
            )
            if cur.rowcount and novo_maco_id is not None:
                macos_afetados.add(novo_maco_id)
        for mid in macos_afetados:
            reordenar_maco(c, cid, mid)

    mapa = {}
    bingo_aberto_ignorado = False
    for b in origem.execute("SELECT * FROM bingos WHERE campanha_id = ?", (oid,)).fetchall():
        existente = c.execute(
            "SELECT id FROM bingos WHERE campanha_id = ? AND criado_em = ?", (cid, b["criado_em"])
        ).fetchone()
        if existente:
            mapa[b["id"]] = existente["id"]
            continue
        if b["encerrado_em"] is None and bingo_aberto(c, cid):
            bingo_aberto_ignorado = True
            continue
        novo = c.execute(
            "INSERT INTO bingos (campanha_id, criado_em, encerrado_em, sorteio_atual, ultima_bola) "
            "VALUES (?, ?, ?, ?, ?)",
            (cid, b["criado_em"], b["encerrado_em"], b["sorteio_atual"], b["ultima_bola"]),
        ).lastrowid
        mapa[b["id"]] = novo
        for p in origem.execute("SELECT * FROM premios_bingo WHERE bingo_id = ?", (b["id"],)).fetchall():
            c.execute(
                "INSERT OR IGNORE INTO premios_bingo (bingo_id, ordem, nome) VALUES (?, ?, ?)",
                (novo, p["ordem"], p["nome"]),
            )

    for ob, nb in mapa.items():
        for k in origem.execute("SELECT * FROM cadastros WHERE bingo_id = ?", (ob,)).fetchall():
            c.execute("INSERT OR IGNORE INTO cadastros (bingo_id, numero) VALUES (?, ?)", (nb, k["numero"]))
        for bl in origem.execute("SELECT * FROM bolas WHERE bingo_id = ?", (ob,)).fetchall():
            c.execute("INSERT OR IGNORE INTO bolas (bingo_id, numero) VALUES (?, ?)", (nb, bl["numero"]))
        for r in origem.execute("SELECT * FROM resultados WHERE bingo_id = ?", (ob,)).fetchall():
            c.execute(
                "INSERT OR IGNORE INTO resultados (bingo_id, ordem, nome, bolas, vencedoras) "
                "VALUES (?, ?, ?, ?, ?)",
                (nb, r["ordem"], r["nome"], r["bolas"], r["vencedoras"]),
            )

    folhas_depois = c.execute("SELECT COUNT(*) FROM folhas WHERE campanha_id = ?", (cid,)).fetchone()[0]
    lotes_depois = c.execute("SELECT COUNT(*) FROM lotes_impressao WHERE campanha_id = ?", (cid,)).fetchone()[0]
    aviso = (" (Aviso: o bingo em andamento do backup foi ignorado porque já há um bingo aberto aqui.)"
             if bingo_aberto_ignorado else "")
    return (f"Campanha '{camp_o['nome']}' {acao}: "
            f"{folhas_depois - folhas_antes} folhas novas e {lotes_depois - lotes_antes} lotes novos.{aviso}")


# ---------- Utilidades de arquivo ----------

def caminho_imagem(nome):
    if not nome:
        return None
    caminho = os.path.join(PASTA_IMAGENS, nome)
    return caminho if os.path.exists(caminho) else None


def slug(texto):
    s = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_")
    return s or "campanha"


# ---------- PDF ----------

def tamanho_que_cabe(fonte, texto, largura_max, altura_max):
    largura_base = stringWidth(texto, fonte, 1)
    if largura_base <= 0:
        return 6
    tamanho = min(largura_max / largura_base, altura_max * 0.9 / 0.72)
    return tamanho * REDUCAO_FONTE


def codigo_barras_exato(numero):
    base = code128.Code128(numero, barHeight=CODIGO_ALTURA, barWidth=1.0)
    if base.width > 0:
        bar_width = CODIGO_LARGURA / base.width
        return code128.Code128(numero, barHeight=CODIGO_ALTURA, barWidth=bar_width)
    return base


def ajustar_titulo_premio(texto, largura_max):
    palavras = texto.split()
    if not palavras:
        return [], 0

    for tam in (10, 9, 8.5, 8):
        if stringWidth(texto, FONTE_TEXTO, tam) <= largura_max:
            return [texto], tam

    tam = 7.5
    while tam >= 3.0:
        maior_palavra = max(stringWidth(p, FONTE_TEXTO, tam) for p in palavras)
        if maior_palavra <= largura_max:
            linhas = simpleSplit(texto, FONTE_TEXTO, tam, largura_max)
            if len(linhas) <= 2:
                return linhas, tam
        tam -= 0.25

    return simpleSplit(texto, FONTE_TEXTO, 3.0, largura_max)[:2], 3.0


def desenhar_texto_com_lote(pdf, numero, lote, y, tamanho, centro_x):
    sufixo = f" #{lote:02d}"
    tamanho_lote = tamanho * REDUCAO_LOTE
    largura_numero = stringWidth(numero, FONTE_NUMEROS, tamanho)
    largura_lote = stringWidth(sufixo, FONTE_NUMEROS, tamanho_lote)
    x = centro_x - (largura_numero + largura_lote) / 2
    pdf.setFont(FONTE_NUMEROS, tamanho)
    pdf.drawString(x, y, numero)
    pdf.setFont(FONTE_NUMEROS, tamanho_lote)
    pdf.drawString(x + largura_numero, y, sufixo)


def desenhar_cartela(pdf, x, y, w, h, numeros, titulo_premio, titulos_cache):
    letras = ["B", "I", "N", "G", "O"]
    topo = y + h
    largura_util = w - 4 * mm

    if titulo_premio:
        if titulo_premio not in titulos_cache:
            titulos_cache[titulo_premio] = ajustar_titulo_premio(titulo_premio, largura_util)
        linhas_titulo, tamanho_titulo = titulos_cache[titulo_premio]
    else:
        linhas_titulo, tamanho_titulo = [], 0

    altura_titulo = (7.5 * mm if len(linhas_titulo) > 1 else 6 * mm) if linhas_titulo else 0
    espaco_titulo = 1 * mm if linhas_titulo else 0

    if linhas_titulo:
        pdf.setLineWidth(0.8)
        pdf.rect(x, topo - altura_titulo, w, altura_titulo)
        pdf.setFont(FONTE_TEXTO, tamanho_titulo)
        entrelinha = tamanho_titulo * 1.15
        bloco_h = len(linhas_titulo) * entrelinha
        base_texto = topo - altura_titulo + (altura_titulo - bloco_h) / 2 + (entrelinha - tamanho_titulo * 0.72) / 2
        for idx, linha in enumerate(reversed(linhas_titulo)):
            pdf.drawCentredString(x + w / 2, base_texto + idx * entrelinha, linha)

    topo_grade = topo - altura_titulo - espaco_titulo
    h_grade = topo_grade - y
    altura_cabecalho = h_grade * 0.24
    altura_linha = (h_grade - altura_cabecalho) / 4
    largura_celula = w / 5
    base = topo_grade - altura_cabecalho

    tamanho_letra = tamanho_que_cabe(FONTE_TEXTO, "B", largura_celula * 0.8, altura_cabecalho * 0.9)
    pdf.setLineWidth(0.8)
    pdf.setFont(FONTE_TEXTO, tamanho_letra)
    for j, letra in enumerate(letras):
        cx = x + j * largura_celula
        pdf.rect(cx, base, largura_celula, altura_cabecalho)
        pdf.drawCentredString(
            cx + largura_celula / 2,
            base + (altura_cabecalho - tamanho_letra * 0.72) / 2,
            letra,
        )

    tamanho_numero = tamanho_que_cabe(FONTE_NUMEROS, "00", largura_celula * 0.85, altura_linha * 0.9)
    pdf.setFont(FONTE_NUMEROS, tamanho_numero)
    for r in range(4):
        for j in range(5):
            cx = x + j * largura_celula
            cy = base - (r + 1) * altura_linha
            pdf.rect(cx, cy, largura_celula, altura_linha)
            numero = numeros[j * 4 + r]
            pdf.drawCentredString(
                cx + largura_celula / 2,
                cy + (altura_linha - tamanho_numero * 0.72) / 2,
                f"{numero:02d}",
            )


def preparar_imagem_canhoto(caminho):
    if not caminho:
        return None
    leitor = ImageReader(caminho)
    iw, ih = leitor.getSize()
    escala = min(IMAGEM_LARGURA / iw, IMAGEM_ALTURA_MAX / ih)
    return leitor, iw * escala, ih * escala


def desenhar_imagem_canhoto(pdf, img_info, x_esquerda, centro_y):
    leitor, largura, altura = img_info
    pdf.drawImage(
        leitor,
        x_esquerda,
        centro_y - altura / 2,
        width=largura,
        height=altura,
        mask="auto",
    )


def gerar_pdf(folhas, camp, progresso=None, destino=None):
    premios = premios_configurados(camp)
    img_esq_info = preparar_imagem_canhoto(caminho_imagem(camp["img_esq"]))
    img_dir_info = preparar_imagem_canhoto(caminho_imagem(camp["img_dir"]))
    titulos_cache = {}

    buffer = BytesIO() if destino is None else None
    largura, altura = PAGINA_LARGURA, PAGINA_ALTURA
    pdf = canvas.Canvas(buffer if destino is None else destino, pagesize=(largura, altura))
    total_folhas = len(folhas)

    margem = 6 * mm
    gap_h = 4 * mm
    gap_v = 4 * mm
    y_divisao = ALTURA_CANHOTO
    topo_area = altura - FAIXA_TOPO
    base_area = y_divisao + 4 * mm
    largura_card = (largura - 2 * margem - gap_h) / 2
    centro_canhoto_y = CODIGO_Y + CODIGO_ALTURA / 2

    for indice, f in enumerate(folhas, start=1):
        cartela = json.loads(f["numeros"])
        qtd = f["qtd_cartelas"]
        numero = f["numero"]
        lote = f["lote_numero"]

        desenhar_texto_com_lote(pdf, numero, lote, altura - 8 * mm, 16, largura / 2)

        linhas = max(1, -(-qtd // 2))
        altura_card = min(
            95 * mm,
            (topo_area - base_area - (linhas - 1) * gap_v) / linhas,
        )

        for i in range(qtd):
            coluna = i % 2
            linha = i // 2
            cartelas_na_linha = qtd - linha * 2
            if coluna == 0 and cartelas_na_linha == 1:
                x = (largura - largura_card) / 2
            else:
                x = margem + coluna * (largura_card + gap_h)
            y = topo_area - (linha + 1) * altura_card - linha * gap_v
            premio = premios[i] if i < len(premios) else ""
            desenhar_cartela(pdf, x, y, largura_card, altura_card, cartela, premio, titulos_cache)

        pdf.setLineWidth(0.8)
        pdf.setDash(4, 3)
        pdf.line(margem, y_divisao, largura - margem, y_divisao)
        pdf.setDash()

        if img_esq_info:
            desenhar_imagem_canhoto(pdf, img_esq_info, margem, centro_canhoto_y)
        if img_dir_info:
            desenhar_imagem_canhoto(pdf, img_dir_info, largura - margem - IMAGEM_LARGURA, centro_canhoto_y)

        codigo = codigo_barras_exato(numero)
        codigo.drawOn(pdf, largura / 2 - codigo.width / 2, CODIGO_Y)

        desenhar_texto_com_lote(pdf, numero, lote, 10 * mm, 14, largura / 2)

        pdf.showPage()
        if progresso:
            progresso(indice, total_folhas)

    pdf.save()
    if destino is not None:
        return destino
    buffer.seek(0)
    return buffer


# ---------- Telas: campanhas ----------

@app.get("/")
def home():
    c = db()
    ctx = base_ctx(c, "lista")
    campanhas = []
    for r in c.execute("SELECT * FROM campanhas ORDER BY id").fetchall():
        d = dict(r)
        d["lotes"] = c.execute(
            "SELECT COUNT(*) FROM lotes_impressao WHERE campanha_id = ?", (d["id"],)
        ).fetchone()[0]
        if d["encerrada"]:
            d["situacao"] = "Encerrada"
        elif bingo_aberto(c, d["id"]):
            d["situacao"] = "Sorteio em andamento"
        elif bingo_existente(c, d["id"]):
            d["situacao"] = "Sorteio concluído"
        else:
            d["situacao"] = "Cadastro de cartelas"
        campanhas.append(d)
    ctx["campanhas"] = campanhas
    return render_template_string(PAGINA, **ctx)


@app.post("/campanhas/nova")
def campanha_nova():
    c = db()
    nome = request.form.get("nome", "").strip()
    if not nome:
        flash("Informe o nome da campanha")
        return redirect(url_for("home"))
    if c.execute("SELECT 1 FROM campanhas WHERE nome = ?", (nome,)).fetchone():
        flash("Já existe uma campanha com esse nome")
        return redirect(url_for("home"))
    ultima = c.execute("SELECT proximo_numero FROM campanhas ORDER BY id DESC LIMIT 1").fetchone()
    proximo = ultima["proximo_numero"] if ultima else NUMERO_INICIAL
    c.execute(
        "INSERT INTO campanhas (nome, criado_em, proximo_numero, encerrada) "
        "VALUES (?, datetime('now', '-3 hours'), ?, 0)",
        (nome, proximo),
    )
    c.commit()
    flash(f"Campanha '{nome}' criada. Clique em Abrir para começar.")
    return redirect(url_for("home"))


@app.post("/campanhas/<int:cid>/abrir")
def campanha_abrir(cid):
    c = db()
    if not c.execute("SELECT 1 FROM campanhas WHERE id = ?", (cid,)).fetchone():
        flash("Campanha não encontrada")
        return redirect(url_for("home"))
    c.execute("UPDATE config SET campanha_aberta = ? WHERE id = 1", (cid,))
    c.commit()
    return redirect(url_for("hub_pagina"))


@app.post("/campanhas/<int:cid>/apagar")
def campanha_apagar(cid):
    c = db()
    camp = c.execute("SELECT * FROM campanhas WHERE id = ?", (cid,)).fetchone()
    if not camp:
        flash("Campanha não encontrada")
        return redirect(url_for("home"))
    nome = camp["nome"]
    imagens = [camp["img_esq"], camp["img_dir"]]
    c.execute("BEGIN IMMEDIATE")
    try:
        ids = [r["id"] for r in c.execute("SELECT id FROM bingos WHERE campanha_id = ?", (cid,))]
        for bid in ids:
            for tabela in ("resultados", "bolas", "cadastros", "premios_bingo"):
                c.execute(f"DELETE FROM {tabela} WHERE bingo_id = ?", (bid,))
        c.execute("DELETE FROM bingos WHERE campanha_id = ?", (cid,))
        c.execute("DELETE FROM cadastros_campanha WHERE campanha_id = ?", (cid,))
        c.execute("DELETE FROM macos WHERE campanha_id = ?", (cid,))
        c.execute("DELETE FROM folhas WHERE campanha_id = ?", (cid,))
        c.execute("DELETE FROM lotes_impressao WHERE campanha_id = ?", (cid,))
        c.execute("UPDATE config SET campanha_aberta = NULL WHERE id = 1 AND campanha_aberta = ?", (cid,))
        c.execute("DELETE FROM campanhas WHERE id = ?", (cid,))
        c.commit()
    except Exception:
        c.rollback()
        raise
    # apaga as imagens da campanha, se nenhuma outra campanha usa o mesmo arquivo
    for arquivo in imagens:
        if not arquivo:
            continue
        em_uso = c.execute(
            "SELECT 1 FROM campanhas WHERE img_esq = ? OR img_dir = ? LIMIT 1", (arquivo, arquivo)
        ).fetchone()
        if not em_uso:
            try:
                os.remove(os.path.join(PASTA_IMAGENS, arquivo))
            except OSError:
                pass
    flash(f"Campanha '{nome}' apagada.")
    return redirect(url_for("home"))


@app.post("/campanha/voltar")
def campanha_voltar():
    c = db()
    c.execute("UPDATE config SET campanha_aberta = NULL WHERE id = 1")
    c.commit()
    return redirect(url_for("home"))


@app.post("/importar")
def importar_backup():
    arquivo = request.files.get("arquivo")
    if not arquivo or not arquivo.filename.lower().endswith(".zip"):
        flash("Escolha um arquivo de backup (.zip)")
        return redirect(url_for("home"))
    pasta_tmp = tempfile.mkdtemp()
    try:
        caminho_zip = os.path.join(pasta_tmp, "backup_recebido.zip")
        arquivo.save(caminho_zip)
        try:
            with zipfile.ZipFile(caminho_zip) as zf:
                if "campanha.db" not in zf.namelist():
                    flash("Arquivo inválido: não é um backup desta aplicação")
                    return redirect(url_for("home"))
                extrair_zip_seguro(zf, pasta_tmp)
        except (zipfile.BadZipFile, ValueError):
            flash("Arquivo de backup inválido ou corrompido")
            return redirect(url_for("home"))
        origem = sqlite3.connect(os.path.join(pasta_tmp, "campanha.db"))
        origem.row_factory = sqlite3.Row
        try:
            c = db()
            msg = mesclar_campanha(c, origem, os.path.join(pasta_tmp, "imagens"))
            if msg.startswith("Importação recusada"):
                c.rollback()
            else:
                c.commit()
        finally:
            origem.close()
    finally:
        shutil.rmtree(pasta_tmp, ignore_errors=True)
    flash(msg)
    return redirect(url_for("home"))


# ---------- Telas: dentro da campanha ----------

@app.get("/campanha")
def hub_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    ctx = base_ctx(c, "hub")
    ctx["total_lotes"] = len(lotes_da_campanha(c, camp["id"]))
    ctx["total_macos"] = len(resumo_macos(c, camp["id"]))
    ctx["config_ok"] = camp["qtd_cartelas"] is not None
    ctx["bingo"] = bingo_aberto(c, camp["id"])
    ctx["bingo_existe"] = bingo_existente(c, camp["id"])
    ctx["total_cadastradas"] = total_cadastradas_campanha(c, camp["id"])
    return render_template_string(PAGINA, **ctx)


@app.post("/campanha/backup")
def backup_campanha():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    caminho = exportar_campanha(c, camp)
    return send_file(caminho, as_attachment=True, download_name=os.path.basename(caminho))


@app.get("/campanha/configuracao")
def config_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    ctx = base_ctx(c, "config")
    ctx["cfg"] = {
        "qtd": camp["qtd_cartelas"],
        "premios": "\n".join(premios_configurados(camp)),
        "img_esq": camp["img_esq"],
        "img_dir": camp["img_dir"],
    }
    ctx["locked"] = camp["encerrada"] or len(lotes_da_campanha(c, camp["id"])) > 0
    return render_template_string(PAGINA, **ctx)


@app.post("/campanha/configuracao")
def config_salvar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    cid = camp["id"]
    if lotes_da_campanha(c, cid):
        flash("Configuração travada: já existem lotes gerados")
        return redirect(url_for("config_pagina"))
    try:
        qtd = int(request.form.get("qtd_cartelas", ""))
    except ValueError:
        qtd = 0
    if not 1 <= qtd <= 50:
        flash("A quantidade de cartelas deve ficar entre 1 e 50")
        return redirect(url_for("config_pagina"))
    premios = [p.strip() for p in request.form.get("premios", "").splitlines() if p.strip()]
    if not premios:
        flash("Informe pelo menos um prêmio")
        return redirect(url_for("config_pagina"))

    img_esq = camp["img_esq"]
    img_dir = camp["img_dir"]
    for campo, lado in (("img_esq", "esq"), ("img_dir", "dir")):
        arquivo = request.files.get(campo)
        if arquivo and arquivo.filename:
            ext = os.path.splitext(arquivo.filename)[1].lower()
            if ext in EXTENSOES_IMAGEM:
                nome = f"campanha_{cid}_{lado}{ext}"
                arquivo.save(os.path.join(PASTA_IMAGENS, nome))
                if lado == "esq":
                    img_esq = nome
                else:
                    img_dir = nome

    c.execute(
        "UPDATE campanhas SET qtd_cartelas = ?, premios_impressao = ?, img_esq = ?, img_dir = ? WHERE id = ?",
        (qtd, json.dumps(premios, ensure_ascii=False), img_esq, img_dir, cid),
    )
    c.commit()
    flash("Configuração salva")
    return redirect(url_for("config_pagina"))


@app.get("/campanha/lotes")
def lotes_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    return render_template_string(PAGINA, **contexto_lotes(c, camp))


@app.post("/campanha/lotes/gerar")
def lotes_gerar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if camp["qtd_cartelas"] is None:
        flash("Configure a campanha antes de gerar lotes")
        return redirect(url_for("config_pagina"))

    try:
        quantidade = int(request.form.get("quantidade", ""))
    except ValueError:
        quantidade = 0
    if not 1 <= quantidade <= MAX_LOTES_POR_VEZ:
        flash(f"Informe uma quantidade de lotes entre 1 e {MAX_LOTES_POR_VEZ}")
        return redirect(url_for("lotes_pagina"))

    c.execute("BEGIN IMMEDIATE")
    camp = campanha_aberta(c)
    cid = camp["id"]
    qtd_cartelas = camp["qtd_cartelas"]
    proximo_atual = camp["proximo_numero"]

    ultimo = c.execute(
        "SELECT COALESCE(MAX(numero), 0) FROM lotes_impressao WHERE campanha_id = ?", (cid,)
    ).fetchone()[0]

    usadas = cartelas_usadas(c, cid)

    primeiro_gerado = ultimo + 1
    gerados = 0
    try:
        for _ in range(quantidade):
            if intervalo_proximo_lote(proximo_atual) is None:
                break
            _, _, proximo_atual = gerar_lote(
                c, cid, qtd_cartelas, proximo_atual, ultimo + gerados + 1, usadas
            )
            gerados += 1
        if gerados > 0:
            c.execute("UPDATE campanhas SET proximo_numero = ? WHERE id = ?", (proximo_atual, cid))
        c.commit()
    except Exception:
        c.rollback()
        raise

    if gerados == 0:
        flash("A numeração de folhas desta campanha está esgotada")
    else:
        ultimo_gerado = primeiro_gerado + gerados - 1
        aviso = ""
        if gerados < quantidade:
            aviso = " A numeração de folhas acabou antes do total pedido."
        flash(f"{gerados} lote(s) gerado(s): do {primeiro_gerado} ao {ultimo_gerado}. "
              f"Use o botão Gerar PDF ao lado de cada lote ou baixe todos de uma vez.{aviso}")
    return redirect(url_for("lotes_pagina"))


@app.get("/campanha/lotes/<int:numero>/pdf")
def lote_pdf(numero):
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    folhas = c.execute(
        "SELECT * FROM folhas WHERE campanha_id = ? AND lote_numero = ? ORDER BY numero",
        (camp["id"], numero),
    ).fetchall()
    if not folhas:
        flash(f"Lote {numero} não encontrado nesta campanha")
        return redirect(url_for("lotes_pagina"))
    buffer = gerar_pdf(folhas, camp)
    return send_file(
        buffer,
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"campanha_{slug(camp['nome'])}_lote_{numero:02d}.pdf",
    )


@app.get("/campanha/lotes/pdf-todos")
def lotes_pdf_todos():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    folhas = c.execute(
        "SELECT * FROM folhas WHERE campanha_id = ? ORDER BY lote_numero, numero",
        (camp["id"],),
    ).fetchall()
    if not folhas:
        flash("Nenhum lote gerado ainda nesta campanha")
        return redirect(url_for("lotes_pagina"))
    buffer = gerar_pdf(folhas, camp)
    return send_file(
        buffer,
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"campanha_{slug(camp['nome'])}_todos_os_lotes.pdf",
    )


# ---------- PDF em segundo plano (com barra de progresso) ----------

TAREFAS_PDF = {}
TAREFAS_LOCK = threading.Lock()


def _limpar_tarefas_antigas():
    import time
    agora = time.time()
    with TAREFAS_LOCK:
        for token in list(TAREFAS_PDF):
            t = TAREFAS_PDF[token]
            if agora - t["criada"] > 3600:
                try:
                    if t.get("arquivo"):
                        os.remove(t["arquivo"])
                except OSError:
                    pass
                TAREFAS_PDF.pop(token, None)


def _executar_tarefa_pdf(token, folhas, camp):
    t = TAREFAS_PDF[token]

    def progresso(feito, total):
        t["feito"] = feito
        t["total"] = total

    try:
        fd, caminho = tempfile.mkstemp(suffix=".pdf", prefix="bingo_")
        os.close(fd)
        gerar_pdf(folhas, camp, progresso=progresso, destino=caminho)
        t["arquivo"] = caminho
        t["status"] = "pronto"
    except Exception as e:
        t["erro"] = str(e) or "Erro ao gerar o PDF"
        t["status"] = "erro"


@app.post("/campanha/pdf/iniciar")
def pdf_iniciar():
    import time
    import uuid
    c = db()
    camp = campanha_aberta(c)
    if camp is None:
        return {"ok": False, "erro": "Abra uma campanha primeiro"}, 400
    alvo = request.form.get("lote", "todos")
    if alvo == "todos":
        linhas = c.execute(
            "SELECT * FROM folhas WHERE campanha_id = ? ORDER BY lote_numero, numero",
            (camp["id"],),
        ).fetchall()
        nome = f"campanha_{slug(camp['nome'])}_todos_os_lotes.pdf"
    else:
        try:
            numero = int(alvo)
        except ValueError:
            return {"ok": False, "erro": "Lote inválido"}, 400
        linhas = c.execute(
            "SELECT * FROM folhas WHERE campanha_id = ? AND lote_numero = ? ORDER BY numero",
            (camp["id"], numero),
        ).fetchall()
        nome = f"campanha_{slug(camp['nome'])}_lote_{numero:02d}.pdf"
    if not linhas:
        return {"ok": False, "erro": "Nenhuma folha encontrada para gerar"}, 404

    folhas = [dict(r) for r in linhas]
    _limpar_tarefas_antigas()
    token = uuid.uuid4().hex
    TAREFAS_PDF[token] = {
        "status": "gerando", "feito": 0, "total": len(folhas),
        "nome": nome, "arquivo": None, "erro": None, "criada": time.time(),
    }
    threading.Thread(target=_executar_tarefa_pdf, args=(token, folhas, camp), daemon=True).start()
    return {"ok": True, "token": token, "nome": nome, "total": len(folhas)}


@app.get("/campanha/pdf/status/<token>")
def pdf_status(token):
    t = TAREFAS_PDF.get(token)
    if not t:
        return {"status": "erro", "erro": "Tarefa não encontrada"}, 404
    return {"status": t["status"], "feito": t["feito"], "total": t["total"],
            "nome": t["nome"], "erro": t["erro"]}


@app.get("/campanha/pdf/arquivo/<token>")
def pdf_arquivo(token):
    t = TAREFAS_PDF.get(token)
    if not t or t["status"] != "pronto" or not t["arquivo"] or not os.path.exists(t["arquivo"]):
        return "Arquivo não encontrado. Gere o PDF novamente.", 404
    return send_file(t["arquivo"], mimetype="application/pdf",
                     as_attachment=True, download_name=t["nome"])


@app.post("/campanha/lotes/<int:numero>/apagar")
def lote_apagar(numero):
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_existente(c, camp["id"]):
        flash("Já existe sorteio nesta campanha: não é possível apagar lotes.")
        return redirect(url_for("lotes_pagina"))
    existe = c.execute(
        "SELECT 1 FROM lotes_impressao WHERE campanha_id = ? AND numero = ?", (camp["id"], numero)
    ).fetchone()
    if not existe:
        flash(f"Lote {numero} não encontrado nesta campanha")
        return redirect(url_for("lotes_pagina"))
    c.execute("BEGIN IMMEDIATE")
    try:
        macos_afetados = [
            r["maco_id"] for r in c.execute(
                "SELECT DISTINCT maco_id FROM cadastros_campanha "
                "WHERE campanha_id = ? AND maco_id IS NOT NULL AND numero IN "
                "(SELECT numero FROM folhas WHERE campanha_id = ? AND lote_numero = ?)",
                (camp["id"], camp["id"], numero),
            ).fetchall()
        ]
        c.execute(
            "DELETE FROM cadastros_campanha WHERE campanha_id = ? AND numero IN "
            "(SELECT numero FROM folhas WHERE campanha_id = ? AND lote_numero = ?)",
            (camp["id"], camp["id"], numero),
        )
        for mid in macos_afetados:
            reordenar_maco(c, camp["id"], mid)
        c.execute("DELETE FROM folhas WHERE campanha_id = ? AND lote_numero = ?", (camp["id"], numero))
        c.execute("DELETE FROM lotes_impressao WHERE campanha_id = ? AND numero = ?", (camp["id"], numero))
        c.commit()
    except Exception:
        c.rollback()
        raise
    flash(f"Lote {numero} apagado. A numeração das folhas não volta atrás, "
          f"para nunca repetir um código já impresso.")
    return redirect(url_for("lotes_pagina"))


@app.get("/campanha/cadastro")
def cadastro_antigo():
    return redirect(url_for("registrar_pagina"))


# ---------- Registrar cartelas e Maços ----------

def cadastrar_folha(c, cid, codigo, maco_id, ordem=None):
    numero = normalizar_codigo(codigo)
    if numero is None:
        return "invalido", None, None
    if not c.execute("SELECT 1 FROM folhas WHERE campanha_id = ? AND numero = ?", (cid, numero)).fetchone():
        return "naoencontrada", numero, None
    existente = c.execute(
        "SELECT k.maco_id, k.ordem, m.nome AS maco_nome "
        "FROM cadastros_campanha k LEFT JOIN macos m ON m.id = k.maco_id "
        "WHERE k.campanha_id = ? AND k.numero = ?",
        (cid, numero),
    ).fetchone()
    if existente:
        info = f"maço '{existente['maco_nome']}' (posição {existente['ordem']})" if existente["maco_nome"] else "sem maço"
        return "ja", numero, info
    if ordem is None:
        ordem = proxima_ordem_maco(c, cid, maco_id)
    c.execute(
        "INSERT INTO cadastros_campanha (campanha_id, numero, maco_id, ordem, cadastrado_em) "
        "VALUES (?, ?, ?, ?, datetime('now', '-3 hours'))",
        (cid, numero, maco_id, ordem),
    )
    return "ok", numero, ordem


def ler_texto_bipagem(bruto):
    for codificacao in ("utf-8-sig", "cp1252"):
        try:
            return bruto.decode(codificacao)
        except UnicodeDecodeError:
            continue
    return None


def contexto_registrar(c, camp, resultado=None):
    ctx = base_ctx(c, "registrar")
    macos = resumo_macos(c, camp["id"])
    aberto = maco_aberto(c, camp["id"])
    sem_maco = c.execute(
        "SELECT COUNT(*) FROM cadastros_campanha WHERE campanha_id = ? AND maco_id IS NULL",
        (camp["id"],),
    ).fetchone()[0]
    ctx.update(
        cadastro_aberto=(not camp["encerrada"]) and bingo_aberto(c, camp["id"]) is None,
        macos=macos,
        maco_atual=aberto,
        qtd_maco_atual=(
            c.execute(
                "SELECT COUNT(*) FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ?",
                (camp["id"], aberto["id"]),
            ).fetchone()[0]
            if aberto else 0
        ),
        sem_maco=sem_maco,
        total_cadastradas=total_cadastradas_campanha(c, camp["id"]),
        resultado=resultado,
    )
    return ctx


@app.get("/campanha/registrar")
def registrar_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    return render_template_string(PAGINA, **contexto_registrar(c, camp))


@app.post("/campanha/macos/abrir")
def macos_abrir():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: o cadastro está fechado")
        return redirect(url_for("registrar_pagina"))
    if maco_aberto(c, camp["id"]):
        flash("Já existe um maço aberto. Feche o maço atual antes de abrir outro.")
        return redirect(url_for("registrar_pagina"))
    nome = request.form.get("nome", "").strip()
    if not nome:
        flash("Informe o número ou nome do maço")
        return redirect(url_for("registrar_pagina"))
    if "|" in nome:
        flash("O nome do maço não pode conter o caractere '|'")
        return redirect(url_for("registrar_pagina"))
    if c.execute(
        "SELECT 1 FROM macos WHERE campanha_id = ? AND nome = ?", (camp["id"], nome)
    ).fetchone():
        flash(f"Já existe um maço '{nome}' nesta campanha. Use outro número ou reabra o existente na lista abaixo.")
        return redirect(url_for("registrar_pagina"))
    c.execute(
        "INSERT INTO macos (campanha_id, nome, criado_em) VALUES (?, ?, datetime('now', '-3 hours'))",
        (camp["id"], nome),
    )
    c.commit()
    flash(f"Maço '{nome}' aberto! Pode bipar as cartelas.")
    return redirect(url_for("registrar_pagina"))


@app.post("/campanha/macos/<int:mid>/fechar")
def macos_fechar(mid):
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    maco = c.execute(
        "SELECT * FROM macos WHERE id = ? AND campanha_id = ?", (mid, camp["id"])
    ).fetchone()
    if not maco:
        flash("Maço não encontrado")
        return redirect(url_for("registrar_pagina"))
    if maco["fechado_em"] is not None:
        flash(f"O maço '{maco['nome']}' já está fechado.")
        return redirect(url_for("registrar_pagina"))
    qtd = c.execute(
        "SELECT COUNT(*) FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ?",
        (camp["id"], mid),
    ).fetchone()[0]
    c.execute("UPDATE macos SET fechado_em = datetime('now', '-3 hours') WHERE id = ?", (mid,))
    c.commit()
    flash(f"Maço '{maco['nome']}' fechado com {qtd} folha(s). Identifique o envelope físico com '{maco['nome']}' e guarde.")
    return redirect(url_for("registrar_pagina"))


@app.post("/campanha/macos/<int:mid>/reabrir")
def macos_reabrir(mid):
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: não é possível reabrir maços")
        return redirect(url_for("registrar_pagina"))
    outro = maco_aberto(c, camp["id"])
    if outro and outro["id"] != mid:
        flash(f"Feche o maço '{outro['nome']}' antes de reabrir outro.")
        return redirect(url_for("registrar_pagina"))
    maco = c.execute(
        "SELECT * FROM macos WHERE id = ? AND campanha_id = ?", (mid, camp["id"])
    ).fetchone()
    if not maco:
        flash("Maço não encontrado")
        return redirect(url_for("registrar_pagina"))
    c.execute("UPDATE macos SET fechado_em = NULL WHERE id = ?", (mid,))
    c.commit()
    flash(f"Maço '{maco['nome']}' reaberto.")
    return redirect(url_for("registrar_pagina"))


@app.post("/campanha/macos/<int:mid>/apagar")
def macos_apagar(mid):
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: não é possível apagar maços")
        return redirect(url_for("registrar_pagina"))
    maco = c.execute(
        "SELECT * FROM macos WHERE id = ? AND campanha_id = ?", (mid, camp["id"])
    ).fetchone()
    if not maco:
        flash("Maço não encontrado")
        return redirect(url_for("registrar_pagina"))
    qtd = c.execute(
        "SELECT COUNT(*) FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ?",
        (camp["id"], mid),
    ).fetchone()[0]
    if qtd > 0:
        flash(f"O maço '{maco['nome']}' tem {qtd} folha(s) cadastrada(s). Retire as folhas antes de apagar o maço.")
        return redirect(url_for("maco_folhas", mid=mid))
    c.execute("DELETE FROM macos WHERE id = ?", (mid,))
    c.commit()
    flash(f"Maço vazio '{maco['nome']}' apagado.")
    return redirect(url_for("registrar_pagina"))


@app.get("/campanha/macos/<int:mid>/folhas")
def maco_folhas(mid):
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    maco = c.execute(
        "SELECT * FROM macos WHERE id = ? AND campanha_id = ?", (mid, camp["id"])
    ).fetchone()
    if not maco:
        flash("Maço não encontrado nesta campanha")
        return redirect(url_for("registrar_pagina"))
    linhas = c.execute(
        "SELECT k.numero, k.ordem, k.cadastrado_em, f.lote_numero, f.qtd_cartelas, f.numeros "
        "FROM cadastros_campanha k "
        "JOIN folhas f ON f.campanha_id = k.campanha_id AND f.numero = k.numero "
        "WHERE k.campanha_id = ? AND k.maco_id = ? "
        "ORDER BY COALESCE(k.ordem, 999999999) ASC, k.rowid ASC",
        (camp["id"], mid),
    ).fetchall()
    bingo = bingo_aberto(c, camp["id"])
    ctx = base_ctx(c, "maco_folhas")
    ctx.update(
        maco=dict(maco),
        folhas=[{
            "ordem": r["ordem"],
            "numero": r["numero"],
            "lote": r["lote_numero"],
            "cadastrado_em": r["cadastrado_em"],
            "qtd": r["qtd_cartelas"],
            "colunas": formatar_colunas_cartela(json.loads(r["numeros"])),
        } for r in linhas],
        cadastro_aberto=(not camp["encerrada"]) and bingo is None,
    )
    return render_template_string(PAGINA, **ctx)


@app.post("/campanha/macos/<int:mid>/folhas/remover")
def maco_folhas_remover(mid):
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: não é possível retirar folhas")
        return redirect(url_for("maco_folhas", mid=mid))
    folha = normalizar_codigo(request.form.get("numero", ""))
    if folha is None:
        flash("Código inválido")
        return redirect(url_for("maco_folhas", mid=mid))
    cur = c.execute(
        "DELETE FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ? AND numero = ?",
        (camp["id"], mid, folha),
    )
    if cur.rowcount:
        reordenar_maco(c, camp["id"], mid)
        c.commit()
        flash(f"Folha {folha} retirada do maço e numeração da pilha atualizada.")
    else:
        c.commit()
        flash(f"Folha {folha} não está cadastrada neste maço")
    return redirect(url_for("maco_folhas", mid=mid))


@app.post("/campanha/registrar/bipar")
def registrar_bipar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: o cadastro está fechado")
        return redirect(url_for("registrar_pagina"))
    aberto = maco_aberto(c, camp["id"])
    if aberto is None:
        flash("Abra um maço antes de bipar cartelas.")
        return redirect(url_for("registrar_pagina"))
    status, numero, detalhe = cadastrar_folha(c, camp["id"], request.form.get("codigo", ""), aberto["id"])
    c.commit()
    msgs = {
        "ok": f"Folha {numero} cadastrada no maço '{aberto['nome']}' (posição {detalhe} da pilha)",
        "ja": f"Folha {numero} já está cadastrada ({detalhe})",
        "naoencontrada": f"Folha {numero} não encontrada nesta campanha",
        "invalido": "Código inválido",
    }
    flash(msgs[status])
    return redirect(url_for("registrar_pagina"))


@app.get("/campanha/registrar/exportar")
def registrar_exportar():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    linhas_out = [f"# campanha: {camp['nome']}"]
    for m in c.execute(
        "SELECT * FROM macos WHERE campanha_id = ? ORDER BY id", (camp["id"],)
    ).fetchall():
        fechado_flag = 1 if m["fechado_em"] else 0
        linhas_out.append(f"# maco: {m['nome']} | fechado: {fechado_flag}")
        folhas_m = c.execute(
            "SELECT numero FROM cadastros_campanha WHERE campanha_id = ? AND maco_id = ? "
            "ORDER BY COALESCE(ordem, 999999999) ASC, rowid ASC",
            (camp["id"], m["id"]),
        ).fetchall()
        for f in folhas_m:
            linhas_out.append(f["numero"])

    sem_maco = c.execute(
        "SELECT numero FROM cadastros_campanha WHERE campanha_id = ? AND maco_id IS NULL ORDER BY numero",
        (camp["id"],),
    ).fetchall()
    if sem_maco:
        linhas_out.append("# maco: Sem maço | fechado: 1")
        for f in sem_maco:
            linhas_out.append(f["numero"])

    conteudo = "\n".join(linhas_out) + "\n"
    buffer = BytesIO(conteudo.encode("utf-8"))
    return send_file(
        buffer,
        mimetype="text/plain",
        as_attachment=True,
        download_name=f"bipagem_{slug(camp['nome'])}_{datetime.now().strftime('%Y-%m-%d_%H%M%S')}.txt",
    )


@app.post("/campanha/registrar/importar")
def registrar_importar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_aberto(c, camp["id"]):
        flash("Sorteio já iniciado: o cadastro está fechado")
        return redirect(url_for("registrar_pagina"))
    arquivo = request.files.get("arquivo")
    if not arquivo or not arquivo.filename or not arquivo.filename.lower().endswith(".txt"):
        flash("Escolha um arquivo .txt exportado por este programa")
        return redirect(url_for("registrar_pagina"))
    texto = ler_texto_bipagem(arquivo.read())
    if texto is None:
        flash("Não foi possível ler o arquivo. Exporte a lista novamente.")
        return redirect(url_for("registrar_pagina"))

    linhas = texto.splitlines()

    campanha_do_arquivo = None
    for linha in linhas:
        m = re.match(r"^#\s*campanha:\s*(.+)$", linha.strip(), re.IGNORECASE)
        if m:
            campanha_do_arquivo = m.group(1).strip()
            break
    if campanha_do_arquivo is not None and campanha_do_arquivo != camp["nome"]:
        flash(f"Este arquivo é da campanha '{campanha_do_arquivo}', mas a campanha aberta é "
              f"'{camp['nome']}'. Nada foi importado.")
        return redirect(url_for("registrar_pagina"))

    resultado = {"novas": 0, "ja": 0, "naoencontradas": [], "invalidas": [], "macos_importados": []}
    maco_corrente = None
    macos_vistos = []

    def garantir_maco_corrente(nome_maco, fechado_flag):
        fechado_val = datetime.now().strftime("%Y-%m-%d %H:%M:%S") if fechado_flag else None
        m_obj = obter_ou_criar_maco(c, camp["id"], nome_maco, fechado_em=fechado_val)
        if fechado_flag and m_obj["fechado_em"] is None:
            c.execute("UPDATE macos SET fechado_em = datetime('now', '-3 hours') WHERE id = ?", (m_obj["id"],))
        if m_obj["nome"] not in macos_vistos:
            macos_vistos.append(m_obj["nome"])
        return m_obj

    for num, linha in enumerate(linhas, start=1):
        limpa = linha.strip()
        if not limpa:
            continue
        if limpa.startswith("#"):
            m_maco = re.match(
                r"^#\s*maco:\s*([^|]+?)(?:\s*\|\s*fechado:\s*([01]))?\s*$",
                limpa,
                re.IGNORECASE,
            )
            if m_maco:
                nome_m = m_maco.group(1).strip()
                fechado_m = m_maco.group(2) != "0"
                maco_corrente = garantir_maco_corrente(nome_m, fechado_m)
            continue

        if maco_corrente is None:
            maco_corrente = garantir_maco_corrente("Importado sem maço", True)

        status, numero, _ = cadastrar_folha(c, camp["id"], limpa, maco_corrente["id"])
        if status == "ok":
            resultado["novas"] += 1
        elif status == "ja":
            resultado["ja"] += 1
        elif status == "naoencontrada":
            resultado["naoencontradas"].append(numero)
        else:
            resultado["invalidas"].append((num, limpa[:40]))

    resultado["macos_importados"] = macos_vistos
    c.commit()

    return render_template_string(PAGINA, **contexto_registrar(c, camp, resultado=resultado))


@app.get("/campanha/sorteio")
def sorteio_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    ctx = base_ctx(c, "sorteio")
    bingo = bingo_aberto(c, camp["id"])
    ctx["bingo"] = bingo
    ctx["bingo_existe"] = bingo_existente(c, camp["id"])
    ctx["premios_config"] = premios_configurados(camp)
    ctx["total_cadastradas"] = total_cadastradas_campanha(c, camp["id"])
    if bingo:
        premios = premios_do_bingo(c, bingo["id"])
        sorteio = bingo["sorteio_atual"]
        terminou = sorteio >= len(premios)
        sorteadas = bolas_do_bingo(c, bingo["id"])
        vencedoras, vencedoras_info, faltam, total = situacao(c, camp["id"], bingo["id"], sorteadas)
        ultimo = bingo["ultima_bola"] if bingo["ultima_bola"] in sorteadas else (sorteadas[-1] if sorteadas else None)
        pode_reabrir = sorteio > 0 and c.execute(
            "SELECT 1 FROM resultados WHERE bingo_id = ? AND ordem = ?",
            (bingo["id"], sorteio - 1),
        ).fetchone() is not None
        ctx.update(
            premios=premios,
            sorteio=sorteio,
            terminou=terminou,
            premio_atual="" if terminou else premios[sorteio],
            premio_anterior=premios[sorteio - 1] if pode_reabrir else "",
            pode_reabrir=pode_reabrir,
            sorteadas=sorteadas,
            sorteadas_set=set(sorteadas),
            ultimo=ultimo,
            vencedoras=vencedoras,
            vencedoras_info=vencedoras_info,
            faltam=faltam,
            total_ativas=total,
        )
    return render_template_string(PAGINA, **ctx)


@app.post("/campanha/bingo/criar")
def bingo_criar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    if bingo_existente(c, camp["id"]):
        flash("Esta campanha já teve um sorteio. Cada campanha tem um único bingo.")
        return redirect(url_for("sorteio_pagina"))
    premios = premios_configurados(camp)
    if not premios:
        flash("Cadastre os prêmios na Configuração antes de iniciar o bingo")
        return redirect(url_for("config_pagina"))
    c.execute(
        "UPDATE macos SET fechado_em = datetime('now', '-3 hours') "
        "WHERE campanha_id = ? AND fechado_em IS NULL",
        (camp["id"],),
    )
    total = total_cadastradas_campanha(c, camp["id"])
    bid = c.execute(
        "INSERT INTO bingos (campanha_id, criado_em, sorteio_atual) "
        "VALUES (?, datetime('now', '-3 hours'), 0)",
        (camp["id"],),
    ).lastrowid
    c.executemany(
        "INSERT INTO premios_bingo (bingo_id, ordem, nome) VALUES (?, ?, ?)",
        [(bid, i, nome) for i, nome in enumerate(premios)],
    )
    c.execute(
        "INSERT INTO cadastros (bingo_id, numero) "
        "SELECT ?, numero FROM cadastros_campanha WHERE campanha_id = ?",
        (bid, camp["id"]),
    )
    c.commit()
    flash(f"Sorteio iniciado com {total} folhas e {len(premios)} prêmios. Cadastro fechado.")
    return redirect(url_for("sorteio_pagina"))


@app.post("/campanha/sorteio/cancelar")
def sorteio_cancelar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo is None:
        flash("Nenhum sorteio em andamento")
        return redirect(url_for("sorteio_pagina"))
    if bingo["sorteio_atual"] != 0 or bolas_do_bingo(c, bingo["id"]):
        flash("Só é possível voltar ao cadastro antes da primeira bola. "
              "Apague as bolas sorteadas antes de cancelar o sorteio.")
        return redirect(url_for("sorteio_pagina"))
    c.execute("DELETE FROM cadastros WHERE bingo_id = ?", (bingo["id"],))
    c.execute("DELETE FROM premios_bingo WHERE bingo_id = ?", (bingo["id"],))
    c.execute("DELETE FROM bingos WHERE id = ?", (bingo["id"],))
    c.commit()
    flash("Sorteio cancelado. O cadastro de cartelas está aberto novamente.")
    return redirect(url_for("registrar_pagina"))


@app.post("/campanha/sorteio/bola")
def sorteio_bola():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo is None:
        flash("Nenhum sorteio em andamento")
        return redirect(url_for("sorteio_pagina"))
    if bingo["sorteio_atual"] >= len(premios_do_bingo(c, bingo["id"])):
        flash("Todos os prêmios já foram sorteados")
        return redirect(url_for("sorteio_pagina"))
    valor = request.form.get("bola", "").strip()
    if not (valor.isdigit() and 1 <= int(valor) <= 75):
        flash("Digite um número de 1 a 75")
        return redirect(url_for("sorteio_pagina"))
    numero = int(valor)
    cur = c.execute("INSERT OR IGNORE INTO bolas (bingo_id, numero) VALUES (?, ?)", (bingo["id"], numero))
    if cur.rowcount:
        c.execute("UPDATE bingos SET ultima_bola = ? WHERE id = ?", (numero, bingo["id"]))
    c.commit()
    return redirect(url_for("sorteio_pagina"))


@app.post("/campanha/sorteio/apagar/<int:numero>")
def sorteio_apagar(numero):
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo:
        c.execute("DELETE FROM bolas WHERE bingo_id = ? AND numero = ?", (bingo["id"], numero))
        restantes = bolas_do_bingo(c, bingo["id"])
        nova_ultima = restantes[-1] if restantes else None
        c.execute("UPDATE bingos SET ultima_bola = ? WHERE id = ?", (nova_ultima, bingo["id"]))
        c.commit()
    return redirect(url_for("sorteio_pagina"))


@app.post("/campanha/sorteio/zerar")
def sorteio_zerar():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo is None:
        flash("Nenhum sorteio em andamento")
        return redirect(url_for("sorteio_pagina"))
    if bingo["sorteio_atual"] < len(premios_do_bingo(c, bingo["id"])):
        registrar_resultado(c, camp["id"], bingo)
        c.execute("UPDATE bingos SET sorteio_atual = sorteio_atual + 1 WHERE id = ?", (bingo["id"],))
    c.execute("DELETE FROM bolas WHERE bingo_id = ?", (bingo["id"],))
    c.execute("UPDATE bingos SET ultima_bola = NULL WHERE id = ?", (bingo["id"],))
    c.commit()
    flash("Bolas zeradas. Próximo prêmio iniciado.")
    return redirect(url_for("sorteio_pagina"))


@app.post("/campanha/sorteio/reabrir")
def sorteio_reabrir():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo is None:
        flash("Nenhum sorteio em andamento")
        return redirect(url_for("sorteio_pagina"))
    ordem_anterior = bingo["sorteio_atual"] - 1
    if ordem_anterior < 0:
        flash("Não há rodada anterior para reabrir")
        return redirect(url_for("sorteio_pagina"))
    res = c.execute(
        "SELECT nome, bolas FROM resultados WHERE bingo_id = ? AND ordem = ?",
        (bingo["id"], ordem_anterior),
    ).fetchone()
    if res is None:
        flash("Resultado da rodada anterior não encontrado")
        return redirect(url_for("sorteio_pagina"))

    bolas_anteriores = json.loads(res["bolas"])
    c.execute("DELETE FROM bolas WHERE bingo_id = ?", (bingo["id"],))
    c.executemany(
        "INSERT INTO bolas (bingo_id, numero) VALUES (?, ?)",
        [(bingo["id"], b) for b in bolas_anteriores],
    )
    ultima = bolas_anteriores[-1] if bolas_anteriores else None
    c.execute("DELETE FROM resultados WHERE bingo_id = ? AND ordem = ?", (bingo["id"], ordem_anterior))
    c.execute(
        "UPDATE bingos SET sorteio_atual = ?, ultima_bola = ? WHERE id = ?",
        (ordem_anterior, ultima, bingo["id"]),
    )
    c.commit()
    flash(f"Rodada '{res['nome']}' reaberta com {len(bolas_anteriores)} bolas restauradas.")
    return redirect(url_for("sorteio_pagina"))


@app.post("/campanha/encerrar")
def campanha_encerrar():
    c = db()
    camp, resp = guard_nao_encerrada(c)
    if resp:
        return resp
    bingo = bingo_aberto(c, camp["id"])
    if bingo is None:
        flash("Nenhum sorteio em andamento")
        return redirect(url_for("sorteio_pagina"))
    if bingo["sorteio_atual"] < len(premios_do_bingo(c, bingo["id"])):
        flash("Só é possível encerrar a campanha depois do último prêmio")
        return redirect(url_for("sorteio_pagina"))
    c.execute("UPDATE bingos SET encerrado_em = datetime('now', '-3 hours') WHERE id = ?", (bingo["id"],))
    c.execute("DELETE FROM bolas WHERE bingo_id = ?", (bingo["id"],))
    c.execute("UPDATE bingos SET ultima_bola = NULL WHERE id = ?", (bingo["id"],))
    c.execute("UPDATE campanhas SET encerrada = 1 WHERE id = ?", (camp["id"],))
    c.commit()
    flash("Campanha encerrada. Ela ficou disponível apenas para consulta e backup.")
    return redirect(url_for("hub_pagina"))


@app.get("/campanha/historico")
def historico_pagina():
    c = db()
    camp, resp = guard_ativa(c)
    if resp:
        return resp
    ctx = base_ctx(c, "historico")
    blocos = []
    for b in c.execute(
        "SELECT * FROM bingos WHERE campanha_id = ? ORDER BY id DESC", (camp["id"],)
    ).fetchall():
        resultados = []
        for r in c.execute(
            "SELECT * FROM resultados WHERE bingo_id = ? ORDER BY ordem", (b["id"],)
        ).fetchall():
            resultados.append({
                "nome": r["nome"],
                "bolas": len(json.loads(r["bolas"])),
                "vencedoras": vencedoras_detalhe(c, camp["id"], r["vencedoras"]),
            })
        blocos.append({
            "id": b["id"],
            "criado_em": b["criado_em"],
            "encerrado_em": b["encerrado_em"],
            "resultados": resultados,
        })
    ctx["blocos"] = blocos
    return render_template_string(PAGINA, **ctx)


# ---------- HTML ----------

PAGINA = """
<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bingo</title>
<style>
body{font-family:Arial,sans-serif;margin:16px;max-width:1100px;color:#111}
nav a{margin-right:14px;font-weight:bold}
nav form{display:inline}
.topo{background:#111;color:#fff;padding:10px 14px;border-radius:6px;margin-bottom:8px}
.topo.encerrada{background:#6b6b6b}
.box{border:1px solid #ccc;border-radius:8px;padding:12px;margin:10px 0}
.box-maco-ativo{border:2px solid #2a7de1;background:#f4f8ff}
input{font-size:18px;padding:5px}
button{font-size:15px;padding:6px 12px;margin:3px 0;cursor:pointer}
button:disabled{opacity:0.6;cursor:not-allowed}
.btn{display:inline-block;background:#f4f4f4;border:1px solid #999;color:#222;padding:4px 10px;border-radius:4px;text-decoration:none;font-size:14px}
.btn.ocupado{opacity:0.6;pointer-events:none}
.btn-perigo{background:#fff0f0;border:1px solid #c33;color:#a00;cursor:pointer;padding:4px 10px;border-radius:4px;font-size:14px}
.badge-aberto{background:#d4edda;color:#155724;border:1px solid #c3e6cb;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:bold}
.badge-fechado{background:#e9ecef;color:#495057;border:1px solid #ced4da;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:bold}
.modal-fundo{position:fixed;inset:0;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;z-index:9999}
.modal-fundo.aberto{display:flex}
.modal-caixa{background:#fff;border-radius:8px;padding:24px 28px;width:min(440px,90vw);box-shadow:0 8px 30px rgba(0,0,0,.35)}
.modal-caixa h3{margin:0 0 10px}
.barra{height:18px;background:#e3e3e3;border-radius:9px;overflow:hidden;margin:14px 0 6px}
.barra-preenchida{height:100%;width:0;background:#2a7de1;transition:width .25s}
.barra-preenchida.indeterminada{width:100%;background:repeating-linear-gradient(45deg,#2a7de1,#2a7de1 12px,#5b9cf0 12px,#5b9cf0 24px);animation:desliza 1s linear infinite}
@keyframes desliza{from{background-position:0 0}to{background-position:34px 0}}
.modal-acoes{margin-top:14px;display:flex;gap:8px;flex-wrap:wrap}
.msg{background:#ffe9a8;padding:8px;border-radius:4px;margin-top:8px}
.venc{background:#c8f7c5;padding:10px;border-radius:6px;font-weight:bold;border:1px solid #5cb85c}
.venc-detalhe{background:#fff;border:1px solid #8fd19e;border-radius:4px;padding:6px 8px;margin-top:6px;font-weight:normal;font-size:14px}
.ultimo{background:#111;color:#fff;padding:10px 14px;border-radius:6px;font-size:20px;font-weight:bold;display:inline-block;margin-bottom:8px}
.bolas button{background:#333;color:#fff;border:0;border-radius:4px;margin:2px}
table{border-collapse:collapse;width:100%}
td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left;vertical-align:top}
.layout-sorteio{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}
.coluna-esquerda{flex:1;min-width:320px}
.coluna-direita{width:290px}
table.quadro-bingo{border-collapse:collapse;width:100%;text-align:center;font-weight:bold;border:2px solid #111}
table.quadro-bingo th,table.quadro-bingo td{border:1px solid #111;padding:6px 4px;text-align:center;font-size:19px}
table.quadro-bingo th{background:#f2f2f2;font-size:22px}
table.quadro-bingo td.sorteada{background:#d92525;color:#fff}
table.cadastradas td{text-align:center;font-size:15px}
table.cadastradas th{text-align:center}
.btn-secundario{background:#f4f4f4;border:1px solid #999;color:#222}
.aviso-fechado{background:#eef3ff;border:1px solid #9bb3e8;padding:8px;border-radius:4px}
</style>
<script>
function confirmarEEnviar(form, mensagem) {
  if (form.dataset.enviando === "1") return false;
  if (!confirm(mensagem)) return false;
  form.dataset.enviando = "1";
  const btn = form.querySelector("button");
  if (btn) btn.disabled = true;
  return true;
}
function iniciarDownloadPdf(link, textoEspera) {
  if (link.dataset.baixando === "1") return false;
  link.dataset.baixando = "1";
  const textoOriginal = link.textContent;
  link.textContent = textoEspera;
  link.classList.add("ocupado");
  setTimeout(() => {
    link.dataset.baixando = "0";
    link.textContent = textoOriginal;
    link.classList.remove("ocupado");
  }, 4000);
  return true;
}
</script>
</head><body>
<h2>Bingo</h2>
{% if camp %}
  <div class="topo {% if encerrada %}encerrada{% endif %}"><b>Campanha aberta: {{ camp.nome }}</b>{% if encerrada %} (encerrada, somente consulta){% endif %}</div>
  <nav>
    <a href="/campanha">Início da campanha</a>
    <a href="/campanha/configuracao">Configuração</a>
    <a href="/campanha/lotes">Lotes de impressão</a>
    <a href="/campanha/registrar">Registrar cartelas</a>
    <a href="/campanha/sorteio">Sorteio</a>
    <a href="/campanha/historico">Histórico</a>
    <form method="post" action="/campanha/voltar"><button>Voltar às campanhas</button></form>
  </nav>
{% else %}
  <nav><a href="/">Campanhas</a></nav>
{% endif %}
{% if msg %}<div class="msg">{{ msg }}</div>{% endif %}

{% if tela == "lista" %}
  <div class="box">
    <h3>Nova campanha</h3>
    <form method="post" action="/campanhas/nova">
      Nome da campanha: <input name="nome" size="30" required><br><br>
      <button>Criar campanha</button>
    </form>
  </div>

  <div class="box">
    <h3>Importar arquivo</h3>
    <form method="post" action="/importar" enctype="multipart/form-data">
      Arquivo de backup (.zip): <input name="arquivo" type="file" accept=".zip" required>
      <button>Importar</button>
    </form>
    <p style="font-size:13px;color:#555">Se a campanha já existir neste computador, os dados do backup são mesclados: só o que é novo é acrescentado. Se houver cartela repetida entre os dois computadores, a importação é recusada e nada é gravado.</p>
  </div>

  <div class="box">
    <h3>Campanhas</h3>
    <table>
      <tr><th>Nome</th><th>Criada em</th><th>Lotes</th><th>Situação</th><th></th></tr>
      {% for k in campanhas %}
      <tr>
        <td><b>{{ k.nome }}</b></td>
        <td>{{ k.criado_em }}</td>
        <td>{{ k.lotes }}</td>
        <td>{{ k.situacao }}</td>
        <td>
          <form method="post" action="/campanhas/{{ k.id }}/abrir" style="display:inline"><button>Abrir</button></form>
          {% set aviso = 'Apagar a campanha “' ~ k.nome ~ '” por completo? Serão apagados os lotes, os maços, as cartelas cadastradas, os sorteios e os resultados. Esta ação não pode ser desfeita.' %}
          <form method="post" action="/campanhas/{{ k.id }}/apagar" style="display:inline;margin-left:6px"
                onsubmit='return confirmarEEnviar(this, {{ aviso|tojson }})'>
            <button class="btn-perigo">Apagar campanha</button>
          </form>
        </td>
      </tr>
      {% else %}
      <tr><td colspan="5">Nenhuma campanha cadastrada ainda.</td></tr>
      {% endfor %}
    </table>
  </div>

{% elif tela == "hub" %}
  <div class="box">
    <h3>{{ camp.nome }}</h3>
    <p>Configuração: {% if config_ok %}salva{% else %}pendente{% endif %}</p>
    <p>Lotes de impressão gerados: {{ total_lotes }}</p>
    <p>Maços criados: {{ total_macos }}</p>
    <p>Cartelas cadastradas: {{ total_cadastradas }}</p>
    <p>Sorteio:
      {% if encerrada %}encerrado (campanha encerrada)
      {% elif bingo %}em andamento. Cadastro fechado.
      {% elif bingo_existe %}concluído
      {% else %}ainda não iniciado{% endif %}
    </p>
  </div>
  <div class="box">
    <h3>Backup</h3>
    <form method="post" action="/campanha/backup"><button>Fazer backup desta campanha</button></form>
    <p style="font-size:13px;color:#555">O backup é baixado como arquivo .zip e também fica salvo em {{ pasta_backups }}.</p>
  </div>

{% elif tela == "config" %}
  <div class="box">
    <h3>Configuração da campanha</h3>
    {% if locked %}
      <p>Configuração travada{% if encerrada %} (campanha encerrada){% else %}: já existem lotes gerados nesta campanha{% endif %}.</p>
      <p>Cartelas por folha: {{ cfg.qtd }}</p>
      <p>Prêmios impressos: {{ cfg.premios|replace("
", " / ") }}</p>
      <p>Imagem esquerda: {{ cfg.img_esq or "não anexada" }}</p>
      <p>Imagem direita: {{ cfg.img_dir or "não anexada" }}</p>
    {% else %}
    <form method="post" action="/campanha/configuracao" enctype="multipart/form-data">
      Cartelas por folha: <input name="qtd_cartelas" type="number" min="1" max="50" value="{{ cfg.qtd or '' }}" required><br><br>
      Prêmios (uma linha por prêmio, na ordem dos sorteios):<br>
      <textarea name="premios" rows="5" cols="40" required>{{ cfg.premios }}</textarea><br><br>
      Imagem esquerda do canhoto: <input name="img_esq" type="file" accept="image/png,image/jpeg">
        {% if cfg.img_esq %}(atual: {{ cfg.img_esq }}){% endif %}<br><br>
      Imagem direita do canhoto: <input name="img_dir" type="file" accept="image/png,image/jpeg">
        {% if cfg.img_dir %}(atual: {{ cfg.img_dir }}){% endif %}<br><br>
      <button>Salvar configuração</button>
    </form>
    <p style="font-size:13px;color:#555">Depois que o primeiro lote for gerado, a configuração fica travada.</p>
    {% endif %}
  </div>

{% elif tela == "lotes" %}
  <div class="box">
    <h3>Gerar lotes</h3>
    {% if encerrada %}
      <p>Campanha encerrada: não é possível gerar novos lotes.</p>
    {% elif not config_ok %}
      <p>Configure a campanha antes de gerar lotes (menu Configuração).</p>
    {% elif esgotado %}
      <p><b>A numeração de folhas desta campanha está esgotada.</b></p>
    {% else %}
      <p>Próximo lote: <b>{{ proximo_lote }}</b> (folhas {{ proximo_inicio }} a {{ proximo_fim }})</p>
      <form id="form-gerar-lotes" method="post" action="/campanha/lotes/gerar">
        Quantos lotes gerar: <input name="quantidade" type="number" min="1" max="{{ max_lotes }}" value="1" required>
        <button id="btn-gerar-lotes" type="submit">Gerar lotes</button>
      </form>
      <p style="font-size:13px;color:#555">Cada lote tem 100 folhas. Aqui só são gravados os lotes; os PDFs saem pelo botão Gerar PDF ao lado de cada lote. Máximo de {{ max_lotes }} lotes por clique ({{ max_lotes * 100 }} folhas).</p>
    {% endif %}
  </div>

  <div class="box">
    <h3>
      Lotes gerados: {{ lotes|length }}
      {% if lotes|length > 0 %}
        <button type="button" class="btn" style="margin-left:12px;cursor:pointer"
           onclick="gerarPdfComProgresso('todos', 'Todos os lotes')">
          Gerar PDF de todos os lotes ({{ lotes|length * 100 }} folhas)
        </button>
      {% endif %}
    </h3>
    <table>
      <tr><th>Lote</th><th>Folhas</th><th>Gerado em</th><th></th></tr>
      {% for l in lotes %}
      <tr>
        <td>{{ l.numero }}</td>
        <td>{{ l.inicio }} a {{ l.fim }}</td>
        <td>{{ l.gerado_em }}</td>
        <td>
          <button type="button" class="btn" style="cursor:pointer"
                  onclick="gerarPdfComProgresso('{{ l.numero }}', 'Lote {{ l.numero }}')">Gerar PDF</button>
          {% if pode_apagar %}
          {% set aviso = 'Apagar o lote ' ~ l.numero ~ ' (folhas ' ~ l.inicio ~ ' a ' ~ l.fim ~ ')?' ~ (' As ' ~ l.cadastradas ~ ' folhas já cadastradas deste lote também serão apagadas.' if l.cadastradas else '') ~ ' Esta ação não pode ser desfeita.' %}
          <form method="post" action="/campanha/lotes/{{ l.numero }}/apagar" style="display:inline;margin-left:6px"
                onsubmit='return confirmarEEnviar(this, {{ aviso|tojson }})'>
            <button class="btn-perigo">Apagar lote</button>
          </form>
          {% endif %}
        </td>
      </tr>
      {% else %}
      <tr><td colspan="4">Nenhum lote gerado ainda.</td></tr>
      {% endfor %}
    </table>
  </div>
  <div id="modal-pdf" class="modal-fundo">
    <div class="modal-caixa">
      <h3 id="modal-pdf-titulo">Gerando PDF...</h3>
      <div id="modal-pdf-texto">Aguarde, isso pode levar alguns instantes. Não feche o programa.</div>
      <div class="barra"><div id="modal-pdf-barra" class="barra-preenchida indeterminada"></div></div>
      <div id="modal-pdf-detalhe" style="font-size:13px;color:#555">Preparando...</div>
      <div class="modal-acoes" id="modal-pdf-acoes" style="display:none">
        <button type="button" class="btn" style="cursor:pointer" id="modal-pdf-salvar">Salvar PDF</button>
        <button type="button" class="btn" style="cursor:pointer;display:none" id="modal-pdf-abrir">Abrir PDF</button>
        <button type="button" class="btn" style="cursor:pointer" id="modal-pdf-fechar">Fechar</button>
      </div>
    </div>
  </div>
  <script>
    let pdfAtual = null;
    let pdfOcupado = false;
    const mEl = (id) => document.getElementById(id);

    function modalPdfEstado(titulo, texto, detalhe, pct, acoes) {
      mEl("modal-pdf-titulo").textContent = titulo;
      mEl("modal-pdf-texto").textContent = texto;
      mEl("modal-pdf-detalhe").textContent = detalhe;
      const barra = mEl("modal-pdf-barra");
      if (pct === null) {
        barra.classList.add("indeterminada");
      } else {
        barra.classList.remove("indeterminada");
        barra.style.width = pct + "%";
      }
      mEl("modal-pdf-acoes").style.display = acoes ? "flex" : "none";
    }

    function fecharModalPdf() {
      mEl("modal-pdf").classList.remove("aberto");
      pdfOcupado = false;
    }

    function temApiDesktop() {
      return window.pywebview && window.pywebview.api && window.pywebview.api.salvar_pdf;
    }

    async function salvarPdfAtual() {
      if (!pdfAtual) return;
      if (temApiDesktop()) {
        const r = await window.pywebview.api.salvar_pdf(pdfAtual.token);
        if (r && r.ok) {
          pdfAtual.caminho = r.caminho;
          modalPdfEstado("PDF salvo!", "O arquivo foi salvo em:", r.caminho, 100, true);
          mEl("modal-pdf-abrir").style.display = "inline-block";
        } else if (r && r.cancelado) {
          modalPdfEstado("PDF pronto", "Você cancelou o salvamento. Clique em Salvar PDF para tentar de novo.", pdfAtual.nome, 100, true);
        } else {
          modalPdfEstado("Não foi possível salvar", (r && r.erro) || "Erro ao salvar o arquivo.", pdfAtual.nome, 100, true);
        }
      } else {
        window.location.href = "/campanha/pdf/arquivo/" + pdfAtual.token;
        modalPdfEstado("PDF pronto!", "O download foi iniciado. Se não aparecer, clique em Salvar PDF.", pdfAtual.nome, 100, true);
      }
    }

    async function gerarPdfComProgresso(alvo, rotulo) {
      if (pdfOcupado) return;
      pdfOcupado = true;
      pdfAtual = null;
      mEl("modal-pdf").classList.add("aberto");
      mEl("modal-pdf-abrir").style.display = "none";
      modalPdfEstado("Gerando PDF: " + rotulo, "Aguarde, isso pode levar alguns instantes. Não feche o programa.", "Preparando...", null, false);
      try {
        const dados = new FormData();
        dados.append("lote", alvo);
        const resp = await fetch("/campanha/pdf/iniciar", { method: "POST", body: dados });
        const info = await resp.json();
        if (!info.ok) throw new Error(info.erro || "Não foi possível iniciar");
        pdfAtual = { token: info.token, nome: info.nome, caminho: null };
        while (true) {
          await new Promise((r) => setTimeout(r, 400));
          const s = await (await fetch("/campanha/pdf/status/" + info.token)).json();
          if (s.status === "erro") throw new Error(s.erro || "Erro ao gerar o PDF");
          if (s.status === "pronto") break;
          const pct = s.total ? Math.floor((s.feito * 100) / s.total) : 0;
          const finalizando = s.total && s.feito >= s.total;
          modalPdfEstado("Gerando PDF: " + rotulo, "Aguarde, isso pode levar alguns instantes. Não feche o programa.",
            finalizando ? "Finalizando o arquivo..." : "Folha " + s.feito + " de " + s.total + " (" + pct + "%)", pct, false);
        }
        modalPdfEstado("PDF pronto!", "Escolha onde salvar o arquivo.", pdfAtual.nome, 100, true);
        await salvarPdfAtual();
      } catch (e) {
        modalPdfEstado("Erro ao gerar o PDF", String(e.message || e), "", 0, true);
        mEl("modal-pdf-salvar").style.display = "none";
      }
    }

    mEl("modal-pdf-salvar").addEventListener("click", () => { salvarPdfAtual(); });
    mEl("modal-pdf-fechar").addEventListener("click", () => {
      mEl("modal-pdf-salvar").style.display = "inline-block";
      fecharModalPdf();
    });
    mEl("modal-pdf-abrir").addEventListener("click", () => {
      if (pdfAtual && pdfAtual.caminho && temApiDesktop()) window.pywebview.api.abrir_arquivo(pdfAtual.caminho);
    });

    const formGerarLotes = document.getElementById("form-gerar-lotes");
    const btnGerarLotes = document.getElementById("btn-gerar-lotes");
    if (formGerarLotes && btnGerarLotes) {
      let enviandoLotes = false;
      formGerarLotes.addEventListener("submit", (e) => {
        if (enviandoLotes) { e.preventDefault(); return; }
        enviandoLotes = true;
        btnGerarLotes.disabled = true;
        btnGerarLotes.textContent = "Gerando lotes, aguarde...";
      });
    }
  </script>

{% elif tela == "maco_folhas" %}
  <div class="box">
    <h3>
      Maço: {{ maco.nome }}
      {% if maco.fechado_em %}<span class="badge-fechado">Fechado</span>{% else %}<span class="badge-aberto">Aberto</span>{% endif %}
    </h3>
    <p>Total de folhas neste maço: <b>{{ folhas|length }}</b>. Listadas na ordem exata da pilha física (1ª para a última).</p>
    <a class="btn" href="/campanha/registrar">Voltar a Registrar cartelas</a>
    {% if cadastro_aberto and maco.fechado_em %}
      <form method="post" action="/campanha/macos/{{ maco.id }}/reabrir" style="display:inline;margin-left:8px"
            onsubmit="return confirmarEEnviar(this, 'Reabrir este maço para bipar mais cartelas dentro dele?')">
        <button class="btn-secundario">Reabrir maço</button>
      </form>
    {% endif %}
    {% if cadastro_aberto and folhas|length == 0 %}
      <form method="post" action="/campanha/macos/{{ maco.id }}/apagar" style="display:inline;margin-left:8px"
            onsubmit="return confirmarEEnviar(this, 'Apagar este maço vazio?')">
        <button class="btn-perigo">Apagar maço vazio</button>
      </form>
    {% endif %}
  </div>

  <div class="box">
    {% if cadastro_aberto %}
    <form method="post" action="/campanha/macos/{{ maco.id }}/folhas/remover"
          onsubmit="return confirmarEEnviar(this, 'Retirar esta folha do maço?')">
      Retirar folha bipada por engano: <input name="numero" size="8" autocomplete="off" required>
      <button>Retirar</button>
    </form>
    {% else %}
      <div class="aviso-fechado">Sorteio iniciado ou campanha encerrada: não é possível retirar folhas.</div>
    {% endif %}
  </div>

  <div class="box">
    <table class="cadastradas">
      <tr><th>Posição no maço</th><th>Folha</th><th>Lote imp.</th><th>Cartelas</th><th>B</th><th>I</th><th>N</th><th>G</th><th>O</th><th>Bipada em</th></tr>
      {% for f in folhas %}
      <tr>
        <td><b>{{ f.ordem }}º</b></td>
        <td><b>{{ f.numero }}</b></td>
        <td>#{{ "%02d"|format(f.lote) }}</td>
        <td>{{ f.qtd }}</td>
        {% for coluna in f.colunas %}<td>{{ coluna|join(" ") }}</td>{% endfor %}
        <td>{{ f.cadastrado_em or "não registrado" }}</td>
      </tr>
      {% else %}
      <tr><td colspan="10">Nenhuma folha bipada neste maço ainda.</td></tr>
      {% endfor %}
    </table>
  </div>

{% elif tela == "registrar" %}
  {% if encerrada %}
    <div class="box"><div class="aviso-fechado">Campanha encerrada: o cadastro está desativado.</div></div>
  {% elif not cadastro_aberto %}
    <div class="box"><div class="aviso-fechado">Sorteio iniciado: o cadastro de cartelas está fechado.</div></div>
  {% elif maco_atual %}
    <div class="box box-maco-ativo">
      <h3>Maço aberto: {{ maco_atual.nome }} <span class="badge-aberto">Aberto</span></h3>
      <p>Folhas bipadas neste maço: <b>{{ qtd_maco_atual }}</b> (guarde cada folha bipada na pilha deste maço).</p>
      <form id="form-registrar" method="post" action="/campanha/registrar/bipar">
        Bipar canhoto: <input id="campo-registrar" name="codigo" autofocus autocomplete="off" inputmode="numeric">
      </form>
      <div style="margin-top:12px">
        {% set aviso_fechar = 'Fechar o maço “' ~ maco_atual.nome ~ '” (' ~ qtd_maco_atual ~ ' folha(s))? Depois de fechar, anote “' ~ maco_atual.nome ~ '” no envelope físico e abra outro maço para continuar.' %}
        <form method="post" action="/campanha/macos/{{ maco_atual.id }}/fechar" style="display:inline"
              onsubmit='return confirmarEEnviar(this, {{ aviso_fechar|tojson }})'>
          <button>Fechar maço e guardar</button>
        </form>
        <a class="btn" href="/campanha/macos/{{ maco_atual.id }}/folhas" style="margin-left:8px">Checar folhas deste maço</a>
      </div>
    </div>
  {% else %}
    <div class="box">
      <h3>Abrir novo maço para bipar</h3>
      <form method="post" action="/campanha/macos/abrir">
        Número ou nome do maço: <input name="nome" size="20" autofocus autocomplete="off" placeholder="Ex: 1000, 200..." required>
        <button>Abrir maço</button>
      </form>
      <p style="font-size:13px;color:#555">Informe o número combinado para este maço. Todas as cartelas bipadas ficarão vinculadas a ele até você fechá-lo.</p>
    </div>
  {% endif %}

  <div class="box">
    <a class="btn" href="/campanha/registrar/exportar">Exportar lista (.txt)</a>
    <form method="post" action="/campanha/registrar/importar" enctype="multipart/form-data" style="display:inline;margin-left:12px">
      <input name="arquivo" type="file" accept=".txt" required>
      <button>Importar lista (.txt)</button>
    </form>
  </div>

  {% if resultado %}
  <div class="box">
    <h3>Resultado da importação</h3>
    <p>Novas: <b>{{ resultado.novas }}</b> &nbsp;|&nbsp; Já cadastradas: <b>{{ resultado.ja }}</b> &nbsp;|&nbsp;
       Não encontradas: <b>{{ resultado.naoencontradas|length }}</b> &nbsp;|&nbsp; Inválidas: <b>{{ resultado.invalidas|length }}</b></p>
    {% if resultado.macos_importados %}
      <p>Maços processados: <b>{{ resultado.macos_importados|join(", ") }}</b></p>
    {% endif %}
    {% if resultado.naoencontradas %}
      <p><b>Não encontradas nesta campanha.</b> O lote dessas folhas pode não existir neste computador:</p>
      <p>{{ resultado.naoencontradas[:200]|join(", ") }}{% if resultado.naoencontradas|length > 200 %} ... (mais {{ resultado.naoencontradas|length - 200 }}){% endif %}</p>
    {% endif %}
    {% if resultado.invalidas %}
      <p><b>Linhas inválidas:</b></p>
      {% for num, texto in resultado.invalidas[:50] %}
        <div>Linha {{ num }}: "{{ texto }}"</div>
      {% endfor %}
      {% if resultado.invalidas|length > 50 %}<div>... (mais {{ resultado.invalidas|length - 50 }})</div>{% endif %}
    {% endif %}
  </div>
  {% endif %}

  <div class="box">
    <h3>Maços cadastrados ({{ macos|length }}) — Total de cartelas: {{ total_cadastradas }}</h3>
    {% if sem_maco > 0 %}
      <p style="font-size:13px;color:#555">Cartelas cadastradas antes da criação de maços: <b>{{ sem_maco }}</b></p>
    {% endif %}
    <table>
      <tr><th>Maço</th><th>Status</th><th>Folhas bipadas</th><th>Criado em</th><th></th></tr>
      {% for m in macos %}
      <tr>
        <td><b>{{ m.nome }}</b></td>
        <td>
          {% if m.fechado_em %}<span class="badge-fechado">Fechado</span>{% else %}<span class="badge-aberto">Aberto</span>{% endif %}
        </td>
        <td>{{ m.total }}</td>
        <td>{{ m.criado_em }}</td>
        <td>
          <a class="btn" href="/campanha/macos/{{ m.id }}/folhas">Checar folhas</a>
          {% if cadastro_aberto and m.fechado_em and not maco_atual %}
            <form method="post" action="/campanha/macos/{{ m.id }}/reabrir" style="display:inline;margin-left:6px"
                  onsubmit="return confirmarEEnviar(this, 'Reabrir o maço “{{ m.nome }}” para bipar mais cartelas?')">
              <button class="btn-secundario">Reabrir</button>
            </form>
          {% endif %}
          {% if cadastro_aberto and m.total == 0 %}
            <form method="post" action="/campanha/macos/{{ m.id }}/apagar" style="display:inline;margin-left:6px"
                  onsubmit="return confirmarEEnviar(this, 'Apagar o maço vazio “{{ m.nome }}”?')">
              <button class="btn-perigo">Apagar</button>
            </form>
          {% endif %}
        </td>
      </tr>
      {% else %}
      <tr><td colspan="5">Nenhum maço criado ainda.</td></tr>
      {% endfor %}
    </table>
  </div>
  <script>
    const formRegistrar = document.getElementById("form-registrar");
    const campoRegistrar = document.getElementById("campo-registrar");
    if (formRegistrar && campoRegistrar) {
      let enviandoRegistrar = false;
      formRegistrar.addEventListener("submit", (e) => {
        if (enviandoRegistrar || !campoRegistrar.value.trim()) { e.preventDefault(); return; }
        enviandoRegistrar = true;
      });
      campoRegistrar.focus();
      document.addEventListener("click", (e) => {
        if (!e.target.closest("button, a, input")) {
          campoRegistrar.focus();
        }
      });
    }
  </script>

{% elif tela == "sorteio" %}
  {% if encerrada %}
    <div class="box">
      <h3>Campanha encerrada</h3>
      <p>O sorteio desta campanha já foi concluído e a campanha está disponível apenas para consulta. Veja o resultado no Histórico.</p>
    </div>
  {% elif not bingo %}
    <div class="box">
      <h3>Iniciar sorteio</h3>
      {% if bingo_existe %}
        <p>Esta campanha já teve um sorteio.</p>
      {% elif premios_config and total_cadastradas > 0 %}
        <p>Cartelas cadastradas: <b>{{ total_cadastradas }}</b>. Sorteios desta campanha (da Configuração):</p>
        <ol>
          {% for p in premios_config %}<li>{{ p }}</li>{% endfor %}
        </ol>
        <p style="font-size:13px;color:#555">Ao iniciar, qualquer maço aberto é fechado automaticamente e o cadastro de cartelas é encerrado.</p>
        <form method="post" action="/campanha/bingo/criar"
              onsubmit="if(this.dataset.enviando==='1')return false;this.dataset.enviando='1';this.querySelector('button').disabled=true;">
          <button>Iniciar sorteio</button>
        </form>
      {% elif not premios_config %}
        <p><b>Nenhum prêmio cadastrado nesta campanha.</b> Cadastre os prêmios na aba Configuração antes de iniciar o sorteio.</p>
      {% else %}
        <p><b>Nenhuma cartela cadastrada.</b> Abra um maço e bipe as cartelas na aba Registrar cartelas antes de iniciar o sorteio.</p>
      {% endif %}
    </div>
  {% else %}
  <div class="layout-sorteio">
    <div class="coluna-esquerda">
      <div class="box">
        <h3>
          {% if terminou %}Todos os prêmios foram sorteados{% else %}Sorteio {{ sorteio + 1 }} de {{ premios|length }}: {{ premio_atual }}{% endif %}
        </h3>
        {% if not terminou %}
        <form method="post" action="/campanha/sorteio/zerar" style="display:inline"
              onsubmit="return confirmarEEnviar(this, 'Zerar as bolas e ir para o próximo prêmio? As bolas atuais serão salvas no histórico.')">
          <button>Zerar bolas e ir para o próximo prêmio</button>
        </form>
        {% endif %}
        {% if sorteio == 0 and not sorteadas %}
        <form method="post" action="/campanha/sorteio/cancelar" style="display:inline"
              onsubmit="return confirmarEEnviar(this, 'Cancelar o sorteio e voltar ao cadastro de cartelas? O sorteio será apagado e poderá ser iniciado de novo depois.')">
          <button type="submit" class="btn-secundario">Voltar ao cadastro de cartelas</button>
        </form>
        {% endif %}
        {% if pode_reabrir %}
        <form method="post" action="/campanha/sorteio/reabrir" style="display:inline"
              onsubmit='return confirmarEEnviar(this, {{ ("Desfazer o último zeramento e reabrir a rodada " ~ premio_anterior ~ "?")|tojson }})'>
          <button type="submit" class="btn-secundario">Reabrir rodada anterior</button>
        </form>
        {% endif %}
        {% if terminou %}
        <form method="post" action="/campanha/encerrar" style="display:inline"
              onsubmit="return confirmarEEnviar(this, 'Encerrar a campanha? O resultado será salvo no histórico e a campanha ficará apenas para consulta.')">
          <button>Encerrar campanha</button>
        </form>
        {% endif %}
      </div>

      {% if not terminou %}
      <div class="box">
        <h3>Bolas sorteadas ({{ sorteadas|length }})</h3>
        {% if ultimo is not none %}<div class="ultimo">Último número: {{ ultimo }}</div>{% endif %}
        <form id="form-bola" method="post" action="/campanha/sorteio/bola">
          Número: <input id="campo-bola" name="bola" type="number" min="1" max="75" required autofocus autocomplete="off" inputmode="numeric">
        </form>
        <div class="bolas" style="margin-top:8px">
          {% for n in sorteadas %}
            <form method="post" action="/campanha/sorteio/apagar/{{ n }}" style="display:inline">
              <button title="Apagar">{{ n }} ✕</button>
            </form>
          {% endfor %}
        </div>
      </div>
      {% endif %}

      <div class="box">
        <h3>Alertas ({{ total_ativas }} folha{% if total_ativas != 1 %}s{% endif %} no sorteio)</h3>
        {% for n in [5,4,3,2,1] %}
          <div>Folhas faltando {{ n }}: <b>{{ faltam[n] }}</b></div>
        {% endfor %}
        {% if vencedoras %}
          <div class="venc" style="margin-top:8px">
            Folha(s) vencedora(s): {{ vencedoras|join(", ") }}
            {% for v in vencedoras_info %}
              <div class="venc-detalhe">
                <b>Folha {{ v.numero }}</b>
                {% if v.maco_nome %}
                  — <span style="background:#ffe9a8;padding:2px 6px;border-radius:4px"><b>Maço: {{ v.maco_nome }}</b> ({{ v.maco_ordem }}º canhoto)</span>
                {% endif %}
                — Lote imp. #{{ "%02d"|format(v.lote) }} ({{ v.qtd }} cartela{% if v.qtd != 1 %}s{% endif %})<br>
                <b>B:</b> {{ v.colunas[0]|join(" ") }} &nbsp;|&nbsp;
                <b>I:</b> {{ v.colunas[1]|join(" ") }} &nbsp;|&nbsp;
                <b>N:</b> {{ v.colunas[2]|join(" ") }} &nbsp;|&nbsp;
                <b>G:</b> {{ v.colunas[3]|join(" ") }} &nbsp;|&nbsp;
                <b>O:</b> {{ v.colunas[4]|join(" ") }}
              </div>
            {% endfor %}
          </div>
        {% endif %}
      </div>
    </div>

    <div class="coluna-direita">
      <div class="box">
        <table class="quadro-bingo">
          <thead><tr><th>B</th><th>I</th><th>N</th><th>G</th><th>O</th></tr></thead>
          <tbody>
            {% for linha in range(1, 16) %}
            <tr>
              {% for col in range(5) %}
                {% set num = col * 15 + linha %}
                <td class="{% if num in sorteadas_set %}sorteada{% endif %}">{{ num }}</td>
              {% endfor %}
            </tr>
            {% endfor %}
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <script>
    const formBola = document.getElementById("form-bola");
    const campoBola = document.getElementById("campo-bola");
    if (formBola && campoBola) {
      let enviandoBola = false;
      formBola.addEventListener("submit", (e) => {
        if (enviandoBola || !campoBola.value.trim()) {
          e.preventDefault();
          return;
        }
        enviandoBola = true;
      });

      campoBola.focus();
      document.addEventListener("click", (e) => {
        if (!e.target.closest("button, a, input")) {
          campoBola.focus();
        }
      });
    }
  </script>
  {% endif %}

{% elif tela == "historico" %}
  {% for b in blocos %}
  <div class="box">
    <h3>Bingo {{ b.id }} {% if b.encerrado_em %}(encerrado){% else %}(em andamento){% endif %}</h3>
    <div>Criado em: {{ b.criado_em }}{% if b.encerrado_em %} | Encerrado em: {{ b.encerrado_em }}{% endif %}</div>
    <table style="margin-top:8px">
      <tr><th>Prêmio</th><th>Bolas</th><th>Folhas que ganharam</th></tr>
      {% for r in b.resultados %}
      <tr>
        <td>{{ r.nome }}</td>
        <td>{{ r.bolas }}</td>
        <td>
          {% if r.vencedoras %}
            {% for v in r.vencedoras %}
              {{ v.numero }}{% if v.maco_nome %} [Maço {{ v.maco_nome }}, {{ v.maco_ordem }}º]{% endif %} ({{ v.qtd }} cartela{% if v.qtd > 1 %}s{% endif %}){% if not loop.last %}, {% endif %}
            {% endfor %}
          {% else %}
            Nenhuma
          {% endif %}
        </td>
      </tr>
      {% else %}
      <tr><td colspan="3">Nenhum sorteio registrado</td></tr>
      {% endfor %}
    </table>
  </div>
  {% else %}
  <p>Nenhum sorteio nesta campanha ainda.</p>
  {% endfor %}
{% endif %}
</body></html>
"""

iniciar_banco()

class ApiJanela:
    """Funções chamadas pelo JavaScript da janela (somente no modo programa)."""

    def __init__(self):
        # Atributos com "_" no início ficam escondidos do pywebview (ele varre os públicos)
        self._janela = None
        self._salvos = set()

    def salvar_pdf(self, token):
        try:
            import webview
            t = TAREFAS_PDF.get(token)
            if not t or t["status"] != "pronto" or not os.path.exists(t["arquivo"] or ""):
                return {"ok": False, "erro": "Arquivo não encontrado. Gere o PDF novamente."}
            tipo = webview.FileDialog.SAVE if hasattr(webview, "FileDialog") else webview.SAVE_DIALOG
            destino = self._janela.create_file_dialog(
                tipo, save_filename=t["nome"], file_types=("Arquivo PDF (*.pdf)",))
            if isinstance(destino, (list, tuple)):
                destino = destino[0] if destino else None
            if not destino:
                return {"ok": False, "cancelado": True}
            destino = str(destino)
            if not destino.lower().endswith(".pdf"):
                destino += ".pdf"
            shutil.copyfile(t["arquivo"], destino)
            self._salvos.add(destino)
            return {"ok": True, "caminho": destino}
        except Exception as e:
            return {"ok": False, "erro": str(e)}

    def abrir_arquivo(self, caminho):
        if caminho in self._salvos and os.name == "nt" and os.path.exists(caminho):
            os.startfile(caminho)
        return True


def _porta_livre():
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _aguardar_servidor(porta, tentativas=100):
    import socket
    import time
    for _ in range(tentativas):
        try:
            with socket.create_connection(("127.0.0.1", porta), timeout=0.3):
                return True
        except OSError:
            time.sleep(0.1)
    return False


def _instancia_unica():
    """Impede abrir o programa duas vezes ao mesmo tempo (Windows)."""
    if os.name != "nt":
        return True
    import ctypes
    ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\BingoCampanhasApp")
    if ctypes.windll.kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        ctypes.windll.user32.MessageBoxW(
            0, "O Bingo já está aberto.", "Bingo", 0x40)
        return False
    return True


if __name__ == "__main__":
    import logging

    # Sem console (--noconsole) não existe stdout/stderr: evita erros ao imprimir
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w")
    logging.getLogger("werkzeug").setLevel(logging.ERROR)

    if not _instancia_unica():
        sys.exit(0)

    porta = _porta_livre()
    url = f"http://127.0.0.1:{porta}"
    threading.Thread(
        target=lambda: app.run(host="127.0.0.1", port=porta, debug=False,
                               use_reloader=False, threaded=True),
        daemon=True,
    ).start()
    _aguardar_servidor(porta)

    try:
        import webview
        webview.settings["ALLOW_DOWNLOADS"] = True  # permite salvar PDFs e backups
        api = ApiJanela()
        api._janela = webview.create_window(
            "Bingo", url, width=1280, height=820, min_size=(900, 600), js_api=api)
        webview.start()  # abre a janela; ao fechá-la o programa encerra
    except Exception:
        # Plano B: se a janela própria não puder abrir, usa o navegador
        webbrowser.open(url)
        threading.Event().wait()