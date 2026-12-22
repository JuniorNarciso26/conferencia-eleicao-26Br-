#!/usr/bin/env python3
"""Sincroniza somente os trechos locais de LOG da MR com a área privada do portal."""
import argparse
import getpass
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from exportar_mr import relatorio

API = "https://conferencia-eleitoral-api.junior-ab2.workers.dev"
MAX_BYTES = 180000

def enviar(path, token, dados):
    body = json.dumps(dados, ensure_ascii=False).encode("utf-8")
    if len(body) > MAX_BYTES:
        raise ValueError("Relatório excede 180 KB; reduza o contexto")
    req = urllib.request.Request(API + path, data=body, headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json",
        "Origin": "https://juniornarciso26.github.io"
    }, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            result = json.load(resp)
    except urllib.error.HTTPError as exc:
        try:
            code = json.loads(exc.read(2048)).get("code", str(exc.code))
        except Exception:
            code = str(exc.code)
        raise RuntimeError("API: " + str(code)) from None
    if not result.get("ok"):
        raise RuntimeError("API rejeitou a sincronização")

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--raiz", default="data/coletas")
    p.add_argument("--zona", action="append", help="Zona de São Paulo; repetir para várias")
    p.add_argument("--secao", help="Opcional, somente uma seção")
    p.add_argument("--contexto", type=int, default=20)
    a = p.parse_args()
    zonas = a.zona or ["0252", "0253"]
    if any(not re.fullmatch(r"[0-9]{1,4}", z) for z in zonas) or (a.secao and not re.fullmatch(r"[0-9]{1,4}",a.secao)) or not 1 <= a.contexto <= 50:
        p.error("Zona/seção inválida ou contexto fora de 1–50")
    nomes = {z.zfill(4) for z in zonas}
    pastas = sorted(x for x in Path(a.raiz).glob("sp-71072-*") if x.is_dir()
        and re.fullmatch(r"sp-71072-[0-9]{4}-[0-9]{4}",x.name)
        and x.name.split("-")[2] in nomes
        and (not a.secao or x.name.endswith("-"+a.secao.zfill(4))))
    if not pastas:
        p.error("Nenhuma seção local encontrada; execute no computador da coleta")
    print(f"{len(pastas)} seções locais. Serão enviados apenas trechos da MR para a área administrativa privada.")
    token = getpass.getpass("Código temporário de sincronização gerado no portal: ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}",token):
        p.error("Código inválido")
    ok = falhas = 0
    for pasta in pastas:
        try:
            texto, problemas = relatorio(pasta,a.contexto)
            if problemas:
                raise ValueError("Um ou mais LOGs locais não verificáveis")
            enviar("/api/mr/sync",token,{"section":pasta.name,"report":texto})
            ok += 1
            print(f"{pasta.name}: sincronizada",flush=True)
        except (OSError, ValueError, RuntimeError) as e:
            falhas += 1
            print(f"{pasta.name}: {e}",file=sys.stderr,flush=True)
            if isinstance(e,RuntimeError) and ("UNAUTHORIZED" in str(e) or "FORBIDDEN" in str(e) or "NOT_FOUND" in str(e) or "INTERNAL_ERROR" in str(e)):
                break
    if falhas == 0:
        enviar("/api/mr/sync-finish",token,{})
    print(f"Sincronizadas: {ok}; falhas: {falhas}; não examinadas: {len(pastas)-ok-falhas}")
    return 1 if falhas else 0

if __name__ == "__main__":
    sys.exit(main())
