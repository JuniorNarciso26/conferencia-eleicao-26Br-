#!/usr/bin/env python3
"""Extrai o contexto original das falhas de desmontagem da MR de uma seção local.

Somente leitura dos pacotes já coletados. Não consulta o TSE e não publica dados.
"""
import argparse
import hashlib
import io
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

MAX_ZIP = 256 * 1024 * 1024
MAX_TEXT = 64 * 1024 * 1024
ALVOS = ("problema ao desmontar a mr", "falha ao desmontar mídia de resultado")


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for bloco in iter(lambda: f.read(1024 * 1024), b""):
            h.update(bloco)
    return h.hexdigest()


def normalizar(texto):
    return "".join(c for c in unicodedata.normalize("NFD", texto.casefold())
                   if not unicodedata.combining(c))


def ler_membros(path):
    if path.stat().st_size > MAX_ZIP:
        raise ValueError("Pacote excede o limite")
    with zipfile.ZipFile(path) as outer:
        nomes = outer.namelist()
        if nomes.count("logd.dat") != 1 or len(nomes) != len(set(nomes)):
            raise ValueError("Estrutura inesperada do pacote")
        tamanho_total = 0
        for info in outer.infolist():
            nome = info.filename
            if nome == "logd.dat":
                if info.file_size > MAX_TEXT:
                    raise ValueError("logd.dat excede o limite")
                conteudo = outer.read(info)
            elif nome.endswith(".jez") and "/" not in nome and chr(92) not in nome:
                if info.file_size > MAX_ZIP:
                    raise ValueError("Arquivo interno excede o limite")
                with zipfile.ZipFile(io.BytesIO(outer.read(info))) as inner:
                    if inner.namelist() != ["logd.dat"] or inner.getinfo("logd.dat").file_size > MAX_TEXT:
                        raise ValueError("Estrutura inesperada do arquivo interno")
                    conteudo = inner.read("logd.dat")
                nome += "/logd.dat"
            else:
                raise ValueError("Membro inesperado: " + nome)
            tamanho_total += len(conteudo)
            if tamanho_total > MAX_ZIP:
                raise ValueError("Total descompactado excede o limite")
            # Mesmo encoding empregado pelo exportador de horários do projeto.
            yield nome, conteudo.decode("latin-1").splitlines()


def blocos(linhas, contexto):
    termos = tuple(normalizar(x) for x in ALVOS)
    hits = [i for i, linha in enumerate(linhas)
            if any(x in normalizar(linha) for x in termos)]
    intervalos = []
    for i in hits:
        a, b = max(0, i-contexto), min(len(linhas), i+contexto+1)
        if intervalos and a <= intervalos[-1][1]:
            intervalos[-1] = (intervalos[-1][0], max(b, intervalos[-1][1]))
        else:
            intervalos.append((a, b))
    return set(hits), intervalos


def relatorio(pasta, contexto):
    manifesto = json.loads((pasta / "manifesto_tse.json").read_text(encoding="utf-8"))
    saida = ["AUDITORIA LOCAL — DESMONTAGEM DA MR",
             "Seção: " + pasta.name,
             "Pacotes originais da coleta. Linhas preservadas na ordem de cada arquivo.",
             "As datas constam no LOG; um pacote 2T pode conter eventos de datas anteriores.",
             "Ocorrências por pacote não devem ser somadas entre turnos sem deduplicação.",
             "Linhas podem conter dados pessoais; compartilhe apenas em canal privado.", ""]
    problemas = 0
    for numero in (1, 2):
        turno = f"{numero}T"
        saida.append("=" * 72 + "\nPACOTE " + turno)
        try:
            itens = [t for t in manifesto.get("turnos", []) if t.get("turno") == numero]
            if len(itens) != 1 or itens[0].get("status") not in ("ok", "parcial"):
                raise ValueError("Coleta ausente ou incompleta")
            logs = [a for a in itens[0].get("arquivos", []) if a.get("tipo") == "log"]
            if len(logs) != 1:
                raise ValueError("Esperado exatamente um LOG no manifesto")
            path = pasta / "raw" / turno / Path(logs[0]["arquivo"]).name
            digest = sha256(path)
            if digest.lower() != logs[0]["sha256"].lower():
                raise ValueError("SHA-256 divergente do manifesto")
            saida.append(f"Arquivo: {path.name}\nSHA-256 conferido com manifesto: {digest}")
            total = 0
            for nome, linhas in ler_membros(path):
                hits, intervalos = blocos(linhas, contexto)
                total += len(hits)
                saida.append(f"\nMembro: {nome} | {len(linhas)} linhas | {len(hits)} correspondências")
                for a, b in intervalos:
                    saida.append(f"--- linhas {a+1} a {b} ---")
                    saida.extend(f"{'>>> ' if i in hits else '    '}{i+1:06d} | {linhas[i]}"
                                 for i in range(a, b))
            saida.append(f"Total de linhas correspondentes neste pacote: {total}")
        except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile, RuntimeError) as exc:
            problemas += 1
            saida.append(f"NÃO VERIFICADO: {exc}. Não interpretar como ausência do erro.")
        saida.append("")
    return "\n".join(saida), problemas


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--raiz", default="data/coletas")
    p.add_argument("--uf", default="SP")
    p.add_argument("--municipio", default="71072", help="Código TSE do município")
    p.add_argument("--zona", required=True)
    p.add_argument("--secao", required=True)
    p.add_argument("--contexto", type=int, default=20, help="Linhas antes e depois")
    p.add_argument("--saida", help="Arquivo TXT; padrão: data/relatorios/")
    a = p.parse_args()
    if not (re.fullmatch("[A-Za-z]{2}", a.uf)
            and re.fullmatch("[0-9]{1,5}", a.municipio)
            and re.fullmatch("[0-9]{1,4}", a.zona)
            and re.fullmatch("[0-9]{1,4}", a.secao)
            and 1 <= a.contexto <= 200):
        p.error("UF, município, zona, seção ou contexto inválidos")
    nome = f"{a.uf.lower()}-{a.municipio.zfill(5)}-{a.zona.zfill(4)}-{a.secao.zfill(4)}"
    pasta = Path(a.raiz) / nome
    if not (pasta / "manifesto_tse.json").is_file():
        p.error(f"Coleta local não encontrada: {pasta}")
    texto, problemas = relatorio(pasta, a.contexto)
    destino = Path(a.saida) if a.saida else Path("data/relatorios") / f"mr_{nome}.txt"
    destino.parent.mkdir(parents=True, exist_ok=True)
    with destino.open("x", encoding="utf-8") as f:
        f.write(texto)
    print(f"Relatório: {destino.resolve()}")
    if problemas:
        print(f"Atenção: {problemas} pacote(s) não verificado(s); veja o relatório.", file=sys.stderr)
    return 1 if problemas else 0


if __name__ == "__main__":
    sys.exit(main())
