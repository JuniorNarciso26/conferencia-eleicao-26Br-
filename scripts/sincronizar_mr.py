#!/usr/bin/env python3
"""Arquiva os LOGs originais verificados da própria coleta no R2 privado do portal."""
import argparse
import getpass
import hashlib
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://conferencia-eleitoral-api.junior-ab2.workers.dev"
MAX_RAW = 90000000
NOME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,150}-log\.jez\Z",re.I)
SHA = re.compile(r"[0-9a-f]{64}\Z")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # não encaminhar o código de autorização a outro endereço

OPENER = urllib.request.build_opener(NoRedirect())

def enviar(path, token, body, tipo="application/json"):
    req=urllib.request.Request(API+path,data=body,headers={
        "Authorization":"Bearer "+token,"Content-Type":tipo,
        "Origin":"https://juniornarciso26.github.io"
    },method="POST")
    try:
        with OPENER.open(req,timeout=120) as resp:
            result=json.load(resp)
    except urllib.error.HTTPError as exc:
        try: code=json.loads(exc.read(2048)).get("code",str(exc.code))
        except Exception: code=str(exc.code)
        raise RuntimeError("API: "+str(code)) from None
    if not result.get("ok"): raise RuntimeError("API rejeitou a sincronização")
    return result

def carregar_manifesto(pasta):
    content=(pasta/"manifesto_tse.json").read_bytes()
    return json.loads(content),hashlib.sha256(content).hexdigest()

def arquivo_turno(pasta,manifesto,turno):
    itens=[x for x in manifesto.get("turnos",[]) if x.get("turno")==turno]
    if len(itens)!=1 or itens[0].get("status") not in ("ok","parcial"):
        raise ValueError("Turno ausente ou não coletado")
    logs=[a for a in itens[0].get("arquivos",[]) if a.get("tipo")=="log"]
    if len(logs)!=1: raise ValueError("Esperado exatamente um LOG no manifesto")
    nome=Path(logs[0]["arquivo"]).name
    digest=str(logs[0]["sha256"]).lower()
    if not NOME.fullmatch(nome) or not SHA.fullmatch(digest):
        raise ValueError("Nome ou hash inválido no manifesto")
    f=pasta/"raw"/f"{turno}T"/nome
    if not f.is_file() or f.stat().st_size>MAX_RAW or f.stat().st_size<=0:
        raise ValueError("LOG ausente ou excede 90 MB; preserve localmente")
    # Ler e validar os mesmos bytes que serão enviados; não há conversão ou extração.
    with f.open("rb") as stream:
        data=stream.read(MAX_RAW+1)
    if len(data)>MAX_RAW or hashlib.sha256(data).hexdigest()!=digest:
        raise ValueError("SHA-256 divergente do manifesto")
    return nome,digest,data

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--raiz",default="data/coletas")
    p.add_argument("--zona",action="append",help="Zona de São Paulo; repetir para várias")
    p.add_argument("--secao",help="Opcional: somente uma seção")
    a=p.parse_args()
    zonas=a.zona or ["0252","0253"]
    if any(not re.fullmatch(r"[0-9]{1,4}",z) for z in zonas) or (a.secao and not re.fullmatch(r"[0-9]{1,4}",a.secao)):
        p.error("Zona ou seção inválida")
    nomes={z.zfill(4) for z in zonas}
    pastas=sorted(x for x in Path(a.raiz).glob("sp-71072-*") if x.is_dir()
        and re.fullmatch(r"sp-71072-[0-9]{4}-[0-9]{4}",x.name)
        and x.name.split("-")[2] in nomes
        and (not a.secao or x.name.endswith("-"+a.secao.zfill(4))))
    if not pastas: p.error("Nenhuma seção local encontrada; execute no computador da coleta")
    print(f"{len(pastas)} seções locais. Envio dos LOGs completos para o bucket privado R2; não serão publicados no GitHub.")
    token=getpass.getpass("Código temporário gerado no portal: ").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}",token): p.error("Código inválido")
    ok=falhas=0
    interromper=False
    for pasta in pastas:
        try: manifesto,mhash=carregar_manifesto(pasta)
        except (OSError,ValueError) as e:
            falhas+=2;print(f"{pasta.name}: manifesto indisponível",file=sys.stderr);continue
        for turno in (1,2):
            try:
                nome,digest,data=arquivo_turno(pasta,manifesto,turno)
                q=urllib.parse.urlencode({"section":pasta.name,"turno":turno,"filename":nome,
                    "sha256":digest,"manifest_sha256":mhash})
                ack=enviar("/api/mr/raw-upload?"+q,token,data,"application/octet-stream")
                if ack.get("sha256")!=digest or ack.get("size_bytes")!=len(data):
                    raise RuntimeError("Resposta de confirmação inconsistente")
                ok+=1;print(f"{pasta.name} {turno}T: R2 confirmado ({len(data)} bytes)",flush=True)
            except (OSError,ValueError,RuntimeError,KeyError,TypeError) as e:
                falhas+=1;print(f"{pasta.name} {turno}T: {e}",file=sys.stderr,flush=True)
                if isinstance(e,RuntimeError) and any(code in str(e) for code in ("UNAUTHORIZED","FORBIDDEN","NOT_FOUND","R2_NOT_CONFIGURED","INTERNAL_ERROR")):
                    interromper=True;break
        if interromper: break
    if not interromper:
        try: enviar("/api/mr/sync-finish",token,b"{}")
        except (OSError,RuntimeError) as e: print("Não foi possível revogar o código; ele expirará automaticamente.",file=sys.stderr)
    print(f"LOGs confirmados: {ok}; falhas: {falhas}; não examinados: {len(pastas)*2-ok-falhas}")
    return 1 if falhas else 0

if __name__=="__main__":
    sys.exit(main())
